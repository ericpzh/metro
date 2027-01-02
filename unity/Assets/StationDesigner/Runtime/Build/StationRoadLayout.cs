using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using Metro.Sim;

namespace Metro.Build {
    /// <summary>Source <c>roadLayout</c> facts for one authored rectangle.</summary>
    public readonly struct RoadLayoutFacts {
        public readonly bool Aligned;
        public readonly bool AcrossX;
        public readonly double Width;
        public readonly double Length;
        public readonly int Lanes;
        public readonly double LaneWidth;
        public readonly string Roadside;
        public readonly double Shoulder;
        public readonly double CarriageWidth;
        public readonly double CarriageStart;
        public readonly double CarriageEnd;

        public RoadLayoutFacts(bool acrossX, double width, double length, int lanes, double laneWidth,
            string roadside = "none", double shoulder = 0, bool aligned = true) {
            Aligned = aligned; AcrossX = acrossX; Width = width; Length = length; Lanes = lanes; LaneWidth = laneWidth;
            Roadside = string.IsNullOrEmpty(roadside) ? "none" : roadside;
            Shoulder = shoulder;
            CarriageWidth = width - shoulder * 2;
            CarriageStart = shoulder;
            CarriageEnd = width - shoulder;
        }
    }

    /// <summary>Exact local orthonormal frame of a road (aligned 0°/90° or arbitrary angle).</summary>
    public readonly struct RoadFrame {
        public readonly bool Aligned;
        public readonly bool AcrossX;
        public readonly double AlongX, AlongY;
        public readonly double AcrossVecX, AcrossVecY;
        public readonly double OriginX, OriginY;
        public readonly double Width, Length;
        public readonly double Angle;
        public readonly int RightSign;
        public readonly RoadPosition From, To;
        public readonly double FromAlong, ToAlong;

        public RoadFrame(bool aligned, bool acrossX, double alongX, double alongY,
            double acrossVecX, double acrossVecY, double originX, double originY,
            double width, double length, double angle, int rightSign,
            RoadPosition from, RoadPosition to, double fromAlong, double toAlong) {
            Aligned = aligned; AcrossX = acrossX; AlongX = alongX; AlongY = alongY;
            AcrossVecX = acrossVecX; AcrossVecY = acrossVecY; OriginX = originX; OriginY = originY;
            Width = width; Length = length; Angle = angle; RightSign = rightSign;
            From = from; To = to; FromAlong = fromAlong; ToAlong = toAlong;
        }
    }

    public readonly struct RoadTrimResult {
        public readonly double Lo, Hi;
        public readonly bool TrimFrom, TrimTo;
        public RoadTrimResult(double lo, double hi, bool trimFrom, bool trimTo) {
            Lo = lo; Hi = hi; TrimFrom = trimFrom; TrimTo = trimTo;
        }
    }

    public enum RoadTurn { Left, Straight, Right }

    public enum RoadSignalPhase { Red, Amber, Green }

    /// <summary>A controlled crossing, uncontrolled lane-merge rectangle, or angled bend.</summary>
    public sealed class RoadJunction {
        public double X0, Y0, X1, Y1, Z;
        public string Id = "";
        public bool Uncontrolled;
        public int VerticalGreen, HorizontalGreen;
        public bool Bend;
        public bool HasCenter;
        public RoadPosition Center;
        public double BendCut;
        public RoadPosition[] Poly;
        public bool HasPrimaryDir;
        public double PrimaryDirX, PrimaryDirY;
        public double PhaseThreshold = 0.96;

        public override string ToString() => $"{Id} [{X0},{Y0}..{X1},{Y1}] z{Z}";
    }

    /// <summary>A directed lane stretch, including the zero-length-entry turn connectors.</summary>
    public sealed class RoadEdge {
        public StationRoadRecord Road;
        public int Lane;
        public int Sign;
        public bool Axis;
        public RoadPosition Start;
        public RoadPosition End;
        public double Length;
        public readonly List<int> Next = new List<int>();
        public int Junction = -1;
        public bool HasControl;
        public RoadPosition Control;
        public bool HasDir;
        public double DirX, DirY;
        public RoadTrafficLaneKind LaneKind = RoadTrafficLaneKind.Motor;
        public bool OuterLane;
        public bool InnerFastLane;
        public int LanesPerDir = 1;

        public override string ToString() => $"{Road.Id} lane{Lane} sign{Sign} {Start}->{End} len{Length:R}";
    }

    public sealed class RoadNetwork {
        public readonly List<StationRoadRecord> Roads = new List<StationRoadRecord>();
        public readonly List<RoadJunction> Junctions = new List<RoadJunction>();
        public readonly List<RoadEdge> Edges = new List<RoadEdge>();
        public readonly List<int> Entries = new List<int>();
    }

    public sealed class RoadJunctionSide {
        public readonly int Junction;
        public readonly string Road;
        public bool Axis;
        /// <summary>Direction of travel as the side leaves the junction (+1/-1).</summary>
        public readonly int Out;
        public readonly double Boundary;
        public bool HasBoundaryLocal;
        public double BoundaryLocal;

        public RoadJunctionSide(int junction, string road, bool axis, int direction, double boundary,
            bool hasBoundaryLocal = false, double boundaryLocal = 0) {
            Junction = junction; Road = road; Axis = axis; Out = direction; Boundary = boundary;
            HasBoundaryLocal = hasBoundaryLocal; BoundaryLocal = boundaryLocal;
        }
    }

    /// <summary>Per-cell facts the placement guard asks about. Metadata only; the host fills it.</summary>
    public interface IRoadSurfaceContext {
        bool IsSolid(int x, int y, double z);
        bool IsExitFloor(int x, int y, double z);
        bool IsGroundHole(int x, int y, double z);
        bool IsTrack(int x, int y, double z);
        /// <summary>True when another module's placement envelope overlaps the candidate.</summary>
        bool OverlapsModuleEnvelope(StationRoadRecord candidate);
    }

    /// <summary>Extended surface context supporting world-point checks on rotated/plan floor slabs.</summary>
    public interface IRoadPlanSurfaceContext : IRoadSurfaceContext {
        bool IsSolidAt(double wx, double wy, double z);
    }

    public enum RoadSurfaceReason { None, Ground, Track, Occupied }

    /// <summary>
    /// Port of <c>game/src/sim/roads.ts</c>, <c>roadLaneMovements.ts</c> and
    /// <c>roadNetwork.ts</c>. All results are derived; the saved document keeps only
    /// <see cref="StationRoadRecord"/> values.
    /// </summary>
    public static class StationRoadLayout {
        public const double LaneWidthConstant = 3;
        public const int RoadsideShoulderWidth = 2;

        public static int TotalWidth(int carriageWidth, string roadside) {
            string rs = StationRoadRecord.NormalizeRoadside(roadside);
            return Math.Max(1, carriageWidth) + (rs != "none" ? RoadsideShoulderWidth * 2 : 0);
        }
        public const double CrosswalkDepth = 2;
        public const double NodeSnapRadius = 3;

        /* ------------------------------------------------------------- roads.ts */

        public static double RoundCoord(double value) {
            double r = Math.Round(value * 1000.0, MidpointRounding.AwayFromZero) / 1000.0;
            return Math.Abs(r) < 1e-9 ? 0.0 : r;
        }

        public static bool IsAngled(StationRoadRecord road) {
            if (road == null) return false;
            if (road.HasFrom && road.HasTo) {
                double dx = road.To.X - road.From.X;
                double dy = road.To.Y - road.From.Y;
                if (dx * dx + dy * dy > 1e-12)
                    return Math.Abs(dx) > 1e-6 && Math.Abs(dy) > 1e-6;
            }
            if (road.HasAngle) {
                double mod = ((road.Angle % 90.0) + 90.0) % 90.0;
                return mod > 1e-4 && mod < 90.0 - 1e-4;
            }
            return false;
        }

        public static RoadFrame Frame(StationRoadRecord road) {
            if (road == null) throw new ArgumentNullException(nameof(road));
            if (!IsAngled(road)) {
                bool acrossX = Turn(road.Rotation) % 2 == 0;
                double width = acrossX ? road.W : road.D;
                double length = acrossX ? road.D : road.W;
                double inset = Math.Min(width * 0.5, length * 0.5);
                RoadPosition from, to;
                if (road.HasFrom && road.HasTo) {
                    from = road.From;
                    to = road.To;
                } else if (acrossX) {
                    from = new RoadPosition(road.X + width * 0.5, road.Y + inset);
                    to = new RoadPosition(road.X + width * 0.5, road.Y + length - inset);
                } else {
                    from = new RoadPosition(road.X + inset, road.Y + width * 0.5);
                    to = new RoadPosition(road.X + length - inset, road.Y + width * 0.5);
                }
                double fromAlong = acrossX ? from.Y - road.Y : from.X - road.X;
                double toAlong = acrossX ? to.Y - road.Y : to.X - road.X;
                return new RoadFrame(
                    aligned: true,
                    acrossX: acrossX,
                    alongX: acrossX ? 0 : 1,
                    alongY: acrossX ? 1 : 0,
                    acrossVecX: acrossX ? 1 : 0,
                    acrossVecY: acrossX ? 0 : 1,
                    originX: road.X,
                    originY: road.Y,
                    width: width,
                    length: length,
                    angle: acrossX ? Math.PI * 0.5 : 0.0,
                    rightSign: acrossX ? 1 : -1,
                    from: from,
                    to: to,
                    fromAlong: fromAlong,
                    toAlong: toAlong);
            }

            var fFrom = road.From;
            var fTo = road.To;
            double fdx = fTo.X - fFrom.X;
            double fdy = fTo.Y - fFrom.Y;
            double centerLen = Math.Sqrt(fdx * fdx + fdy * fdy);
            double rad = centerLen > 1e-6 ? Math.Atan2(fdy, fdx) : (road.HasAngle ? road.Angle * Math.PI / 180.0 : 0.0);
            double alongX = Math.Cos(rad), alongY = Math.Sin(rad);
            double acrossVecX = alongY, acrossVecY = -alongX;
            double fWidth = road.HasWidth && road.Width > 0 ? road.Width : Math.Min(road.W, road.D);
            double half = fWidth * 0.5;
            double originX = fFrom.X - alongX * half - acrossVecX * half;
            double originY = fFrom.Y - alongY * half - acrossVecY * half;
            double fLength = centerLen + fWidth;
            return new RoadFrame(
                aligned: false,
                acrossX: Math.Abs(alongY) >= Math.Abs(alongX),
                alongX: alongX,
                alongY: alongY,
                acrossVecX: acrossVecX,
                acrossVecY: acrossVecY,
                originX: originX,
                originY: originY,
                width: fWidth,
                length: fLength,
                angle: rad,
                rightSign: 1,
                from: fFrom,
                to: fTo,
                fromAlong: half,
                toAlong: half + centerLen);
        }

        public static void LocalCoords(RoadFrame frame, double wx, double wy, out double across, out double along) {
            if (frame.Aligned) {
                across = frame.AcrossX ? wx - frame.OriginX : wy - frame.OriginY;
                along = frame.AcrossX ? wy - frame.OriginY : wx - frame.OriginX;
                return;
            }
            double rx = wx - frame.OriginX;
            double ry = wy - frame.OriginY;
            across = rx * frame.AcrossVecX + ry * frame.AcrossVecY;
            along = rx * frame.AlongX + ry * frame.AlongY;
        }

        public static RoadPosition[] Corners(StationRoadRecord road, double? loAlong = null, double? hiAlong = null, double padAcross = 0) {
            var f = Frame(road);
            double a0 = -padAcross, a1 = f.Width + padAcross;
            double l0 = loAlong ?? 0, l1 = hiAlong ?? f.Length;
            RoadPosition Pt(double ac, double al) => new RoadPosition(
                f.OriginX + f.AcrossVecX * ac + f.AlongX * al,
                f.OriginY + f.AcrossVecY * ac + f.AlongY * al);
            var p0 = Pt(a0, l0);
            var p1 = Pt(a1, l0);
            var p2 = Pt(a1, l1);
            var p3 = Pt(a0, l1);
            double cross = (p1.X - p0.X) * (p2.Y - p0.Y) - (p1.Y - p0.Y) * (p2.X - p0.X);
            return cross >= 0 ? new[] { p0, p1, p2, p3 } : new[] { p0, p3, p2, p1 };
        }

        public static List<RoadPosition> ClipConvexPolygon(IReadOnlyList<RoadPosition> subject, IReadOnlyList<RoadPosition> clip) {
            var output = new List<RoadPosition>(subject.Count);
            for (int i = 0; i < subject.Count; i++) output.Add(subject[i]);
            if (output.Count < 3 || clip.Count < 3) return new List<RoadPosition>();
            for (int i = 0; i < clip.Count; i++) {
                var a = clip[i];
                var b = clip[(i + 1) % clip.Count];
                double ex = b.X - a.X, ey = b.Y - a.Y;
                var input = output;
                output = new List<RoadPosition>(input.Count + 2);
                if (input.Count == 0) break;
                var s = input[input.Count - 1];
                bool Inside(RoadPosition p) => ex * (p.Y - a.Y) - ey * (p.X - a.X) >= -1e-7;
                bool sIn = Inside(s);
                for (int k = 0; k < input.Count; k++) {
                    var e = input[k];
                    bool eIn = Inside(e);
                    RoadPosition Intersect() {
                        double dx = e.X - s.X, dy = e.Y - s.Y;
                        double denom = ex * dy - ey * dx;
                        if (Math.Abs(denom) < 1e-12) return e;
                        double t = (ex * (a.Y - s.Y) - ey * (a.X - s.X)) / denom;
                        return new RoadPosition(s.X + t * dx, s.Y + t * dy);
                    }
                    if (eIn) {
                        if (!sIn) output.Add(Intersect());
                        output.Add(e);
                    } else if (sIn) {
                        output.Add(Intersect());
                    }
                    s = e;
                    sIn = eIn;
                }
            }
            return output;
        }

        public static bool ClipSegmentToPolygon(double x0, double y0, double x1, double y1,
            IReadOnlyList<RoadPosition> poly, out double tEnter, out double tExit) {
            tEnter = 0; tExit = 1;
            if (poly == null || poly.Count < 3) return false;
            double dx = x1 - x0, dy = y1 - y0;
            for (int i = 0; i < poly.Count; i++) {
                var a = poly[i];
                var b = poly[(i + 1) % poly.Count];
                double nx = b.Y - a.Y, ny = -(b.X - a.X);
                double num = nx * (a.X - x0) + ny * (a.Y - y0);
                double den = nx * dx + ny * dy;
                if (Math.Abs(den) < 1e-12) {
                    if (num < -1e-7) return false;
                } else {
                    double t = num / den;
                    if (den > 0) tExit = Math.Min(tExit, t);
                    else tEnter = Math.Max(tEnter, t);
                    if (tEnter > tExit + 1e-9) return false;
                }
            }
            return tExit > tEnter + 1e-7;
        }

        public static bool PolygonsOverlap(StationRoadRecord a, StationRoadRecord b, double padA = 0, double padB = 0) {
            var fa = Frame(a);
            var fb = Frame(b);
            var polyA = Corners(a, -padA, fa.Length + padA, padA);
            var polyB = Corners(b, -padB, fb.Length + padB, padB);
            var inter = ClipConvexPolygon(polyA, polyB);
            if (inter.Count < 3) return false;
            double area = 0;
            for (int i = 0; i < inter.Count; i++) {
                var p = inter[i];
                var q = inter[(i + 1) % inter.Count];
                area += p.X * q.Y - q.X * p.Y;
            }
            return Math.Abs(area) * 0.5 > 1e-4;
        }

        public static RoadTrimResult TrimBounds(StationRoadRecord r, IEnumerable<StationRoadRecord> modules) {
            var f = Frame(r);
            bool trimFrom = false, trimTo = false;
            double fMin = Math.Min(f.FromAlong, f.ToAlong);
            double fMax = Math.Max(f.FromAlong, f.ToAlong);
            bool fromIsMin = f.FromAlong <= f.ToAlong;
            static bool NearPt(RoadPosition a, RoadPosition b) {
                double dx = a.X - b.X, dy = a.Y - b.Y;
                return dx * dx + dy * dy < 0.05 * 0.05;
            }
            if (modules != null) {
                foreach (var other in modules) {
                    if (other == null || other.Type != "road" || other.Id == r.Id || other.Z != r.Z) continue;
                    var of = Frame(other);
                    if (f.Aligned && of.Aligned) continue;
                    double cross = Math.Abs(f.AlongX * of.AlongY - f.AlongY * of.AlongX);
                    if (cross <= 0.03) {
                        if (Math.Abs(f.Width - of.Width) <= 0.05) continue;
                        if (NearPt(f.From, of.From) || NearPt(f.From, of.To)) trimFrom = true;
                        if (NearPt(f.To, of.From) || NearPt(f.To, of.To)) trimTo = true;
                        continue;
                    }
                    double oMin = Math.Min(of.FromAlong, of.ToAlong);
                    double oMax = Math.Max(of.FromAlong, of.ToAlong);
                    bool Touches(RoadPosition pt) {
                        if (NearPt(pt, of.From) || NearPt(pt, of.To)) return true;
                        LocalCoords(of, pt.X, pt.Y, out double u, out double v);
                        return Math.Abs(u - of.Width * 0.5) < 0.15 && v >= oMin - 0.05 && v <= oMax + 0.05;
                    }
                    if (Touches(f.From)) trimFrom = true;
                    if (Touches(f.To)) trimTo = true;
                }
            }
            double lo = (fromIsMin ? trimFrom : trimTo) ? fMin : 0;
            double hi = (fromIsMin ? trimTo : trimFrom) ? fMax : f.Length;
            return new RoadTrimResult(lo, hi, trimFrom, trimTo);
        }

        public static List<StationPoint> FootprintCells(StationRoadRecord r) {
            var f = Frame(r);
            var cells = new List<StationPoint>();
            if (f.Aligned) {
                for (int x = r.X; x < r.X + r.W; x++)
                    for (int y = r.Y; y < r.Y + r.D; y++)
                        cells.Add(new StationPoint(x, y, r.Z));
                return cells;
            }
            for (int x = r.X; x < r.X + r.W; x++) {
                for (int y = r.Y; y < r.Y + r.D; y++) {
                    LocalCoords(f, x + 0.5, y + 0.5, out double u, out double v);
                    if (u >= 0 && u < f.Width && v >= 0 && v < f.Length) {
                        cells.Add(new StationPoint(x, y, r.Z));
                    }
                }
            }
            return cells;
        }

        public static RoadLayoutFacts Layout(StationRoadRecord road) {
            if (road == null) throw new ArgumentNullException(nameof(road));
            var frame = Frame(road);
            bool acrossX = frame.AcrossX;
            double width = frame.Width;
            double length = frame.Length;
            string roadside = StationRoadRecord.NormalizeRoadside(road.Roadside);
            double minCarriage = road.TwoWay ? LaneWidthConstant * 2 : LaneWidthConstant;
            double shoulder = roadside != "none" && width >= minCarriage + RoadsideShoulderWidth * 2 ? RoadsideShoulderWidth : 0;
            double carriageWidth = width - shoulder * 2;
            int lanes = road.TwoWay
                ? (int)Math.Floor(carriageWidth / (LaneWidthConstant * 2)) * 2
                : (int)Math.Floor(carriageWidth / LaneWidthConstant);
            return new RoadLayoutFacts(acrossX, width, length, lanes, carriageWidth / Math.Max(1, lanes), roadside, shoulder, frame.Aligned);
        }

        public static RoadPosition Point(StationRoadRecord road, double across, double along) {
            var f = Frame(road);
            if (f.Aligned) {
                return f.AcrossX
                    ? new RoadPosition(road.X + across, road.Y + along)
                    : new RoadPosition(road.X + along, road.Y + across);
            }
            return new RoadPosition(
                f.OriginX + f.AcrossVecX * across + f.AlongX * along,
                f.OriginY + f.AcrossVecY * across + f.AlongY * along);
        }

        static bool ClipLineToRoadSlab(RoadFrame rFrame, double across, RoadFrame otherFrame,
            double otherLo, double otherHi, out double cutLo, out double cutHi) {
            cutLo = 0; cutHi = 0;
            double p0x = rFrame.OriginX + rFrame.AcrossVecX * across;
            double p0y = rFrame.OriginY + rFrame.AcrossVecY * across;
            double p1x = p0x + rFrame.AlongX * rFrame.Length;
            double p1y = p0y + rFrame.AlongY * rFrame.Length;
            LocalCoords(otherFrame, p0x, p0y, out double u0, out double v0);
            LocalCoords(otherFrame, p1x, p1y, out double u1, out double v1);
            double tEnter = 0, tExit = 1;
            for (int k = 0; k < 2; k++) {
                double s = k == 0 ? u0 : v0;
                double e = k == 0 ? u1 : v1;
                double lo = k == 0 ? 0.0 : otherLo;
                double hi = k == 0 ? otherFrame.Width : otherHi;
                double d = e - s;
                if (Math.Abs(d) < 1e-12) {
                    if (s < lo || s > hi) return false;
                } else {
                    double a = (lo - s) / d, b = (hi - s) / d;
                    tEnter = Math.Max(tEnter, Math.Min(a, b));
                    tExit = Math.Min(tExit, Math.Max(a, b));
                }
            }
            if (tExit <= tEnter + 1e-7) return false;
            cutLo = tEnter * rFrame.Length;
            cutHi = tExit * rFrame.Length;
            return true;
        }

        /// <summary>
        /// Clips paint against overlapping roads at the same elevation, including angled bends &amp; T junctions.
        /// </summary>
        public static List<(double Lo, double Hi)> InkIntervals(StationRoadRecord road, IEnumerable<StationRoadRecord> modules,
            double across, double junctionMargin = 0, double? trimLo = null, double? trimHi = null) {
            var f = Frame(road);
            double startLo = trimLo ?? 0;
            double endHi = trimHi ?? f.Length;
            var spans = endHi > startLo + 1e-6
                ? new List<(double Lo, double Hi)> { (startLo, endHi) }
                : new List<(double Lo, double Hi)>();
            if (modules == null || spans.Count == 0) return spans;
            var moduleList = modules as IReadOnlyList<StationRoadRecord> ?? modules.ToList();
            for (int m = 0; m < moduleList.Count; m++) {
                var other = moduleList[m];
                if (other == null || other.Type != "road" || other.Id == road.Id || other.Z != road.Z) continue;
                var of = Frame(other);
                if (f.Aligned && of.Aligned && !trimLo.HasValue && !trimHi.HasValue) {
                    if (of.AcrossX == f.AcrossX &&
                        (f.AcrossX ? other.X == road.X && other.W == road.W : other.Y == road.Y && other.D == road.D) &&
                        string.CompareOrdinal(other.Id, road.Id) > 0) continue;
                    double cross = (f.AcrossX ? road.X : road.Y) + across;
                    double cross0 = f.AcrossX ? other.X : other.Y;
                    double cross1 = cross0 + (f.AcrossX ? other.W : other.D);
                    if (cross < cross0 || cross > cross1) continue;
                    double margin = of.AcrossX != f.AcrossX ? junctionMargin : 0;
                    double lo = (f.AcrossX ? other.Y - road.Y : other.X - road.X) - margin;
                    double hi = lo + (f.AcrossX ? other.D : other.W) + margin * 2;
                    var next = new List<(double Lo, double Hi)>();
                    foreach (var span in spans) {
                        if (hi <= span.Lo || lo >= span.Hi) { next.Add(span); continue; }
                        if (span.Lo < lo) next.Add((span.Lo, lo));
                        if (hi < span.Hi) next.Add((hi, span.Hi));
                    }
                    spans = next;
                    continue;
                }
                double crossSin = Math.Abs(f.AlongX * of.AlongY - f.AlongY * of.AlongX);
                bool collinear = crossSin <= 0.03;
                if (collinear) {
                    LocalCoords(of, f.From.X, f.From.Y, out double uMid, out _);
                    if (Math.Abs(uMid - of.Width * 0.5) < 0.05 && Math.Abs(f.Width - of.Width) < 0.05 &&
                        string.CompareOrdinal(other.Id, road.Id) > 0) continue;
                }
                var otherTrim = TrimBounds(other, moduleList);
                double adjMargin = !collinear ? junctionMargin : 0;
                if (!ClipLineToRoadSlab(f, across, of, otherTrim.Lo, otherTrim.Hi, out double cutLo, out double cutHi)) continue;
                double aLo = cutLo - adjMargin;
                double aHi = cutHi + adjMargin;
                var nextSpans = new List<(double Lo, double Hi)>();
                foreach (var span in spans) {
                    if (aHi <= span.Lo || aLo >= span.Hi) { nextSpans.Add(span); continue; }
                    if (span.Lo < aLo) nextSpans.Add((span.Lo, aLo));
                    if (aHi < span.Hi) nextSpans.Add((aHi, span.Hi));
                }
                spans = nextSpans;
            }
            return spans;
        }

        /// <summary>Source <c>roadFromDrag</c> (legacy strokes have no explicit endpoints).</summary>
        public static StationRoadRecord FromDrag(IReadOnlyList<double> a, IReadOnlyList<double> b, int rot,
            string direction, string id) {
            int w = (int)(Math.Abs(a[0] - b[0]) + 1);
            int d = (int)(Math.Abs(a[1] - b[1]) + 1);
            bool swapped = Turn(rot) % 2 != 0;
            return StationRoadRecord.Create(id, (int)Math.Min(a[0], b[0]), (int)Math.Min(a[1], b[1]), a[2],
                swapped ? d : w, swapped ? w : d, ((w > d ? 1 : 0) + rot) % 4, direction);
        }

        public static uint Hash(string text) => RoadTrafficSignals.Hash(text);

        /// <summary>Roads cut pedestrian paths on their own floor only (tight oriented OBB for angled roads).</summary>
        public static bool ContainsPoint(IEnumerable<StationRoadRecord> roads, double x, double y, double floorZ) {
            if (roads == null) return false;
            foreach (var r in roads) {
                if (r == null || r.Z != floorZ) continue;
                if (x < r.X || x >= r.X + r.W || y < r.Y || y >= r.Y + r.D) continue;
                var f = Frame(r);
                if (f.Aligned) return true;
                LocalCoords(f, x, y, out double u, out double v);
                if (u >= 0 && u < f.Width && v >= 0 && v < f.Length) return true;
            }
            return false;
        }

        /// <summary>Clips the whole movement segment against each road's oriented OBB.</summary>
        public static bool MoveClear(IEnumerable<StationRoadRecord> roads, double x, double y, double nx, double ny,
            double floorZ) {
            if (roads == null) return true;
            foreach (var r in roads) {
                if (r == null || r.Z != floorZ) continue;
                var f = Frame(r);
                double sx, ex, sy, ey, loX, hiX, loY, hiY;
                if (f.Aligned) {
                    sx = x; ex = nx; loX = r.X; hiX = r.X + r.W;
                    sy = y; ey = ny; loY = r.Y; hiY = r.Y + r.D;
                } else {
                    LocalCoords(f, x, y, out sx, out sy);
                    LocalCoords(f, nx, ny, out ex, out ey);
                    loX = 0; hiX = f.Width; loY = 0; hiY = f.Length;
                }
                double enter = 0, exit = 1;
                for (int k = 0; k < 2; k++) {
                    double start = k == 0 ? sx : sy;
                    double end = k == 0 ? ex : ey;
                    double lo = k == 0 ? loX : loY;
                    double hi = k == 0 ? hiX : hiY;
                    double delta = end - start;
                    if (Math.Abs(delta) < 1e-12) {
                        if (start <= lo || start >= hi) { enter = 1; exit = 0; break; }
                    } else {
                        double a = (lo - start) / delta, b = (hi - start) / delta;
                        enter = Math.Max(enter, Math.Min(a, b));
                        exit = Math.Min(exit, Math.Max(a, b));
                    }
                }
                if (enter < exit && exit > 0 && enter < 1) return false;
            }
            return true;
        }

        /* --------------------------------------------------- roadLaneMovements.ts */

        /// <summary>Index is counted from the driver's left; a T approach shares its middle lane.</summary>
        public static List<RoadTurn> LaneMovements(int index, int count, IReadOnlyList<RoadTurn> available) {
            bool through = available.Contains(RoadTurn.Straight);
            bool split = !through && available.Contains(RoadTurn.Left) && available.Contains(RoadTurn.Right);
            var result = new List<RoadTurn>();
            foreach (var turn in available) {
                if (turn == RoadTurn.Straight) { result.Add(turn); continue; }
                if (split) {
                    if (turn == RoadTurn.Left ? index < (int)Math.Ceiling(count / 2.0) : index >= (int)Math.Floor(count / 2.0))
                        result.Add(turn);
                    continue;
                }
                if (!through) { result.Add(turn); continue; }
                if (turn == RoadTurn.Left ? index == 0 : index == count - 1) result.Add(turn);
            }
            return result;
        }

        public static RoadTurn? Turn(bool inAxis, int inSign, bool outAxis, int outSign) {
            if (inAxis == outAxis) return inSign == outSign ? RoadTurn.Straight : (RoadTurn?)null;
            int cross = (inAxis ? -1 : 1) * inSign * outSign;
            return cross > 0 ? RoadTurn.Left : RoadTurn.Right;
        }

        /// <summary>General 2D turn classification from unit direction vectors (no U-turns).</summary>
        public static RoadTurn? Turn2D(double inDx, double inDy, double outDx, double outDy, double straightCos = 0.985) {
            double dot = inDx * outDx + inDy * outDy;
            if (dot < -0.92) return null;
            if (dot >= straightCos) return RoadTurn.Straight;
            double cross = inDx * outDy - inDy * outDx;
            return cross > 0 ? RoadTurn.Left : RoadTurn.Right;
        }

        /// <summary>Increasing lane coordinates run rightward for +Y and leftward for +X.</summary>
        public static int DriverLaneOrder(bool axis, int sign) => (axis ? 1 : -1) * sign;

        /* --------------------------------------------------------- roadNetwork.ts */

        /// <summary>Source <c>roadLaneSign</c>: a half turn reverses one-way flow only.</summary>
        public static int LaneSign(StationRoadRecord r, int lane) {
            var frame = Frame(r);
            var layout = Layout(r);
            if (r.TwoWay) return (lane < layout.Lanes / 2 ? -1 : 1) * frame.RightSign;
            return Turn(r.Rotation) >= 2 ? -1 : 1;
        }

        public static RoadSignalPhase Signal(RoadJunction junction, bool axis, double time) =>
            (RoadSignalPhase)(int)RoadTrafficSignals.Phase(junction.Uncontrolled, junction.Id,
                junction.VerticalGreen, junction.HorizontalGreen, axis, time);

        public static RoadTrafficSignalDisplay SignalDisplay(RoadJunction junction, bool axis, double time,
            bool pedestrian = false, bool useHashOffset = true) =>
            RoadTrafficSignals.Display(junction.Uncontrolled, junction.Id,
                junction.VerticalGreen, junction.HorizontalGreen, axis, time, pedestrian, useHashOffset);

        public static readonly RoadJunction StandaloneSignalJunction = new RoadJunction {
            Id = "standalone",
            VerticalGreen = RoadTrafficSignals.GreenSeconds,
            HorizontalGreen = RoadTrafficSignals.GreenSeconds,
        };

        /// <summary>Port of <c>nearestRoadJunction</c>: closest controlled junction on the same elevation.</summary>
        public static RoadJunction NearestControlledJunction(RoadNetwork network, double x, double y, double z,
            double maxDistance = 24.0) {
            if (network == null || network.Junctions.Count == 0) return null;
            RoadJunction best = null;
            double bestDist = maxDistance;
            for (int i = 0; i < network.Junctions.Count; i++) {
                var j = network.Junctions[i];
                if (j == null || j.Uncontrolled || Math.Abs(j.Z - z) > 0.01 ||
                    j.VerticalGreen <= 0 || j.HorizontalGreen <= 0) continue;
                double dx = x < j.X0 ? j.X0 - x : x > j.X1 ? x - j.X1 : 0;
                double dy = y < j.Y0 ? j.Y0 - y : y > j.Y1 ? y - j.Y1 : 0;
                double d = Math.Sqrt(dx * dx + dy * dy);
                if (d <= bestDist) {
                    bestDist = d;
                    best = j;
                }
            }
            return best;
        }

        static RoadPosition[] ConvexHull2D(List<RoadPosition> points) {
            if (points.Count <= 3) return points.ToArray();
            var pts = new List<RoadPosition>(points);
            pts.Sort((a, b) => a.X != b.X ? a.X.CompareTo(b.X) : a.Y.CompareTo(b.Y));
            static double Cross(RoadPosition o, RoadPosition a, RoadPosition b) =>
                (a.X - o.X) * (b.Y - o.Y) - (a.Y - o.Y) * (b.X - o.X);
            var lower = new List<RoadPosition>();
            for (int i = 0; i < pts.Count; i++) {
                var p = pts[i];
                while (lower.Count >= 2 && Cross(lower[lower.Count - 2], lower[lower.Count - 1], p) <= 1e-7)
                    lower.RemoveAt(lower.Count - 1);
                lower.Add(p);
            }
            var upper = new List<RoadPosition>();
            for (int i = pts.Count - 1; i >= 0; i--) {
                var p = pts[i];
                while (upper.Count >= 2 && Cross(upper[upper.Count - 2], upper[upper.Count - 1], p) <= 1e-7)
                    upper.RemoveAt(upper.Count - 1);
                upper.Add(p);
            }
            lower.RemoveAt(lower.Count - 1);
            upper.RemoveAt(upper.Count - 1);
            lower.AddRange(upper);
            return lower.ToArray();
        }

        static void PolyBounds(IReadOnlyList<RoadPosition> poly, out double x0, out double y0, out double x1, out double y1) {
            x0 = double.PositiveInfinity; y0 = double.PositiveInfinity;
            x1 = double.NegativeInfinity; y1 = double.NegativeInfinity;
            for (int i = 0; i < poly.Count; i++) {
                var p = poly[i];
                if (p.X < x0) x0 = p.X; if (p.X > x1) x1 = p.X;
                if (p.Y < y0) y0 = p.Y; if (p.Y > y1) y1 = p.Y;
            }
        }

        static RoadPosition[] BoxPoly(double x0, double y0, double x1, double y1) => new[] {
            new RoadPosition(x0, y0), new RoadPosition(x1, y0),
            new RoadPosition(x1, y1), new RoadPosition(x0, y1),
        };

        static bool TryRayRayControl(RoadPosition p0, double d0x, double d0y, RoadPosition p2, double d2x, double d2y, out RoadPosition control) {
            control = default;
            double det = d0x * d2y - d0y * d2x;
            if (Math.Abs(det) < 1e-3) return false;
            double rx = p2.X - p0.X, ry = p2.Y - p0.Y;
            double chord = Math.Sqrt(rx * rx + ry * ry);
            if (chord < 1e-3) return false;
            double t = (rx * d2y - ry * d2x) / det;
            double s = (d0x * ry - d0y * rx) / det;
            if (t > 1e-3 && s > 1e-3 && t <= chord * 2.5 && s <= chord * 2.5) {
                control = new RoadPosition(p0.X + t * d0x, p0.Y + t * d0y);
                return true;
            }
            return false;
        }

        static void EdgeDir(RoadEdge e, out double dx, out double dy) {
            if (e.HasDir) { dx = e.DirX; dy = e.DirY; return; }
            dx = e.Axis ? 0 : e.Sign;
            dy = e.Axis ? e.Sign : 0;
        }

        public static RoadNetwork Network(IEnumerable<StationRoadRecord> modules) =>
            Network(StationRoadDocument.Read(modules));

        public static RoadNetwork Network(RoadGraph graph) {
            if (graph == null) throw new ArgumentNullException(nameof(graph));
            var network = new RoadNetwork();
            var roads = graph.Modules
                .Where(m => m != null && m.Type == "road")
                .OrderBy(m => m.Id, StringComparer.Ordinal)
                .ToList();

            bool hasAngled = false;
            for (int i = 0; i < roads.Count; i++) {
                if (IsAngled(roads[i])) { hasAngled = true; break; }
            }

            if (!hasAngled) {
                // Exact legacy fast path for pure 0°/90° road networks.
                for (int a = 0; a < roads.Count; a++) {
                    bool restart = false;
                    for (int b = a + 1; b < roads.Count; b++) {
                        var r = roads[a];
                        var s = roads[b];
                        var lr = Layout(r);
                        var ls = Layout(s);
                        bool axis = lr.AcrossX;
                        if (r.Z != s.Z || !string.Equals(r.Direction, s.Direction, StringComparison.Ordinal) ||
                            !string.Equals(lr.Roadside, ls.Roadside, StringComparison.Ordinal)) continue;
                        int rotationMod = r.TwoWay ? 2 : 4;
                        if (Turn(r.Rotation) % rotationMod != Turn(s.Rotation) % rotationMod) continue;
                        bool adjacent = axis
                            ? r.X == s.X && r.W == s.W && r.Y <= s.Y + s.D && s.Y <= r.Y + r.D
                            : r.Y == s.Y && r.D == s.D && r.X <= s.X + s.W && s.X <= r.X + r.W;
                        if (!adjacent) continue;
                        roads[a] = StationRoadRecord.Create(r.Id,
                            Math.Min(r.X, s.X), Math.Min(r.Y, s.Y), r.Z,
                            Math.Max(r.X + r.W, s.X + s.W) - Math.Min(r.X, s.X),
                            Math.Max(r.Y + r.D, s.Y + s.D) - Math.Min(r.Y, s.Y),
                            r.Rotation, r.Direction,
                            r.HasFrom ? r.From : (RoadPosition?)null, r.HasTo ? r.To : (RoadPosition?)null,
                            r.RemovedFixtures, r.AutoFixtures, lr.Roadside);
                        roads.RemoveAt(b);
                        restart = true;
                        break;
                    }
                    if (restart) a = -1;
                }
                network.Roads.AddRange(roads);

                var junctions = network.Junctions;
                foreach (var node in graph.Nodes) {
                    if (node.Segments.Count < 2) continue;
                    var connected = new List<StationRoadRecord>();
                    foreach (var id in node.Segments) {
                        var segment = graph.Segment(id);
                        if (segment != null) connected.Add(segment.Road);
                    }
                    if (connected.Count < 2) continue;
                    var layouts = connected.Select(Layout).ToList();
                    if (!layouts.All(l => l.AcrossX == layouts[0].AcrossX) ||
                        layouts.All(l => l.Width == layouts[0].Width)) continue;
                    double half = layouts.Max(l => l.Width) / 2;
                    junctions.Add(new RoadJunction {
                        X0 = node.X - half, Y0 = node.Y - half, X1 = node.X + half, Y1 = node.Y + half,
                        Z = node.Z, Id = "road-merge:" + node.Id, Uncontrolled = true,
                    });
                }
                for (int a = 0; a < roads.Count; a++)
                    for (int b = a + 1; b < roads.Count; b++) {
                        var r = roads[a];
                        var s = roads[b];
                        if (r.Z != s.Z || Layout(r).AcrossX == Layout(s).AcrossX) continue;
                        double x0 = Math.Max(r.X, s.X), y0 = Math.Max(r.Y, s.Y);
                        double x1 = Math.Min(r.X + r.W, s.X + s.W), y1 = Math.Min(r.Y + r.D, s.Y + s.D);
                        if (x1 <= x0 || y1 <= y0) continue;
                        var vertical = Layout(r).AcrossX ? r : s;
                        var horizontal = vertical == r ? s : r;
                        var junction = new RoadJunction {
                            X0 = vertical.X, Y0 = horizontal.Y,
                            X1 = vertical.X + vertical.W, Y1 = horizontal.Y + horizontal.D, Z = r.Z,
                        };
                        junction.Id = JunctionId(junction);
                        junctions.Add(junction);
                    }
                for (int a = 0; a < junctions.Count; a++) {
                    bool restart = false;
                    for (int b = a + 1; b < junctions.Count; b++) {
                        var j = junctions[a];
                        var k = junctions[b];
                        if (j.Z != k.Z || j.X0 > k.X1 || j.X1 < k.X0 || j.Y0 > k.Y1 || j.Y1 < k.Y0) continue;
                        j.X0 = Math.Min(j.X0, k.X0);
                        j.Y0 = Math.Min(j.Y0, k.Y0);
                        j.X1 = Math.Max(j.X1, k.X1);
                        j.Y1 = Math.Max(j.Y1, k.Y1);
                        j.Uncontrolled = j.Uncontrolled && k.Uncontrolled;
                        j.Id = JunctionId(j);
                        junctions.RemoveAt(b);
                        restart = true;
                        break;
                    }
                    if (restart) a = -1;
                }

                var incoming = junctions.Select(_ => new List<int>()).ToList();
                var outgoing = junctions.Select(_ => new List<int>()).ToList();
                foreach (var r in roads) {
                    var fr = Frame(r);
                    var layout = Layout(r);
                    bool axis = layout.AcrossX;
                    void EmitLane(int lane, double across, int sign, RoadTrafficLaneKind laneKind,
                        bool outerLane, bool innerFastLane, int lanesPerDir) {
                        double origin = axis ? r.Y : r.X;
                        var cuts = new List<(double Lo, double Hi, int Index)>();
                        for (int index = 0; index < junctions.Count; index++) {
                            var j = junctions[index];
                            double cross = (axis ? r.X : r.Y) + across;
                            if (j.Z != r.Z || cross <= (axis ? j.X0 : j.Y0) || cross >= (axis ? j.X1 : j.Y1)) continue;
                            double lo = Math.Max(0, (axis ? j.Y0 : j.X0) - origin);
                            double hi = Math.Min(layout.Length, (axis ? j.Y1 : j.X1) - origin);
                            if (hi > lo) cuts.Add((lo, hi, index));
                        }
                        cuts = cuts.OrderBy(c => c.Lo).ToList();
                        double from = 0;
                        int prev = -1;
                        void Segment(double to, int next) {
                            if (to - from < .01) return;
                            var start = Point(r, across, sign > 0 ? from : to);
                            var end = Point(r, across, sign > 0 ? to : from);
                            int id = network.Edges.Count;
                            network.Edges.Add(new RoadEdge {
                                Road = r, Lane = lane, Sign = sign, Axis = axis,
                                Start = start, End = end, Length = to - from, Junction = -1,
                                LaneKind = laneKind, OuterLane = outerLane, InnerFastLane = innerFastLane, LanesPerDir = lanesPerDir,
                            });
                            if (prev >= 0) (sign > 0 ? outgoing : incoming)[prev].Add(id);
                            if (next >= 0) (sign > 0 ? incoming : outgoing)[next].Add(id);
                        }
                        foreach (var cut in cuts) {
                            Segment(cut.Lo, cut.Index);
                            from = cut.Hi;
                            prev = cut.Index;
                        }
                        Segment(layout.Length, -1);
                    }
                    for (int lane = 0; lane < layout.Lanes; lane++) {
                        double across = layout.CarriageStart + (lane + .5) * layout.LaneWidth;
                        int sign = LaneSign(r, lane);
                        MotorLaneMeta(r, lane, layout.Lanes, sign, fr.RightSign, out int lanesPerDir, out bool outerLane, out bool innerFastLane);
                        EmitLane(lane, across, sign, RoadTrafficLaneKind.Motor, outerLane, innerFastLane, lanesPerDir);
                    }
                    if (string.Equals(layout.Roadside, "bike-lane", StringComparison.Ordinal) && layout.Shoulder > 0 && layout.Lanes > 0) {
                        int sign0 = LaneSign(r, 0);
                        int sign1 = r.TwoWay ? LaneSign(r, layout.Lanes - 1) : sign0;
                        EmitLane(-1, layout.Shoulder * 0.5, sign0, RoadTrafficLaneKind.Bike, true, false, 1);
                        EmitLane(layout.Lanes, layout.Width - layout.Shoulder * 0.5, sign1, RoadTrafficLaneKind.Bike, true, false, 1);
                    }
                }
                int straights = network.Edges.Count;
                var starts = new Dictionary<string, List<int>>(StringComparer.Ordinal);
                for (int i = 0; i < straights; i++) {
                    var edge = network.Edges[i];
                    string key = StationRoadDocument.NodeId(edge.End, edge.Road.Z);
                    if (!starts.TryGetValue(key, out var list)) starts.Add(key, list = new List<int>());
                    list.Add(i);
                }
                for (int i = 0; i < straights; i++) {
                    var e = network.Edges[i];
                    string key = StationRoadDocument.NodeId(e.End, e.Road.Z);
                    if (!starts.TryGetValue(key, out var list)) continue;
                    foreach (int n in list) {
                        if (n == i) continue;
                        if (network.Edges[n].Axis != e.Axis || network.Edges[n].Sign != e.Sign ||
                            network.Edges[n].LaneKind != e.LaneKind) continue;
                        e.Next.Add(n);
                    }
                }
                for (int j = 0; j < junctions.Count; j++) {
                    var junction = junctions[j];
                    var motorIn = incoming[j].Where(n => network.Edges[n].LaneKind == RoadTrafficLaneKind.Motor).ToList();
                    var motorOut = outgoing[j].Where(n => network.Edges[n].LaneKind == RoadTrafficLaneKind.Motor).ToList();
                    foreach (int i in motorIn) {
                        var a = network.Edges[i];
                        var destinations = new List<(RoadTurn Turn, List<int> Edges)>();
                        int laneOrder = DriverLaneOrder(a.Axis, a.Sign);
                        var approach = motorIn
                            .Where(n => network.Edges[n].Road.Id == a.Road.Id && network.Edges[n].Axis == a.Axis && network.Edges[n].Sign == a.Sign)
                            .OrderBy(n => (network.Edges[n].Lane - a.Lane) * laneOrder)
                            .ToList();
                        foreach (int o in motorOut) {
                            var b = network.Edges[o];
                            var turn = Turn(a.Axis, a.Sign, b.Axis, b.Sign);
                            if (turn == null) continue;
                            var slot = destinations.FindIndex(d => d.Turn == turn.Value);
                            if (slot < 0) destinations.Add((turn.Value, new List<int> { o }));
                            else destinations[slot].Edges.Add(o);
                        }
                        int index = approach.IndexOf(i);
                        var permitted = LaneMovements(index, approach.Count, destinations.Select(d => d.Turn).ToList());
                        if (!junction.Uncontrolled && permitted.Count > 0) {
                            int green = RoadTrafficSignals.GreenForLanes(Layout(a.Road).Lanes);
                            if (a.Axis) junction.VerticalGreen = Math.Max(junction.VerticalGreen, green);
                            else junction.HorizontalGreen = Math.Max(junction.HorizontalGreen, green);
                        }
                        foreach (var turn in permitted) {
                            var list = destinations.First(d => d.Turn == turn).Edges;
                            list = list.OrderBy(n => (network.Edges[n].Lane - a.Lane) * DriverLaneOrder(network.Edges[n].Axis, network.Edges[n].Sign)).ToList();
                            int target = turn == RoadTurn.Left ? 0
                                : turn == RoadTurn.Right ? list.Count - 1
                                : Math.Min(list.Count - 1, (int)Math.Floor((index + .5) * list.Count / approach.Count));
                            int o = list[target];
                            var b = network.Edges[o];
                            bool hasControl = a.Axis != b.Axis;
                            var control = hasControl
                                ? (a.Axis ? new RoadPosition(a.End.X, b.Start.Y) : new RoadPosition(b.Start.X, a.End.Y))
                                : default;
                            if (Near(a.End, b.Start)) { a.Next.Add(o); continue; }
                            var connector = new RoadEdge {
                                Road = a.Road, Lane = a.Lane, Sign = a.Sign, Axis = a.Axis,
                                Start = a.End, End = b.Start, Junction = j, HasControl = hasControl, Control = control,
                                LaneKind = RoadTrafficLaneKind.Motor, OuterLane = a.OuterLane, InnerFastLane = a.InnerFastLane, LanesPerDir = a.LanesPerDir,
                            };
                            connector.Next.Add(o);
                            var previous = connector.Start;
                            for (int s = 1; s <= 16; s++) {
                                var p = EdgePoint(connector, s / 16.0);
                                connector.Length += Math.Sqrt((p.X - previous.X) * (p.X - previous.X) + (p.Y - previous.Y) * (p.Y - previous.Y));
                                previous = p;
                            }
                            a.Next.Add(network.Edges.Count);
                            network.Edges.Add(connector);
                        }
                    }
                    // Dedicated bike-lane connectors: connect bike -> bike across junctions (straight/right preferred).
                    var bikeIn = incoming[j].Where(n => network.Edges[n].LaneKind == RoadTrafficLaneKind.Bike).ToList();
                    var bikeOut = outgoing[j].Where(n => network.Edges[n].LaneKind == RoadTrafficLaneKind.Bike).ToList();
                    foreach (int i in bikeIn) {
                        var a = network.Edges[i];
                        var destinations = new List<(RoadTurn Turn, List<int> Edges)>();
                        foreach (int o in bikeOut) {
                            var b = network.Edges[o];
                            var turn = Turn(a.Axis, a.Sign, b.Axis, b.Sign);
                            if (turn == null) continue;
                            var slot = destinations.FindIndex(d => d.Turn == turn.Value);
                            if (slot < 0) destinations.Add((turn.Value, new List<int> { o }));
                            else destinations[slot].Edges.Add(o);
                        }
                        var preferred = new List<RoadTurn>();
                        if (destinations.Any(d => d.Turn == RoadTurn.Straight)) preferred.Add(RoadTurn.Straight);
                        if (destinations.Any(d => d.Turn == RoadTurn.Right)) preferred.Add(RoadTurn.Right);
                        if (preferred.Count == 0 && destinations.Any(d => d.Turn == RoadTurn.Left)) preferred.Add(RoadTurn.Left);
                        foreach (var turn in preferred) {
                            var list = destinations.First(d => d.Turn == turn).Edges;
                            list = list.OrderBy(n => {
                                var en = network.Edges[n];
                                double dx = a.End.X - en.Start.X, dy = a.End.Y - en.Start.Y;
                                return Math.Sqrt(dx * dx + dy * dy);
                            }).ToList();
                            int o = list[0];
                            var b = network.Edges[o];
                            bool hasControl = a.Axis != b.Axis;
                            var control = hasControl
                                ? (a.Axis ? new RoadPosition(a.End.X, b.Start.Y) : new RoadPosition(b.Start.X, a.End.Y))
                                : default;
                            if (Near(a.End, b.Start)) { a.Next.Add(o); continue; }
                            var connector = new RoadEdge {
                                Road = a.Road, Lane = a.Lane, Sign = a.Sign, Axis = a.Axis,
                                Start = a.End, End = b.Start, Junction = j, HasControl = hasControl, Control = control,
                                LaneKind = RoadTrafficLaneKind.Bike, OuterLane = true, InnerFastLane = false, LanesPerDir = 1,
                            };
                            connector.Next.Add(o);
                            var previous = connector.Start;
                            for (int s = 1; s <= 16; s++) {
                                var p = EdgePoint(connector, s / 16.0);
                                connector.Length += Math.Sqrt((p.X - previous.X) * (p.X - previous.X) + (p.Y - previous.Y) * (p.Y - previous.Y));
                                previous = p;
                            }
                            a.Next.Add(network.Edges.Count);
                            network.Edges.Add(connector);
                        }
                    }
                }
                var reached = new HashSet<int>(network.Edges.SelectMany(e => e.Next));
                var departures = new HashSet<int>(outgoing.SelectMany(list => list));
                for (int i = 0; i < network.Edges.Count; i++) {
                    var e = network.Edges[i];
                    if (e.Junction < 0 && !reached.Contains(i) && !departures.Contains(i)) network.Entries.Add(i);
                }
                return network;
            }

            // Generalized multi-angle road network path (supports arbitrary angles, bends & oblique T/X).
            // 1. Coalesce same-width, same-direction, same-roadside, same-heading collinear segments.
            for (int a = 0; a < roads.Count; a++) {
                bool restart = false;
                for (int b = a + 1; b < roads.Count; b++) {
                    var r = roads[a];
                    var s = roads[b];
                    if (r.Z != s.Z || !string.Equals(r.Direction, s.Direction, StringComparison.Ordinal)) continue;
                    var lr = Layout(r);
                    var ls = Layout(s);
                    if (!string.Equals(lr.Roadside, ls.Roadside, StringComparison.Ordinal) || Math.Abs(lr.Width - ls.Width) > 1e-3) continue;
                    var fr = Frame(r);
                    var fs = Frame(s);
                    if (fr.Aligned && fs.Aligned) {
                        if (fr.AcrossX != fs.AcrossX) continue;
                        int rotMod = r.TwoWay ? 2 : 4;
                        if (Turn(r.Rotation) % rotMod != Turn(s.Rotation) % rotMod) continue;
                        bool adj = fr.AcrossX
                            ? r.X == s.X && r.W == s.W && r.Y <= s.Y + s.D && s.Y <= r.Y + r.D
                            : r.Y == s.Y && r.D == s.D && r.X <= s.X + s.W && s.X <= r.X + r.W;
                        if (!adj) continue;
                        int nx = Math.Min(r.X, s.X), ny = Math.Min(r.Y, s.Y);
                        int nw = Math.Max(r.X + r.W, s.X + s.W) - nx, nd = Math.Max(r.Y + r.D, s.Y + s.D) - ny;
                        double inset = Math.Min(lr.Width * 0.5, (fr.AcrossX ? nd : nw) * 0.5);
                        var nFrom = fr.AcrossX ? new RoadPosition(nx + lr.Width * 0.5, ny + inset) : new RoadPosition(nx + inset, ny + lr.Width * 0.5);
                        var nTo = fr.AcrossX ? new RoadPosition(nx + lr.Width * 0.5, ny + nd - inset) : new RoadPosition(nx + nw - inset, ny + lr.Width * 0.5);
                        roads[a] = StationRoadRecord.Create(r.Id, nx, ny, r.Z, nw, nd, r.Rotation, r.Direction, nFrom, nTo, r.RemovedFixtures, r.AutoFixtures, lr.Roadside);
                        roads.RemoveAt(b);
                        restart = true;
                        break;
                    }
                    if (fr.Aligned != fs.Aligned) continue;
                    double cross = Math.Abs(fr.AlongX * fs.AlongY - fr.AlongY * fs.AlongX);
                    if (cross > 1e-3) continue;
                    LocalCoords(fr, fs.From.X, fs.From.Y, out double uMid, out double pS0);
                    if (Math.Abs(uMid - fr.Width * 0.5) > 0.05) continue;
                    double dot = fr.AlongX * fs.AlongX + fr.AlongY * fs.AlongY;
                    if (!r.TwoWay) {
                        int sR = Turn(r.Rotation) >= 2 ? -1 : 1;
                        int sS = Turn(s.Rotation) >= 2 ? -1 : 1;
                        if (dot * sR * sS < 0) continue;
                    }
                    LocalCoords(fr, fs.To.X, fs.To.Y, out _, out double pS1);
                    double rLo = Math.Min(fr.FromAlong, fr.ToAlong), rHi = Math.Max(fr.FromAlong, fr.ToAlong);
                    double sLo = Math.Min(pS0, pS1), sHi = Math.Max(pS0, pS1);
                    if (sLo > rHi + 0.05 || rLo > sHi + 0.05) continue;
                    double mLo = Math.Min(rLo, sLo), mHi = Math.Max(rHi, sHi);
                    var newFrom = Point(r, fr.Width * 0.5, mLo);
                    var newTo = Point(r, fr.Width * 0.5, mHi);
                    roads[a] = StationRoadDocument.Between(newFrom, newTo, r.Z, (int)Math.Round(lr.CarriageWidth),
                        r.Direction, Turn(r.Rotation) >= 2, r.Id, r.AutoFixtures, lr.Roadside);
                    roads.RemoveAt(b);
                    restart = true;
                    break;
                }
                if (restart) a = -1;
            }
            network.Roads.AddRange(roads);

            var mJunctions = network.Junctions;
            var bendCenters = new List<(double X, double Y, double Z, HashSet<string> ArmIds)>();
            var trims = new RoadTrimResult[roads.Count];
            for (int ti = 0; ti < roads.Count; ti++) trims[ti] = TrimBounds(roads[ti], roads);

            static bool PointInConvexPoly(RoadPosition pt, IReadOnlyList<RoadPosition> poly, double pad) {
                if (poly == null || poly.Count < 3) return false;
                for (int i = 0; i < poly.Count; i++) {
                    var a = poly[i];
                    var b = poly[(i + 1) % poly.Count];
                    double ex = b.X - a.X, ey = b.Y - a.Y;
                    double len = Math.Sqrt(ex * ex + ey * ey);
                    if (len < 1e-9) continue;
                    double cross = ex * (pt.Y - a.Y) - ey * (pt.X - a.X);
                    if (cross < -pad * len) return false;
                }
                return true;
            }

            static bool SegmentsIntersect2D(RoadPosition a0, RoadPosition a1, RoadPosition b0, RoadPosition b1, double eps) {
                double dax = a1.X - a0.X, day = a1.Y - a0.Y;
                double dbx = b1.X - b0.X, dby = b1.Y - b0.Y;
                double det = dax * dby - day * dbx;
                if (Math.Abs(det) < 1e-7) return false;
                double rx = b0.X - a0.X, ry = b0.Y - a0.Y;
                double t = (rx * dby - ry * dbx) / det;
                double u = (rx * day - ry * dax) / det;
                double lenA = Math.Sqrt(dax * dax + day * day);
                double lenB = Math.Sqrt(dbx * dbx + dby * dby);
                double tolA = eps / (lenA > 1e-9 ? lenA : 1.0);
                double tolB = eps / (lenB > 1e-9 ? lenB : 1.0);
                return t >= -tolA && t <= 1.0 + tolA && u >= -tolB && u <= 1.0 + tolB;
            }

            // 2. Shared-node bends (2 non-collinear arms meeting at one node) & width merges.
            foreach (var node in graph.Nodes) {
                if (node.Segments.Count != 2) continue;
                var seg0 = graph.Segment(node.Segments[0]);
                var seg1 = graph.Segment(node.Segments[1]);
                if (seg0 == null || seg1 == null) continue;
                var f0 = Frame(seg0.Road);
                var f1 = Frame(seg1.Road);
                (double X, double Y) OutDir(RoadFrame f) {
                    double dFrom = (f.From.X - node.X) * (f.From.X - node.X) + (f.From.Y - node.Y) * (f.From.Y - node.Y);
                    double dTo = (f.To.X - node.X) * (f.To.X - node.X) + (f.To.Y - node.Y) * (f.To.Y - node.Y);
                    bool atFrom = dFrom <= dTo;
                    double dx = atFrom ? f.To.X - f.From.X : f.From.X - f.To.X;
                    double dy = atFrom ? f.To.Y - f.From.Y : f.From.Y - f.To.Y;
                    double l = Math.Sqrt(dx * dx + dy * dy);
                    return l > 1e-9 ? (dx / l, dy / l) : (1, 0);
                }
                var d0 = OutDir(f0);
                var d1 = OutDir(f1);
                double dot = d0.X * d1.X + d0.Y * d1.Y;
                if (dot < -0.998) {
                    if (Math.Abs(f0.Width - f1.Width) <= 0.05) continue;
                    double half = Math.Max(f0.Width, f1.Width) * 0.5;
                    double mergeSpan = Math.Min(half, 3.5);
                    mJunctions.Add(new RoadJunction {
                        X0 = node.X - mergeSpan, Y0 = node.Y - mergeSpan, X1 = node.X + mergeSpan, Y1 = node.Y + mergeSpan,
                        Z = node.Z, Id = "road-merge:" + node.Id, Uncontrolled = true,
                        HasCenter = true, Center = new RoadPosition(node.X, node.Y),
                    });
                    continue;
                }
                bool otherHit = false;
                for (int k = 0; k < roads.Count; k++) {
                    var other = roads[k];
                    if (other.Z != node.Z) continue;
                    var fo = Frame(other);
                    double df = Math.Sqrt((fo.From.X - node.X) * (fo.From.X - node.X) + (fo.From.Y - node.Y) * (fo.From.Y - node.Y));
                    double dt = Math.Sqrt((fo.To.X - node.X) * (fo.To.X - node.X) + (fo.To.Y - node.Y) * (fo.To.Y - node.Y));
                    if (df < 0.1 || dt < 0.1) continue;
                    var oTrim = trims[k];
                    LocalCoords(fo, node.X, node.Y, out double u, out double v);
                    if (u >= -0.05 && u <= fo.Width + 0.05 && v >= oTrim.Lo - 0.05 && v <= oTrim.Hi + 0.05) { otherHit = true; break; }
                }
                if (otherHit) continue;
                if (f0.Aligned && f1.Aligned) continue;
                double deflect = Math.Acos(Math.Max(-1.0, Math.Min(1.0, -dot)));
                double maxHalf = Math.Max(f0.Width, f1.Width) * 0.5;
                double segLen0 = Math.Sqrt((f0.To.X - f0.From.X) * (f0.To.X - f0.From.X) + (f0.To.Y - f0.From.Y) * (f0.To.Y - f0.From.Y));
                double segLen1 = Math.Sqrt((f1.To.X - f1.From.X) * (f1.To.X - f1.From.X) + (f1.To.Y - f1.From.Y) * (f1.To.Y - f1.From.Y));
                double minLen = Math.Max(1.0, Math.Min(segLen0, segLen1));
                double bendCut = Math.Min(Math.Max(maxHalf * Math.Tan(Math.Min(deflect, Math.PI * 0.75) * 0.5) + 0.35, 0.75), Math.Max(0.5, minLen * 0.45));
                double pad = maxHalf;
                mJunctions.Add(new RoadJunction {
                    X0 = node.X - pad, Y0 = node.Y - pad, X1 = node.X + pad, Y1 = node.Y + pad,
                    Z = node.Z, Id = "road-bend:" + node.Id, Uncontrolled = true, Bend = true,
                    HasCenter = true, Center = new RoadPosition(node.X, node.Y), BendCut = bendCut,
                });
                var armIds = new HashSet<string>(StringComparer.Ordinal);
                for (int k = 0; k < roads.Count; k++) {
                    var c = roads[k];
                    if (c.Z != node.Z) continue;
                    var fc = Frame(c);
                    double df = Math.Sqrt((fc.From.X - node.X) * (fc.From.X - node.X) + (fc.From.Y - node.Y) * (fc.From.Y - node.Y));
                    double dt = Math.Sqrt((fc.To.X - node.X) * (fc.To.X - node.X) + (fc.To.Y - node.Y) * (fc.To.Y - node.Y));
                    if (df < 0.1 || dt < 0.1) armIds.Add(c.Id);
                }
                bendCenters.Add((node.X, node.Y, node.Z, armIds));
            }

            // 3. Controlled crossings & T-junctions between non-collinear coalesced roads.
            for (int a = 0; a < roads.Count; a++) {
                for (int b = a + 1; b < roads.Count; b++) {
                    var r = roads[a];
                    var s = roads[b];
                    if (r.Z != s.Z) continue;
                    var fr = Frame(r);
                    var fs = Frame(s);
                    double crossSin = Math.Abs(fr.AlongX * fs.AlongY - fr.AlongY * fs.AlongX);
                    if (crossSin <= 0.03) continue;
                    bool isBendPair = false;
                    for (int bc = 0; bc < bendCenters.Count; bc++) {
                        if (bendCenters[bc].Z == r.Z && bendCenters[bc].ArmIds.Count == 2 &&
                            bendCenters[bc].ArmIds.Contains(r.Id) && bendCenters[bc].ArmIds.Contains(s.Id)) {
                            isBendPair = true;
                            break;
                        }
                    }
                    if (isBendPair) continue;
                    if (fr.Aligned && fs.Aligned) {
                        double x0 = Math.Max(r.X, s.X), y0 = Math.Max(r.Y, s.Y);
                        double x1 = Math.Min(r.X + r.W, s.X + s.W), y1 = Math.Min(r.Y + r.D, s.Y + s.D);
                        if (x1 > x0 && y1 > y0) {
                            var vertical = fr.AcrossX ? r : s;
                            var horizontal = vertical == r ? s : r;
                            double bx0 = vertical.X, by0 = horizontal.Y, bx1 = vertical.X + vertical.W, by1 = horizontal.Y + horizontal.D;
                            var j = new RoadJunction {
                                X0 = bx0, Y0 = by0, X1 = bx1, Y1 = by1, Z = r.Z,
                                Poly = BoxPoly(bx0, by0, bx1, by1),
                                HasPrimaryDir = true, PrimaryDirX = 0, PrimaryDirY = 1,
                            };
                            j.Id = JunctionId(j);
                            mJunctions.Add(j);
                        }
                        continue;
                    }
                    var trimR = trims[a];
                    var trimS = trims[b];
                    static bool InsideTrimmed(RoadPosition pt, RoadFrame otherF, RoadTrimResult otherTrim) {
                        LocalCoords(otherF, pt.X, pt.Y, out double u, out double v);
                        return u >= -0.15 && u <= otherF.Width + 0.15 && v >= otherTrim.Lo - 0.15 && v <= otherTrim.Hi + 0.15;
                    }
                    var rStart = Point(r, fr.Width * 0.5, trimR.Lo);
                    var rEnd = Point(r, fr.Width * 0.5, trimR.Hi);
                    var sStart = Point(s, fs.Width * 0.5, trimS.Lo);
                    var sEnd = Point(s, fs.Width * 0.5, trimS.Hi);
                    bool rFromInS = InsideTrimmed(fr.From, fs, trimS);
                    bool rToInS = InsideTrimmed(fr.To, fs, trimS);
                    bool sFromInR = InsideTrimmed(fs.From, fr, trimR);
                    bool sToInR = InsideTrimmed(fs.To, fr, trimR);
                    bool centerlinesCross = SegmentsIntersect2D(rStart, rEnd, sStart, sEnd, 0.15);
                    if (!centerlinesCross && !rFromInS && !rToInS && !sFromInR && !sToInR) continue;

                    bool IsContinuationAt(RoadPosition pt) {
                        bool rAtFrom = Math.Sqrt((fr.From.X - pt.X) * (fr.From.X - pt.X) + (fr.From.Y - pt.Y) * (fr.From.Y - pt.Y)) < 0.1;
                        bool rAtTo = Math.Sqrt((fr.To.X - pt.X) * (fr.To.X - pt.X) + (fr.To.Y - pt.Y) * (fr.To.Y - pt.Y)) < 0.1;
                        bool sAtFrom = Math.Sqrt((fs.From.X - pt.X) * (fs.From.X - pt.X) + (fs.From.Y - pt.Y) * (fs.From.Y - pt.Y)) < 0.1;
                        bool sAtTo = Math.Sqrt((fs.To.X - pt.X) * (fs.To.X - pt.X) + (fs.To.Y - pt.Y) * (fs.To.Y - pt.Y)) < 0.1;
                        if (!(rAtFrom || rAtTo) || !(sAtFrom || sAtTo)) return false;
                        double rdx = rAtFrom ? fr.To.X - fr.From.X : fr.From.X - fr.To.X;
                        double rdy = rAtFrom ? fr.To.Y - fr.From.Y : fr.From.Y - fr.To.Y;
                        double sdx = sAtFrom ? fs.To.X - fs.From.X : fs.From.X - fs.To.X;
                        double sdy = sAtFrom ? fs.To.Y - fs.From.Y : fs.From.Y - fs.To.Y;
                        double rl = Math.Sqrt(rdx * rdx + rdy * rdy); if (rl < 1e-9) rl = 1.0;
                        double sl = Math.Sqrt(sdx * sdx + sdy * sdy); if (sl < 1e-9) sl = 1.0;
                        return (rdx * sdx + rdy * sdy) / (rl * sl) < -0.5;
                    }

                    RoadPosition[] ExtendEnd(StationRoadRecord self, RoadFrame selfF, RoadTrimResult selfTrim,
                        bool fromInside, bool toInside, RoadFrame otherF) {
                        double lo = selfTrim.Lo, hi = selfTrim.Hi;
                        bool fromIsLo = selfF.FromAlong <= selfF.ToAlong;
                        double ext = Math.Min(otherF.Width * 0.5 / Math.Max(crossSin, 0.45), otherF.Width * 0.75 + 1.0);
                        if (fromInside && !IsContinuationAt(selfF.From)) {
                            if (fromIsLo) lo = Math.Min(lo, selfTrim.Lo - ext);
                            else hi = Math.Max(hi, selfTrim.Hi + ext);
                        }
                        if (toInside && !IsContinuationAt(selfF.To)) {
                            if (fromIsLo) hi = Math.Max(hi, selfTrim.Hi + ext);
                            else lo = Math.Min(lo, selfTrim.Lo - ext);
                        }
                        return Corners(self, lo, hi);
                    }
                    var polyR = ExtendEnd(r, fr, trimR, rFromInS, rToInS, fs);
                    var polyS = ExtendEnd(s, fs, trimS, sFromInR, sToInR, fr);
                    var inter = ClipConvexPolygon(polyR, polyS);
                    if (inter.Count < 3) continue;
                    PolyBounds(inter, out double ix0, out double iy0, out double ix1, out double iy1);
                    var nj = new RoadJunction {
                        X0 = ix0, Y0 = iy0, X1 = ix1, Y1 = iy1, Z = r.Z,
                        Id = RoadPosition.Number(r.Z) + ":" + RoadPosition.Number(RoundCoord(ix0)) + ":" + RoadPosition.Number(RoundCoord(iy0)) + ":" + RoadPosition.Number(RoundCoord(ix1)) + ":" + RoadPosition.Number(RoundCoord(iy1)),
                        Poly = inter.ToArray(),
                        HasPrimaryDir = true, PrimaryDirX = fr.AlongX, PrimaryDirY = fr.AlongY,
                    };
                    mJunctions.Add(nj);
                }
            }

            // 4. Merge overlapping junctions on the same elevation.
            for (int a = 0; a < mJunctions.Count; a++) {
                bool restart = false;
                for (int b = a + 1; b < mJunctions.Count; b++) {
                    var j = mJunctions[a];
                    var k = mJunctions[b];
                    if (j.Z != k.Z) continue;
                    bool jUnctrlNode = j.Bend || (j.Id != null && j.Id.StartsWith("road-merge:", StringComparison.Ordinal));
                    bool kUnctrlNode = k.Bend || (k.Id != null && k.Id.StartsWith("road-merge:", StringComparison.Ordinal));
                    var pJ = j.Poly ?? BoxPoly(j.X0, j.Y0, j.X1, j.Y1);
                    var pK = k.Poly ?? BoxPoly(k.X0, k.Y0, k.X1, k.Y1);
                    if (jUnctrlNode && kUnctrlNode) {
                        if (!j.HasCenter || !k.HasCenter) continue;
                        double ddx = j.Center.X - k.Center.X, ddy = j.Center.Y - k.Center.Y;
                        if (ddx * ddx + ddy * ddy > 0.25) continue;
                    } else if (jUnctrlNode && j.HasCenter) {
                        if (!PointInConvexPoly(j.Center, pK, 0.5)) continue;
                    } else if (kUnctrlNode && k.HasCenter) {
                        if (!PointInConvexPoly(k.Center, pJ, 0.5)) continue;
                    } else {
                        bool overlap = j.X0 <= k.X1 && j.X1 >= k.X0 && j.Y0 <= k.Y1 && j.Y1 >= k.Y0 &&
                            (j.Poly != null || k.Poly != null ? ClipConvexPolygon(pJ, pK).Count >= 3 : true);
                        if (!overlap) continue;
                    }
                    var combined = new List<RoadPosition>(pJ.Length + pK.Length);
                    combined.AddRange(pJ);
                    combined.AddRange(pK);
                    var mergedPoly = ConvexHull2D(combined);
                    PolyBounds(mergedPoly, out double mx0, out double my0, out double mx1, out double my1);
                    j.X0 = mx0; j.Y0 = my0; j.X1 = mx1; j.Y1 = my1;
                    j.Poly = mergedPoly;
                    j.Uncontrolled = j.Uncontrolled && k.Uncontrolled;
                    j.Bend = j.Bend && k.Bend;
                    if (!j.HasPrimaryDir && k.HasPrimaryDir) {
                        j.HasPrimaryDir = true; j.PrimaryDirX = k.PrimaryDirX; j.PrimaryDirY = k.PrimaryDirY;
                    }
                    j.Id = RoadPosition.Number(j.Z) + ":" + RoadPosition.Number(RoundCoord(j.X0)) + ":" + RoadPosition.Number(RoundCoord(j.Y0)) + ":" + RoadPosition.Number(RoundCoord(j.X1)) + ":" + RoadPosition.Number(RoundCoord(j.Y1));
                    mJunctions.RemoveAt(b);
                    restart = true;
                    break;
                }
                if (restart) a = -1;
            }

            // 4b. Compute phase separation threshold per controlled angled junction.
            for (int ji = 0; ji < mJunctions.Count; ji++) {
                var j = mJunctions[ji];
                if (j.Uncontrolled || !j.HasPrimaryDir) continue;
                double minAbsDot = 1.0;
                var jPoly = j.Poly ?? BoxPoly(j.X0, j.Y0, j.X1, j.Y1);
                for (int ri = 0; ri < roads.Count; ri++) {
                    var r = roads[ri];
                    if (r.Z != j.Z) continue;
                    var fr = Frame(r);
                    var p0 = Point(r, fr.Width * 0.5, 0);
                    var p1 = Point(r, fr.Width * 0.5, fr.Length);
                    if (!ClipSegmentToPolygon(p0.X, p0.Y, p1.X, p1.Y, jPoly, out _, out _)) continue;
                    double absDot = Math.Abs(fr.AlongX * j.PrimaryDirX + fr.AlongY * j.PrimaryDirY);
                    if (absDot < minAbsDot) minAbsDot = absDot;
                }
                j.PhaseThreshold = minAbsDot <= 0.5 ? 0.707 : 0.96;
            }

            // 5. Cut each road's lanes against intersecting junctions.
            var mIncoming = mJunctions.Select(_ => new List<int>()).ToList();
            var mOutgoing = mJunctions.Select(_ => new List<int>()).ToList();
            foreach (var r in roads) {
                var fr = Frame(r);
                var layout = Layout(r);
                var trim = TrimBounds(r, roads);
                double laneMin = trim.Lo, laneMax = trim.Hi;
                void EmitAngledLane(int lane, double across, int sign, RoadTrafficLaneKind laneKind,
                    bool outerLane, bool innerFastLane, int lanesPerDir) {
                    double dirX = fr.AlongX * sign, dirY = fr.AlongY * sign;
                    var cuts = new List<(double Lo, double Hi, int Index)>();
                    var rayStart = Point(r, across, 0);
                    var rayEnd = Point(r, across, fr.Length);
                    for (int index = 0; index < mJunctions.Count; index++) {
                        var j = mJunctions[index];
                        if (j.Z != r.Z) continue;
                        if (j.Bend && j.HasCenter) {
                            double df = Math.Sqrt((fr.From.X - j.Center.X) * (fr.From.X - j.Center.X) + (fr.From.Y - j.Center.Y) * (fr.From.Y - j.Center.Y));
                            double dt = Math.Sqrt((fr.To.X - j.Center.X) * (fr.To.X - j.Center.X) + (fr.To.Y - j.Center.Y) * (fr.To.Y - j.Center.Y));
                            if (df >= 0.15 && dt >= 0.15) continue;
                            LocalCoords(fr, j.Center.X, j.Center.Y, out _, out double nodeAlong);
                            double cut = j.BendCut > 0 ? j.BendCut : fr.Width * 0.5;
                            double lo = Math.Max(laneMin, nodeAlong - cut);
                            double hi = Math.Min(laneMax, nodeAlong + cut);
                            if (hi > lo + 1e-4) cuts.Add((lo, hi, index));
                            continue;
                        }
                        var poly = j.Poly ?? BoxPoly(j.X0, j.Y0, j.X1, j.Y1);
                        if (!ClipSegmentToPolygon(rayStart.X, rayStart.Y, rayEnd.X, rayEnd.Y, poly, out double t0, out double t1)) continue;
                        double cLo = Math.Max(laneMin, t0 * fr.Length);
                        double cHi = Math.Min(laneMax, t1 * fr.Length);
                        if (cHi > cLo + 1e-4) cuts.Add((cLo, cHi, index));
                    }
                    cuts.Sort((l, rr) => l.Lo.CompareTo(rr.Lo));
                    double from = laneMin;
                    int prev = -1;
                    void Segment(double to, int next) {
                        if (to - from < 0.01) return;
                        var start = Point(r, across, sign > 0 ? from : to);
                        var end = Point(r, across, sign > 0 ? to : from);
                        int targetJ = next >= 0 && sign > 0 ? next : prev >= 0 && sign < 0 ? prev : -1;
                        int phaseJ = targetJ >= 0 ? targetJ : (prev >= 0 ? prev : next);
                        bool phaseAxis = fr.AcrossX;
                        if (phaseJ >= 0) {
                            var tj = mJunctions[phaseJ];
                            if (!tj.Uncontrolled && tj.HasPrimaryDir) {
                                double dotP = Math.Abs(dirX * tj.PrimaryDirX + dirY * tj.PrimaryDirY);
                                phaseAxis = dotP >= tj.PhaseThreshold;
                            }
                        }
                        int id = network.Edges.Count;
                        network.Edges.Add(new RoadEdge {
                            Road = r, Lane = lane, Sign = sign, Axis = phaseAxis,
                            Start = start, End = end, Length = to - from, Junction = -1,
                            HasDir = true, DirX = dirX, DirY = dirY,
                            LaneKind = laneKind, OuterLane = outerLane, InnerFastLane = innerFastLane, LanesPerDir = lanesPerDir,
                        });
                        if (prev >= 0) (sign > 0 ? mOutgoing : mIncoming)[prev].Add(id);
                        if (next >= 0) (sign > 0 ? mIncoming : mOutgoing)[next].Add(id);
                    }
                    foreach (var c in cuts) {
                        if (c.Lo > from) Segment(c.Lo, c.Index);
                        from = Math.Max(from, c.Hi);
                        prev = c.Index;
                    }
                    Segment(laneMax, -1);
                }
                for (int lane = 0; lane < layout.Lanes; lane++) {
                    double across = layout.CarriageStart + (lane + 0.5) * layout.LaneWidth;
                    int sign = LaneSign(r, lane);
                    MotorLaneMeta(r, lane, layout.Lanes, sign, fr.RightSign, out int lanesPerDir, out bool outerLane, out bool innerFastLane);
                    EmitAngledLane(lane, across, sign, RoadTrafficLaneKind.Motor, outerLane, innerFastLane, lanesPerDir);
                }
                if (string.Equals(layout.Roadside, "bike-lane", StringComparison.Ordinal) && layout.Shoulder > 0 && layout.Lanes > 0) {
                    int sign0 = LaneSign(r, 0);
                    int sign1 = r.TwoWay ? LaneSign(r, layout.Lanes - 1) : sign0;
                    EmitAngledLane(-1, layout.Shoulder * 0.5, sign0, RoadTrafficLaneKind.Bike, true, false, 1);
                    EmitAngledLane(layout.Lanes, layout.Width - layout.Shoulder * 0.5, sign1, RoadTrafficLaneKind.Bike, true, false, 1);
                }
            }

            // 6. Direct collinear joins where two straight segments touch end-to-end.
            int mStraights = network.Edges.Count;
            for (int i = 0; i < mStraights; i++) {
                var e = network.Edges[i];
                EdgeDir(e, out double dex, out double dey);
                for (int n = 0; n < mStraights; n++) {
                    if (n == i) continue;
                    var o = network.Edges[n];
                    if (o.Road.Z != e.Road.Z || o.LaneKind != e.LaneKind) continue;
                    double dx = e.End.X - o.Start.X, dy = e.End.Y - o.Start.Y;
                    if (dx * dx + dy * dy > 0.02 * 0.02) continue;
                    EdgeDir(o, out double dox, out double doy);
                    if (dex * dox + dey * doy > 0.999) e.Next.Add(n);
                }
            }

            // 7. Connect incoming -> outgoing lanes across each junction with smooth Bezier arcs.
            for (int j = 0; j < mJunctions.Count; j++) {
                var junction = mJunctions[j];
                var motorIn = mIncoming[j].Where(n => network.Edges[n].LaneKind == RoadTrafficLaneKind.Motor).ToList();
                var motorOut = mOutgoing[j].Where(n => network.Edges[n].LaneKind == RoadTrafficLaneKind.Motor).ToList();
                foreach (int i in motorIn) {
                    var a = network.Edges[i];
                    EdgeDir(a, out double dAx, out double dAy);
                    var fA = Frame(a.Road);
                    int laneOrderA = fA.RightSign * a.Sign;
                    var approach = motorIn
                        .Where(n => network.Edges[n].Road.Id == a.Road.Id && network.Edges[n].Sign == a.Sign)
                        .OrderBy(n => (network.Edges[n].Lane - a.Lane) * laneOrderA)
                        .ToList();
                    var destinations = new List<(RoadTurn Turn, List<int> Edges)>();
                    foreach (int o in motorOut) {
                        var b = network.Edges[o];
                        if (junction.Bend && b.Road.Id == a.Road.Id) continue;
                        EdgeDir(b, out double dBx, out double dBy);
                        RoadTurn? turn = junction.Bend ? (RoadTurn?)RoadTurn.Straight : Turn2D(dAx, dAy, dBx, dBy);
                        if (turn == null) continue;
                        int slot = destinations.FindIndex(d => d.Turn == turn.Value);
                        if (slot < 0) destinations.Add((turn.Value, new List<int> { o }));
                        else destinations[slot].Edges.Add(o);
                    }
                    int index = approach.IndexOf(i);
                    var permitted = LaneMovements(index, approach.Count, destinations.Select(d => d.Turn).ToList());
                    if (!junction.Uncontrolled && permitted.Count > 0) {
                        int green = RoadTrafficSignals.GreenForLanes(Layout(a.Road).Lanes);
                        if (a.Axis) junction.VerticalGreen = Math.Max(junction.VerticalGreen, green);
                        else junction.HorizontalGreen = Math.Max(junction.HorizontalGreen, green);
                    }
                    foreach (var turn in permitted) {
                        var list = destinations.First(d => d.Turn == turn).Edges;
                        list = list.OrderBy(n => {
                            var en = network.Edges[n];
                            return (en.Lane - a.Lane) * (Frame(en.Road).RightSign * en.Sign);
                        }).ToList();
                        int target = turn == RoadTurn.Left ? 0
                            : turn == RoadTurn.Right ? list.Count - 1
                            : Math.Min(list.Count - 1, (int)Math.Floor((index + 0.5) * list.Count / approach.Count));
                        int o = list[target];
                        var b = network.Edges[o];
                        if (Near(a.End, b.Start)) { a.Next.Add(o); continue; }
                        EdgeDir(b, out double dBx, out double dBy);
                        bool hasControl = TryRayRayControl(a.End, dAx, dAy, b.Start, dBx, dBy, out var control);
                        var connector = new RoadEdge {
                            Road = a.Road, Lane = a.Lane, Sign = a.Sign, Axis = a.Axis,
                            Start = a.End, End = b.Start, Junction = j, HasControl = hasControl, Control = control,
                            HasDir = true, DirX = dAx, DirY = dAy,
                            LaneKind = RoadTrafficLaneKind.Motor, OuterLane = a.OuterLane, InnerFastLane = a.InnerFastLane, LanesPerDir = a.LanesPerDir,
                        };
                        connector.Next.Add(o);
                        var previous = connector.Start;
                        for (int s = 1; s <= 16; s++) {
                            var p = EdgePoint(connector, s / 16.0);
                            connector.Length += Math.Sqrt((p.X - previous.X) * (p.X - previous.X) + (p.Y - previous.Y) * (p.Y - previous.Y));
                            previous = p;
                        }
                        a.Next.Add(network.Edges.Count);
                        network.Edges.Add(connector);
                    }
                }
                // Dedicated bike-lane connectors across angled bends & junctions.
                var bikeIn = mIncoming[j].Where(n => network.Edges[n].LaneKind == RoadTrafficLaneKind.Bike).ToList();
                var bikeOut = mOutgoing[j].Where(n => network.Edges[n].LaneKind == RoadTrafficLaneKind.Bike).ToList();
                foreach (int i in bikeIn) {
                    var a = network.Edges[i];
                    EdgeDir(a, out double dAx, out double dAy);
                    var destinations = new List<(RoadTurn Turn, List<int> Edges)>();
                    foreach (int o in bikeOut) {
                        var b = network.Edges[o];
                        if (junction.Bend && b.Road.Id == a.Road.Id) continue;
                        EdgeDir(b, out double dBx, out double dBy);
                        RoadTurn? turn = junction.Bend ? (RoadTurn?)RoadTurn.Straight : Turn2D(dAx, dAy, dBx, dBy);
                        if (turn == null) continue;
                        int slot = destinations.FindIndex(d => d.Turn == turn.Value);
                        if (slot < 0) destinations.Add((turn.Value, new List<int> { o }));
                        else destinations[slot].Edges.Add(o);
                    }
                    var preferred = new List<RoadTurn>();
                    if (destinations.Any(d => d.Turn == RoadTurn.Straight)) preferred.Add(RoadTurn.Straight);
                    if (destinations.Any(d => d.Turn == RoadTurn.Right)) preferred.Add(RoadTurn.Right);
                    if (preferred.Count == 0 && destinations.Any(d => d.Turn == RoadTurn.Left)) preferred.Add(RoadTurn.Left);
                    foreach (var turn in preferred) {
                        var list = destinations.First(d => d.Turn == turn).Edges;
                        list = list.OrderBy(n => {
                            var en = network.Edges[n];
                            double dx = a.End.X - en.Start.X, dy = a.End.Y - en.Start.Y;
                            return Math.Sqrt(dx * dx + dy * dy);
                        }).ToList();
                        int o = list[0];
                        var b = network.Edges[o];
                        if (Near(a.End, b.Start)) { a.Next.Add(o); continue; }
                        EdgeDir(b, out double dBx, out double dBy);
                        bool hasControl = TryRayRayControl(a.End, dAx, dAy, b.Start, dBx, dBy, out var control);
                        var connector = new RoadEdge {
                            Road = a.Road, Lane = a.Lane, Sign = a.Sign, Axis = a.Axis,
                            Start = a.End, End = b.Start, Junction = j, HasControl = hasControl, Control = control,
                            HasDir = true, DirX = dAx, DirY = dAy,
                            LaneKind = RoadTrafficLaneKind.Bike, OuterLane = true, InnerFastLane = false, LanesPerDir = 1,
                        };
                        connector.Next.Add(o);
                        var previous = connector.Start;
                        for (int s = 1; s <= 16; s++) {
                            var p = EdgePoint(connector, s / 16.0);
                            connector.Length += Math.Sqrt((p.X - previous.X) * (p.X - previous.X) + (p.Y - previous.Y) * (p.Y - previous.Y));
                            previous = p;
                        }
                        a.Next.Add(network.Edges.Count);
                        network.Edges.Add(connector);
                    }
                }
            }
            var mReached = new HashSet<int>(network.Edges.SelectMany(e => e.Next));
            var mDepartures = new HashSet<int>(mOutgoing.SelectMany(list => list));
            for (int i = 0; i < network.Edges.Count; i++) {
                var e = network.Edges[i];
                if (e.Junction < 0 && !mReached.Contains(i) && !mDepartures.Contains(i)) network.Entries.Add(i);
            }
            return network;
        }

        static string JunctionId(RoadJunction j) =>
            RoadPosition.Number(j.Z) + ":" + RoadPosition.Number(j.X0) + ":" + RoadPosition.Number(j.Y0) + ":" +
            RoadPosition.Number(j.X1) + ":" + RoadPosition.Number(j.Y1);

        static bool Near(RoadPosition a, RoadPosition b) =>
            Math.Sqrt((a.X - b.X) * (a.X - b.X) + (a.Y - b.Y) * (a.Y - b.Y)) < .01;

        /// <summary>One side of a junction per street, whether arriving or only leaving.</summary>
        public static List<RoadJunctionSide> JunctionSides(RoadNetwork network) {
            if (network == null) throw new ArgumentNullException(nameof(network));
            var sides = new List<RoadJunctionSide>();
            var byKey = new Dictionary<string, RoadJunctionSide>(StringComparer.Ordinal);
            void Add(int junction, RoadEdge edge, bool arriving) {
                int direction = arriving ? -edge.Sign : edge.Sign;
                var f = Frame(edge.Road);
                var pt = arriving ? edge.End : edge.Start;
                LocalCoords(f, pt.X, pt.Y, out _, out double localAlong);
                string key = junction + ":" + edge.Road.Id + ":" + direction;
                if (byKey.TryGetValue(key, out var existing)) {
                    if (arriving) existing.Axis = edge.Axis;
                    if ((!f.Aligned || network.Junctions[junction].Poly != null) && existing.HasBoundaryLocal) {
                        existing.BoundaryLocal = direction > 0
                            ? Math.Max(existing.BoundaryLocal, localAlong)
                            : Math.Min(existing.BoundaryLocal, localAlong);
                    }
                    return;
                }
                var side = new RoadJunctionSide(junction, edge.Road.Id, edge.Axis, direction,
                    arriving ? (f.AcrossX ? edge.End.Y : edge.End.X) : (f.AcrossX ? edge.Start.Y : edge.Start.X),
                    hasBoundaryLocal: true, boundaryLocal: localAlong);
                byKey.Add(key, side);
                sides.Add(side);
            }
            foreach (var edge in network.Edges) {
                if (edge.LaneKind == RoadTrafficLaneKind.Bike) continue;
                if (edge.Junction >= 0) {
                    if (edge.Next.Count > 0) Add(edge.Junction, network.Edges[edge.Next[0]], false);
                    continue;
                }
                foreach (int next in edge.Next) {
                    var connector = network.Edges[next];
                    if (connector.Junction >= 0) Add(connector.Junction, edge, true);
                }
            }
            return sides;
        }

        /// <summary>Reads the real connectors so painted permissions cannot disagree with cars.</summary>
        public static List<RoadTurn> EdgeMovements(RoadNetwork network, RoadEdge edge) {
            var result = new List<RoadTurn>();
            EdgeDir(edge, out double dInX, out double dInY);
            foreach (int n in edge.Next) {
                var connector = network.Edges[n];
                var exit = connector.Junction >= 0 ? network.Edges[connector.Next[0]] : connector;
                RoadTurn? turn;
                if (edge.HasDir || exit.HasDir) {
                    EdgeDir(exit, out double dOutX, out double dOutY);
                    turn = Turn2D(dInX, dInY, dOutX, dOutY);
                } else {
                    turn = Turn(edge.Axis, edge.Sign, exit.Axis, exit.Sign);
                }
                if (turn != null && !result.Contains(turn.Value)) result.Add(turn.Value);
            }
            return result;
        }

        /// <summary>Quadratic Bezier (or straight) point along an edge.</summary>
        public static RoadPosition EdgePoint(RoadEdge e, double t) {
            if (e == null) throw new ArgumentNullException(nameof(e));
            double u = 1 - t;
            if (e.HasControl)
                return new RoadPosition(
                    u * u * e.Start.X + 2 * u * t * e.Control.X + t * t * e.End.X,
                    u * u * e.Start.Y + 2 * u * t * e.Control.Y + t * t * e.End.Y);
            return new RoadPosition(e.Start.X + (e.End.X - e.Start.X) * t, e.Start.Y + (e.End.Y - e.Start.Y) * t);
        }

        /* ------------------------------------------------------ roadPlacement.ts */

        /// <summary>
        /// Source <c>roadSurfaceReason</c>. Supports rotated elevated slabs via <see cref="IRoadPlanSurfaceContext"/>
        /// and oriented sampling for angled roads.
        /// </summary>
        public static RoadSurfaceReason SurfaceReason(StationRoadRecord r, IRoadSurfaceContext context) {
            if (r == null) throw new ArgumentNullException(nameof(r));
            if (context == null) return RoadSurfaceReason.None;
            var planCtx = context as IRoadPlanSurfaceContext;
            var frame = Frame(r);
            bool track = false;
            bool occupied = false;
            if (frame.Aligned) {
                for (int x = r.X; x < r.X + r.W; x++)
                    for (int y = r.Y; y < r.Y + r.D; y++) {
                        bool covered = context.IsSolid(x, y, r.Z) ||
                            (planCtx != null && planCtx.IsSolidAt(x + 0.5, y + 0.5, r.Z)) ||
                            context.IsExitFloor(x, y, r.Z);
                        if (!covered && (r.Z != 0 || context.IsGroundHole(x, y, r.Z))) return RoadSurfaceReason.Ground;
                        track |= context.IsTrack(x, y, r.Z) || context.IsTrack(x, y, r.Z + 1);
                        for (int dz = 1; dz <= 4; dz++) {
                            double upZ = r.Z + dz;
                            occupied |= context.IsSolid(x, y, upZ) ||
                                (planCtx != null && planCtx.IsSolidAt(x + 0.5, y + 0.5, upZ)) ||
                                (upZ == 0 && !context.IsGroundHole(x, y, 0));
                        }
                    }
            } else {
                int na = Math.Max(1, (int)Math.Ceiling(frame.Width));
                int nl = Math.Max(1, (int)Math.Ceiling(frame.Length));
                for (int ia = 0; ia < na; ia++) {
                    double ac = (ia + 0.5) * frame.Width / na;
                    for (int il = 0; il < nl; il++) {
                        double al = (il + 0.5) * frame.Length / nl;
                        var pt = Point(r, ac, al);
                        int gx = (int)Math.Floor(pt.X), gy = (int)Math.Floor(pt.Y);
                        bool covered = (planCtx != null && planCtx.IsSolidAt(pt.X, pt.Y, r.Z)) ||
                            context.IsSolid(gx, gy, r.Z) ||
                            context.IsExitFloor(gx, gy, r.Z);
                        if (!covered && (r.Z != 0 || context.IsGroundHole(gx, gy, r.Z))) return RoadSurfaceReason.Ground;
                        track |= context.IsTrack(gx, gy, r.Z) || context.IsTrack(gx, gy, r.Z + 1);
                        for (int dz = 1; dz <= 4; dz++) {
                            double upZ = r.Z + dz;
                            occupied |= (planCtx != null && planCtx.IsSolidAt(pt.X, pt.Y, upZ)) ||
                                context.IsSolid(gx, gy, upZ) ||
                                (upZ == 0 && !context.IsGroundHole(gx, gy, 0));
                        }
                    }
                }
            }
            if (track) return RoadSurfaceReason.Track;
            if (occupied || context.OverlapsModuleEnvelope(r)) return RoadSurfaceReason.Occupied;
            return RoadSurfaceReason.None;
        }

        /// <summary>Refusal code for the edit transaction; empty means the surface accepts the road.</summary>
        public static string PlacementRefusal(StationRoadRecord r, IRoadSurfaceContext context) {
            if (r == null) return "road-invalid-record";
            var layout = Layout(r);
            if (layout.Width < (r.TwoWay ? LaneWidthConstant * 2 : LaneWidthConstant)) return "road-width";
            switch (SurfaceReason(r, context)) {
                case RoadSurfaceReason.Ground: return "road-ground";
                case RoadSurfaceReason.Track: return "track";
                case RoadSurfaceReason.Occupied: return "occupied";
                default: return null;
            }
        }

        /* --------------------------------------------------------------- helpers */

        static void MotorLaneMeta(StationRoadRecord r, int lane, int lanes, int sign, int rightSign,
            out int lanesPerDir, out bool outerLane, out bool innerFastLane) {
            lanesPerDir = r.TwoWay ? Math.Max(1, lanes / 2) : Math.Max(1, lanes);
            int driverIdx = r.TwoWay
                ? (lane < lanesPerDir ? lanesPerDir - 1 - lane : lane - lanesPerDir)
                : (rightSign * sign > 0 ? lane : lanes - 1 - lane);
            outerLane = driverIdx == lanesPerDir - 1;
            innerFastLane = lanesPerDir >= 3 && driverIdx == 0;
        }

        /// <summary>
        /// Adapts the derived lane network to packet G's engine-free traffic port.
        /// This is the only hand-off between the document/layout layer and
        /// <see cref="StationRoadTraffic"/>.
        /// </summary>
        public static RoadTrafficNetwork TrafficNetwork(RoadNetwork network) {
            if (network == null) throw new ArgumentNullException(nameof(network));
            var traffic = new RoadTrafficNetwork();
            foreach (var e in network.Edges) {
                var layout = Layout(e.Road);
                traffic.Edges.Add(new RoadTrafficEdge {
                    RoadId = e.Road.Id, RoadZ = e.Road.Z, Lane = e.Lane, Sign = e.Sign, Axis = e.Axis,
                    StartX = e.Start.X, StartY = e.Start.Y, EndX = e.End.X, EndY = e.End.Y,
                    Length = e.Length, Next = e.Next.ToArray(), Junction = e.Junction,
                    HasControl = e.HasControl, ControlX = e.Control.X, ControlY = e.Control.Y,
                    LaneKind = e.LaneKind, OuterLane = e.OuterLane, InnerFastLane = e.InnerFastLane,
                    LanesPerDir = e.LanesPerDir, Roadside = layout.Roadside, CarriageWidth = layout.CarriageWidth,
                });
            }
            foreach (var j in network.Junctions) {
                traffic.Junctions.Add(new RoadTrafficJunction {
                    Id = j.Id, Uncontrolled = j.Uncontrolled, X0 = j.X0, Y0 = j.Y0, X1 = j.X1, Y1 = j.Y1, Z = j.Z,
                    VerticalGreen = j.VerticalGreen, HorizontalGreen = j.HorizontalGreen,
                });
            }
            traffic.Entries.AddRange(network.Entries);
            return traffic;
        }

        public static int Turn(int rotation) {
            int turn = rotation % 4;
            return turn < 0 ? turn + 4 : turn;
        }

        /// <summary>Source <c>String(number)</c>: invariant and without a trailing ".0".</summary>
        public static string Number(double value) => RoadPosition.Number(value);
    }
}

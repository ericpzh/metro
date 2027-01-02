using System;
using System.Collections.Generic;

namespace Metro.Sim {
    /// <summary>
    /// Exact C# port of the pure 2D convex polygon operations in <c>game/src/sim/blockPlans.ts</c>:
    /// polygon area, containment, circle intersection, edge touching, convex subtraction,
    /// uncovered edge interval clipping, and area-weighted centroids.
    /// </summary>
    public static class StationBlockPlans {
        public const double Eps = 1e-8;
        public static readonly double[] UnitSquare = { 0, 0, 1, 0, 1, 1, 0, 1 };

        public static PlanPoint[] AbsolutePolygon(int cx, int cy, double[] relPath) {
            if (relPath == null || relPath.Length < 6) return Array.Empty<PlanPoint>();
            int n = relPath.Length / 2;
            var poly = new PlanPoint[n];
            for (int i = 0; i < n; i++) {
                poly[i] = new PlanPoint(cx + relPath[i * 2], cy + relPath[i * 2 + 1]);
            }
            return poly;
        }

        public static double[] RelativeFlat(int cx, int cy, PlanPoint[] poly) {
            if (poly == null || poly.Length == 0) return Array.Empty<double>();
            var flat = new double[poly.Length * 2];
            for (int i = 0; i < poly.Length; i++) {
                flat[i * 2] = poly[i].X - cx;
                flat[i * 2 + 1] = poly[i].Y - cy;
            }
            return flat;
        }

        public static double PolygonArea(IReadOnlyList<PlanPoint> poly) {
            if (poly == null || poly.Count < 3) return 0;
            double area = 0;
            double ox = poly[0].X, oy = poly[0].Y;
            for (int i = 2; i < poly.Count; i++) {
                area += (poly[i - 1].X - ox) * (poly[i].Y - oy) - (poly[i - 1].Y - oy) * (poly[i].X - ox);
            }
            return area * 0.5;
        }

        public static bool HasArea(IReadOnlyList<PlanPoint> poly) => PolygonArea(poly) > Eps * 0.5;

        public static bool PointInPolygon(double x, double y, IReadOnlyList<PlanPoint> poly, double tol = 1e-7) {
            if (poly == null || poly.Count < 3) return false;
            int n = poly.Count;
            for (int i = 0; i < n; i++) {
                var a = poly[i];
                var b = poly[(i + 1) % n];
                if ((b.X - a.X) * (y - a.Y) - (b.Y - a.Y) * (x - a.X) < -tol) return false;
            }
            return true;
        }

        public static void PolygonBounds(IReadOnlyList<PlanPoint> poly, out double x0, out double y0, out double x1, out double y1) {
            x0 = double.PositiveInfinity;
            y0 = double.PositiveInfinity;
            x1 = double.NegativeInfinity;
            y1 = double.NegativeInfinity;
            if (poly == null) return;
            for (int i = 0; i < poly.Count; i++) {
                double x = poly[i].X, y = poly[i].Y;
                if (x < x0) x0 = x;
                if (x > x1) x1 = x;
                if (y < y0) y0 = y;
                if (y > y1) y1 = y;
            }
        }

        /// <summary>Area-weighted centroid over one or more convex CCW world polygons.</summary>
        public static PlanPoint PolygonsCentroid(IReadOnlyList<PlanPoint[]> polys, double fallbackX, double fallbackY) {
            double totalArea = 0, sumX = 0, sumY = 0;
            if (polys != null) {
                for (int pIdx = 0; pIdx < polys.Count; pIdx++) {
                    var p = polys[pIdx];
                    if (p == null || p.Length < 3) continue;
                    double ox = p[0].X, oy = p[0].Y;
                    for (int i = 2; i < p.Length; i++) {
                        double ax = p[i - 1].X - ox, ay = p[i - 1].Y - oy;
                        double bx = p[i].X - ox, by = p[i].Y - oy;
                        double a = (ax * by - ay * bx) * 0.5;
                        if (a <= 0) continue;
                        totalArea += a;
                        sumX += a * (ox + (ax + bx) / 3.0);
                        sumY += a * (oy + (ay + by) / 3.0);
                    }
                }
            }
            if (totalArea > Eps) return new PlanPoint(sumX / totalArea, sumY / totalArea);
            return new PlanPoint(fallbackX, fallbackY);
        }

        /// <summary>True when circle `(cx, cy, radius)` intersects convex CCW polygon `poly`.</summary>
        public static bool CircleIntersectsPolygon(double cx, double cy, double radius, IReadOnlyList<PlanPoint> poly) {
            if (poly == null || poly.Count < 3) return false;
            if (PointInPolygon(cx, cy, poly, 1e-6)) return true;
            double rSq = radius * radius;
            int n = poly.Count;
            for (int i = 0; i < n; i++) {
                var a = poly[i];
                var b = poly[(i + 1) % n];
                double ex = b.X - a.X, ey = b.Y - a.Y;
                double lenSq = ex * ex + ey * ey;
                double t = lenSq > 1e-12 ? Math.Max(0.0, Math.Min(1.0, ((cx - a.X) * ex + (cy - a.Y) * ey) / lenSq)) : 0.0;
                double dx = cx - (a.X + ex * t);
                double dy = cy - (a.Y + ey * t);
                if (dx * dx + dy * dy < rSq) return true;
            }
            return false;
        }

        /// <summary>True when two convex polygon sets share a collinear opposite-wound boundary edge of length >= `minOverlap`.</summary>
        public static bool PolygonsTouchEdge(
            IReadOnlyList<PlanPoint[]> polysA,
            IReadOnlyList<PlanPoint[]> polysB,
            double minOverlap = 0.08,
            double tolerance = 0.02) {
            if (polysA == null || polysB == null) return false;
            double minEdge = Math.Max(1e-9, minOverlap - 1e-4);
            for (int ai = 0; ai < polysA.Count; ai++) {
                var pa = polysA[ai];
                if (pa == null || pa.Length < 3) continue;
                PolygonBounds(pa, out double ax0, out double ay0, out double ax1, out double ay1);
                for (int bi = 0; bi < polysB.Count; bi++) {
                    var pb = polysB[bi];
                    if (pb == null || pb.Length < 3) continue;
                    PolygonBounds(pb, out double bx0, out double by0, out double bx1, out double by1);
                    if (ax1 < bx0 - 0.02 || bx1 < ax0 - 0.02 || ay1 < by0 - 0.02 || by1 < ay0 - 0.02) continue;
                    for (int i = 0; i < pa.Length; i++) {
                        var a0 = pa[i];
                        var a1 = pa[(i + 1) % pa.Length];
                        double adx = a1.X - a0.X, ady = a1.Y - a0.Y;
                        double la = Math.Sqrt(adx * adx + ady * ady);
                        if (la < minEdge) continue;
                        double ux = adx / la, uy = ady / la;
                        double nx = uy, ny = -ux;
                        for (int j = 0; j < pb.Length; j++) {
                            var b0 = pb[j];
                            var b1 = pb[(j + 1) % pb.Length];
                            double bdx = b1.X - b0.X, bdy = b1.Y - b0.Y;
                            double lb = Math.Sqrt(bdx * bdx + bdy * bdy);
                            if (lb < minEdge) continue;
                            if ((ux * bdx + uy * bdy) / lb > -0.999) continue;
                            if (Math.Abs((b0.X - a0.X) * nx + (b0.Y - a0.Y) * ny) > tolerance) continue;
                            double t0 = (b1.X - a0.X) * ux + (b1.Y - a0.Y) * uy;
                            double t1 = (b0.X - a0.X) * ux + (b0.Y - a0.Y) * uy;
                            double lo = Math.Max(0.0, Math.Min(t0, t1));
                            double hi = Math.Min(la, Math.Max(t0, t1));
                            if (hi - lo >= minOverlap) return true;
                        }
                    }
                }
            }
            return false;
        }

        /// <summary>
        /// Subtract one convex polygon `cutter` from convex `subject`. Returns disjoint convex pieces
        /// outside `cutter`; optionally appends the convex intersection into `overlap`.
        /// </summary>
        public static List<PlanPoint[]> SubtractConvex(PlanPoint[] subject, PlanPoint[] cutter, List<PlanPoint[]> overlap = null) {
            var pieces = new List<PlanPoint[]>();
            if (subject == null || subject.Length < 3) return pieces;
            if (cutter == null || cutter.Length < 3) {
                pieces.Add(subject);
                return pieces;
            }
            var inside = subject;
            var keep = new List<PlanPoint>(subject.Length + 4);
            var outside = new List<PlanPoint>(subject.Length + 4);
            for (int i = 0; i < cutter.Length; i++) {
                double x = cutter[i].X, y = cutter[i].Y;
                var nextVert = cutter[(i + 1) % cutter.Length];
                double u = nextVert.X, v = nextVert.Y;
                double ex = u - x, ey = v - y;
                if (Math.Abs(ex) + Math.Abs(ey) < Eps) continue;

                keep.Clear();
                outside.Clear();
                var a = inside[inside.Length - 1];
                double da = ex * (a.Y - y) - ey * (a.X - x);
                for (int k = 0; k < inside.Length; k++) {
                    var b = inside[k];
                    double db = ex * (b.Y - y) - ey * (b.X - x);
                    if ((da > Eps && db < -Eps) || (db > Eps && da < -Eps)) {
                        double t = da / (da - db);
                        var pt = new PlanPoint(a.X + t * (b.X - a.X), a.Y + t * (b.Y - a.Y));
                        keep.Add(pt);
                        outside.Add(pt);
                    }
                    if (db >= -Eps) keep.Add(b);
                    if (db <= Eps) outside.Add(b);
                    a = b;
                    da = db;
                }
                if (!HasArea(keep)) {
                    pieces.Clear();
                    pieces.Add(subject);
                    return pieces;
                }
                if (HasArea(outside)) pieces.Add(outside.ToArray());
                inside = keep.ToArray();
            }
            overlap?.Add(inside);
            return pieces;
        }

        /// <summary>Subtract a list of convex occluder polygons from convex subject polygons.</summary>
        public static List<PlanPoint[]> SubtractPolygons(IReadOnlyList<PlanPoint[]> subjects, IReadOnlyList<PlanPoint[]> cutters) {
            var parts = new List<PlanPoint[]>(subjects?.Count ?? 0);
            if (subjects == null || subjects.Count == 0) return parts;
            for (int i = 0; i < subjects.Count; i++) parts.Add(subjects[i]);
            if (cutters == null || cutters.Count == 0) return parts;
            var next = new List<PlanPoint[]>();
            for (int c = 0; c < cutters.Count; c++) {
                if (parts.Count == 0) break;
                var cutter = cutters[c];
                if (cutter == null || cutter.Length < 3) continue;
                PolygonBounds(cutter, out double cx0, out double cy0, out double cx1, out double cy1);
                next.Clear();
                for (int p = 0; p < parts.Count; p++) {
                    var poly = parts[p];
                    PolygonBounds(poly, out double px0, out double py0, out double px1, out double py1);
                    if (px1 <= cx0 + Eps || cx1 <= px0 + Eps || py1 <= cy0 + Eps || cy1 <= py0 + Eps) {
                        next.Add(poly);
                    } else {
                        var sub = SubtractConvex(poly, cutter);
                        for (int s = 0; s < sub.Count; s++) next.Add(sub[s]);
                    }
                }
                var swap = parts;
                parts = next;
                next = swap;
            }
            return parts;
        }

        /// <summary>
        /// Uncovered `[t0, t1]` parameter intervals along directed CCW boundary edge `A -> B`
        /// (outward normal `(dy/len, -dx/len)`), after subtracting any adjacent convex solid
        /// polygon lying immediately on the outward side of the edge.
        /// </summary>
        public static List<(double T0, double T1)> UncoveredEdgeIntervals(
            double ax, double ay, double bx, double by,
            IReadOnlyList<PlanPoint[]> occluders,
            double probe = 1e-4) {
            var outIntervals = new List<(double, double)>();
            double dx = bx - ax, dy = by - ay;
            double len = Math.Sqrt(dx * dx + dy * dy);
            if (len < Eps) return outIntervals;
            if (occluders == null || occluders.Count == 0) {
                outIntervals.Add((0.0, 1.0));
                return outIntervals;
            }
            double tolerance = probe * 0.01;
            double nx = dy / len, ny = -dx / len;
            double sx = ax + nx * probe, sy = ay + ny * probe;
            double ex = bx + nx * probe, ey = by + ny * probe;
            double minX = Math.Min(sx, ex) - 1e-4, maxX = Math.Max(sx, ex) + 1e-4;
            double minY = Math.Min(sy, ey) - 1e-4, maxY = Math.Max(sy, ey) + 1e-4;

            var covered = new List<(double Lo, double Hi)>();
            for (int c = 0; c < occluders.Count; c++) {
                var poly = occluders[c];
                if (poly == null || poly.Length < 3) continue;
                PolygonBounds(poly, out double px0, out double py0, out double px1, out double py1);
                if (px1 < minX || px0 > maxX || py1 < minY || py0 > maxY) continue;
                double t0 = 0.0, t1 = 1.0;
                bool inside = true;
                for (int i = 0; i < poly.Length; i++) {
                    var q = poly[i];
                    var r = poly[(i + 1) % poly.Length];
                    double exq = r.X - q.X, eyq = r.Y - q.Y;
                    double d0 = exq * (sy - q.Y) - eyq * (sx - q.X);
                    double dd = exq * dy - eyq * dx;
                    if (Math.Abs(dd) < 1e-12) {
                        double edgeLen = Math.Sqrt(exq * exq + eyq * eyq);
                        if (d0 < -tolerance * Math.Min(1.0, edgeLen)) { inside = false; break; }
                    } else {
                        double t = -d0 / dd;
                        if (dd > 0) {
                            if (t > t0) t0 = t;
                        } else {
                            if (t < t1) t1 = t;
                        }
                        if (t0 >= t1 - 1e-6) { inside = false; break; }
                    }
                }
                if (inside && (t1 - t0) * len > 5.0 * probe) {
                    covered.Add((Math.Max(0.0, t0), Math.Min(1.0, t1)));
                }
            }
            if (covered.Count == 0) {
                outIntervals.Add((0.0, 1.0));
                return outIntervals;
            }
            covered.Sort((p, q) => p.Lo.CompareTo(q.Lo));
            double cur = 0.0;
            double gap = 5.0 * probe / len;
            for (int i = 0; i < covered.Count; i++) {
                var (lo, hi) = covered[i];
                if (lo > cur + gap) outIntervals.Add((cur, lo));
                if (hi > cur) cur = hi;
            }
            if (1.0 > cur + gap) outIntervals.Add((cur, 1.0));
            return outIntervals;
        }

        public static bool SameContours(IReadOnlyList<double[]> a, IReadOnlyList<double[]> b) {
            if (a == null || b == null || a.Count != b.Count) return false;
            for (int i = 0; i < a.Count; i++) {
                var pa = a[i];
                var pb = b[i];
                if (pa == null || pb == null || pa.Length != pb.Length) return false;
                for (int j = 0; j < pa.Length; j++) {
                    if (Math.Abs(pa[j] - pb[j]) > 1e-6) return false;
                }
            }
            return true;
        }

        /// <summary>True when two convex polygons have positive overlapping area (SAT).</summary>
        public static bool ConvexPolygonsOverlap(IReadOnlyList<PlanPoint> a, IReadOnlyList<PlanPoint> b, double tol = 1e-7) {
            if (a == null || b == null || a.Count < 3 || b.Count < 3) return false;
            return !HasSeparatingAxis(a, b, tol) && !HasSeparatingAxis(b, a, tol);
        }

        static bool HasSeparatingAxis(IReadOnlyList<PlanPoint> poly, IReadOnlyList<PlanPoint> other, double tol) {
            int n = poly.Count;
            for (int i = 0; i < n; i++) {
                var p0 = poly[i];
                var p1 = poly[(i + 1) % n];
                double nx = p1.Y - p0.Y, ny = -(p1.X - p0.X);
                double len = Math.Sqrt(nx * nx + ny * ny);
                if (len < 1e-12) continue;
                nx /= len; ny /= len;
                double minA = double.PositiveInfinity, maxA = double.NegativeInfinity;
                for (int k = 0; k < n; k++) {
                    double d = poly[k].X * nx + poly[k].Y * ny;
                    if (d < minA) minA = d;
                    if (d > maxA) maxA = d;
                }
                double minB = double.PositiveInfinity, maxB = double.NegativeInfinity;
                for (int k = 0; k < other.Count; k++) {
                    double d = other[k].X * nx + other[k].Y * ny;
                    if (d < minB) minB = d;
                    if (d > maxB) maxB = d;
                }
                if (maxA <= minB + tol || maxB <= minA + tol) return true;
            }
            return false;
        }

        /// <summary>Build a 4-vertex oriented rectangle polygon in world XY.</summary>
        public static PlanPoint[] OrientedBoxPolygon(
            double cx, double cy, double halfX, double halfY, double rotQuarterTurns) {
            StationBlockAxis.RotateLocal(rotQuarterTurns, halfX, 0, out double ax, out double ay);
            StationBlockAxis.RotateLocal(rotQuarterTurns, 0, halfY, out double bx, out double by);
            return new[] {
                new PlanPoint(cx - ax - bx, cy - ay - by),
                new PlanPoint(cx + ax - bx, cy + ay - by),
                new PlanPoint(cx + ax + bx, cy + ay + by),
                new PlanPoint(cx - ax + bx, cy - ay + by),
            };
        }

        /// <summary>World-space convex polygons of a cell fact (unit square if no plan; patches if present; else plan).</summary>
        public static PlanPoint[][] CellWorldPolygons(int x, int y, double[] plan, double[][] patches) {
            if (patches != null) {
                if (patches.Length == 0) return Array.Empty<PlanPoint[]>();
                var list = new List<PlanPoint[]>(patches.Length);
                for (int i = 0; i < patches.Length; i++) {
                    var p = AbsolutePolygon(x, y, patches[i]);
                    if (p.Length >= 3) list.Add(p);
                }
                return list.ToArray();
            }
            if (plan != null && plan.Length >= 6) {
                var p = AbsolutePolygon(x, y, plan);
                return p.Length >= 3 ? new[] { p } : Array.Empty<PlanPoint[]>();
            }
            return new[] { AbsolutePolygon(x, y, UnitSquare) };
        }

        /// <summary>Area-weighted centroid of a cell in world XY.</summary>
        public static PlanPoint CellWorldCentroid(int x, int y, double[] plan, double[][] patches) {
            if (plan == null && patches == null) return new PlanPoint(x + 0.5, y + 0.5);
            return PolygonsCentroid(CellWorldPolygons(x, y, plan, patches), x + 0.5, y + 0.5);
        }
    }

    public sealed class SimPlanEntry {
        public long Key;
        public int X, Y, Z;
        public int Axis;
        public bool Solid;
        public double Speed;
        public PlanPoint[][] Polys;
        public double X0, Y0, X1, Y1;
    }

    /// <summary>
    /// Sharded copy-on-write spatial index over solid <c>plan</c> cells inside <c>Metro.Sim</c>
    /// (zero engine/build deps). Mirrors <c>game/src/sim/blockPlans.ts:PlanIndex</c> for
    /// walk-graph building, incremental <see cref="StationWalkGraphWorkspace.StageCellDelta"/>,
    /// and world-to-node lookup.
    /// </summary>
    public sealed class SimPlanIndex {
        const int ShardCount = 64;
        const int ShardMask = ShardCount - 1;

        readonly Dictionary<long, SimPlanEntry>[] planShards;
        readonly Dictionary<long, List<SimPlanEntry>>[] bucketShards;
        readonly Dictionary<long, int> planChunkCounts;
        int planCount;

        public bool HasPlans => planCount > 0;

        SimPlanIndex() {
            planShards = new Dictionary<long, SimPlanEntry>[ShardCount];
            bucketShards = new Dictionary<long, List<SimPlanEntry>>[ShardCount];
            for (int s = 0; s < ShardCount; s++) {
                planShards[s] = new Dictionary<long, SimPlanEntry>();
                bucketShards[s] = new Dictionary<long, List<SimPlanEntry>>();
            }
            planChunkCounts = new Dictionary<long, int>();
        }

        SimPlanIndex(
            Dictionary<long, SimPlanEntry>[] planShards,
            Dictionary<long, List<SimPlanEntry>>[] bucketShards,
            Dictionary<long, int> planChunkCounts,
            int planCount) {
            this.planShards = planShards;
            this.bucketShards = bucketShards;
            this.planChunkCounts = planChunkCounts;
            this.planCount = planCount;
        }

        static int ShardOfKey(long key) => StationWalkGraphWorkspace.ShardOf(key) & ShardMask;

        public bool HasPlanAt(int x, int y, int z) {
            long key = StationWalkGraphWorkspace.Pack3(x, y, z);
            return planShards[ShardOfKey(key)].ContainsKey(key);
        }

        public bool TryGetPlan(int x, int y, int z, out SimPlanEntry entry) {
            long key = StationWalkGraphWorkspace.Pack3(x, y, z);
            return planShards[ShardOfKey(key)].TryGetValue(key, out entry);
        }

        public bool TryGetPlan(long key, out SimPlanEntry entry) =>
            planShards[ShardOfKey(key)].TryGetValue(key, out entry);

        public bool HasPlanNear(int x, int y, int z) {
            for (int dx = -1; dx <= 1; dx++) {
                int bx = (x + dx) >> 3;
                for (int dy = -1; dy <= 1; dy++) {
                    int by = (y + dy) >> 3;
                    if (planChunkCounts.ContainsKey(StationWalkGraphWorkspace.Pack3(bx, by, z))) return true;
                }
            }
            return false;
        }

        public SimPlanEntry EntryAt(double wx, double wy, int z, double tol = 1e-4) {
            long bk = StationWalkGraphWorkspace.Pack3((int)Math.Floor(wx), (int)Math.Floor(wy), z);
            if (!bucketShards[ShardOfKey(bk)].TryGetValue(bk, out var list)) return null;
            for (int i = 0; i < list.Count; i++) {
                var e = list[i];
                if (wx < e.X0 - tol || wx > e.X1 + tol || wy < e.Y0 - tol || wy > e.Y1 + tol) continue;
                for (int p = 0; p < e.Polys.Length; p++) {
                    if (StationBlockPlans.PointInPolygon(wx, wy, e.Polys[p], tol)) return e;
                }
            }
            return null;
        }

        public void EntriesInBox(double x0, double y0, double x1, double y1, int z, List<SimPlanEntry> outList) {
            outList.Clear();
            int gx0 = (int)Math.Floor(x0), gx1 = (int)Math.Floor(x1);
            int gy0 = (int)Math.Floor(y0), gy1 = (int)Math.Floor(y1);
            HashSet<long> seen = null;
            for (int gx = gx0; gx <= gx1; gx++) {
                for (int gy = gy0; gy <= gy1; gy++) {
                    long bk = StationWalkGraphWorkspace.Pack3(gx, gy, z);
                    if (!bucketShards[ShardOfKey(bk)].TryGetValue(bk, out var list)) continue;
                    for (int i = 0; i < list.Count; i++) {
                        var e = list[i];
                        if (e.X1 < x0 || e.X0 > x1 || e.Y1 < y0 || e.Y0 > y1) continue;
                        if (seen == null) {
                            if (outList.Count == 0) { outList.Add(e); continue; }
                            if (outList.Count == 1 && outList[0].Key == e.Key) continue;
                            seen = new HashSet<long>();
                            for (int k = 0; k < outList.Count; k++) seen.Add(outList[k].Key);
                        }
                        if (seen.Add(e.Key)) outList.Add(e);
                    }
                }
            }
        }

        public static SimPlanIndex Build(IReadOnlyList<StationCellFact> cells) {
            if (cells == null || cells.Count == 0) return null;
            bool any = false;
            for (int i = 0; i < cells.Count; i++) {
                if (cells[i].Solid && cells[i].HasPlan) { any = true; break; }
            }
            if (!any) return null;
            var idx = new SimPlanIndex();
            for (int i = 0; i < cells.Count; i++) {
                var c = cells[i];
                if (!c.Solid || !c.HasPlan) continue;
                idx.AddCell(c.X, c.Y, c.Z, c.Axis, c.Solid, c.Speed, c.Plan, c.Patches);
            }
            return idx.HasPlans ? idx : null;
        }

        static SimPlanEntry CreateEntry(int x, int y, int z, int axis, bool solid, double speed, double[] plan, double[][] patches) {
            long key = StationWalkGraphWorkspace.Pack3(x, y, z);
            var polys = StationBlockPlans.CellWorldPolygons(x, y, plan, patches);
            double x0 = double.PositiveInfinity, y0 = double.PositiveInfinity;
            double x1 = double.NegativeInfinity, y1 = double.NegativeInfinity;
            for (int p = 0; p < polys.Length; p++) {
                var poly = polys[p];
                for (int k = 0; k < poly.Length; k++) {
                    double px = poly[k].X, py = poly[k].Y;
                    if (px < x0) x0 = px;
                    if (px > x1) x1 = px;
                    if (py < y0) y0 = py;
                    if (py > y1) y1 = py;
                }
            }
            return new SimPlanEntry {
                Key = key, X = x, Y = y, Z = z, Axis = axis, Solid = solid, Speed = speed,
                Polys = polys, X0 = x0, Y0 = y0, X1 = x1, Y1 = y1,
            };
        }

        public void AddCell(int x, int y, int z, int axis, bool solid, double speed, double[] plan, double[][] patches) {
            if (!solid || plan == null || plan.Length < 6) return;
            var entry = CreateEntry(x, y, z, axis, solid, speed, plan, patches);
            var pShard = planShards[ShardOfKey(entry.Key)];
            if (pShard.TryGetValue(entry.Key, out var existing)) {
                RemoveEntryFromBuckets(existing, bucketShards, null, planChunkCounts);
            } else {
                planCount++;
            }
            pShard[entry.Key] = entry;
            InsertEntryIntoBuckets(entry, bucketShards, null, planChunkCounts);
        }

        static void InsertEntryIntoBuckets(
            SimPlanEntry entry,
            Dictionary<long, List<SimPlanEntry>>[] bShards,
            Func<int, Dictionary<long, List<SimPlanEntry>>> writableBucketShard,
            Dictionary<long, int> chunkCounts) {
            if (entry.Polys == null || entry.Polys.Length == 0 || !double.IsFinite(entry.X0)) return;
            int bx0 = (int)Math.Floor(entry.X0), bx1 = (int)Math.Floor(entry.X1);
            int by0 = (int)Math.Floor(entry.Y0), by1 = (int)Math.Floor(entry.Y1);
            for (int gx = bx0; gx <= bx1; gx++) {
                for (int gy = by0; gy <= by1; gy++) {
                    long bk = StationWalkGraphWorkspace.Pack3(gx, gy, entry.Z);
                    int sh = ShardOfKey(bk);
                    var shard = writableBucketShard != null ? writableBucketShard(sh) : bShards[sh];
                    if (!shard.TryGetValue(bk, out var list)) {
                        list = new List<SimPlanEntry>(2);
                        shard[bk] = list;
                    } else if (writableBucketShard != null) {
                        list = new List<SimPlanEntry>(list);
                        shard[bk] = list;
                    }
                    list.Add(entry);
                    long ck = StationWalkGraphWorkspace.Pack3(gx >> 3, gy >> 3, entry.Z);
                    chunkCounts[ck] = chunkCounts.TryGetValue(ck, out int cnt) ? cnt + 1 : 1;
                }
            }
        }

        static void RemoveEntryFromBuckets(
            SimPlanEntry entry,
            Dictionary<long, List<SimPlanEntry>>[] bShards,
            Func<int, Dictionary<long, List<SimPlanEntry>>> writableBucketShard,
            Dictionary<long, int> chunkCounts) {
            if (entry.Polys == null || entry.Polys.Length == 0 || !double.IsFinite(entry.X0)) return;
            int bx0 = (int)Math.Floor(entry.X0), bx1 = (int)Math.Floor(entry.X1);
            int by0 = (int)Math.Floor(entry.Y0), by1 = (int)Math.Floor(entry.Y1);
            for (int gx = bx0; gx <= bx1; gx++) {
                for (int gy = by0; gy <= by1; gy++) {
                    long bk = StationWalkGraphWorkspace.Pack3(gx, gy, entry.Z);
                    int sh = ShardOfKey(bk);
                    if (!bShards[sh].TryGetValue(bk, out var origList)) continue;
                    var shard = writableBucketShard != null ? writableBucketShard(sh) : bShards[sh];
                    if (!shard.TryGetValue(bk, out var list)) continue;
                    int found = -1;
                    for (int k = 0; k < list.Count; k++) {
                        if (list[k].Key == entry.Key) { found = k; break; }
                    }
                    if (found < 0) continue;
                    if (list.Count == 1) {
                        shard.Remove(bk);
                    } else {
                        if (writableBucketShard != null) {
                            list = new List<SimPlanEntry>(list);
                            shard[bk] = list;
                        }
                        list.RemoveAt(found);
                    }
                    long ck = StationWalkGraphWorkspace.Pack3(gx >> 3, gy >> 3, entry.Z);
                    if (chunkCounts.TryGetValue(ck, out int cnt)) {
                        if (cnt <= 1) chunkCounts.Remove(ck);
                        else chunkCounts[ck] = cnt - 1;
                    }
                }
            }
        }

        /// <summary>
        /// Copy-on-write incremental update for a <see cref="StationSessionDelta"/>.
        /// Returns <paramref name="prev"/> unchanged with zero allocations when no plan cells
        /// were added, removed, or modified.
        /// </summary>
        public static SimPlanIndex ApplyDelta(SimPlanIndex prev, StationSessionDelta delta, double unknownFloorSpeed) {
            if (delta == null) return prev;
            bool anyPlanTouch = false;
            if (prev != null) {
                for (int i = 0; i < delta.RemovedCells.Count; i++) {
                    var rc = delta.RemovedCells[i];
                    if (prev.HasPlanAt(rc.X, rc.Y, rc.Z)) { anyPlanTouch = true; break; }
                }
            }
            if (!anyPlanTouch) {
                for (int i = 0; i < delta.ChangedCells.Count; i++) {
                    var cc = delta.ChangedCells[i];
                    if ((cc.Solid && cc.HasPlan) || (prev != null && prev.HasPlanAt(cc.X, cc.Y, cc.Z))) {
                        anyPlanTouch = true;
                        break;
                    }
                }
            }
            if (!anyPlanTouch) return prev;

            Dictionary<long, SimPlanEntry>[] nextPlanShards;
            Dictionary<long, List<SimPlanEntry>>[] nextBucketShards;
            Dictionary<long, int> nextChunkCounts;
            int nextCount;
            bool[] clonedPlanShard = new bool[ShardCount];
            bool[] clonedBucketShard = new bool[ShardCount];

            if (prev != null) {
                nextPlanShards = (Dictionary<long, SimPlanEntry>[])prev.planShards.Clone();
                nextBucketShards = (Dictionary<long, List<SimPlanEntry>>[])prev.bucketShards.Clone();
                nextChunkCounts = new Dictionary<long, int>(prev.planChunkCounts);
                nextCount = prev.planCount;
            } else {
                nextPlanShards = new Dictionary<long, SimPlanEntry>[ShardCount];
                nextBucketShards = new Dictionary<long, List<SimPlanEntry>>[ShardCount];
                for (int s = 0; s < ShardCount; s++) {
                    nextPlanShards[s] = new Dictionary<long, SimPlanEntry>();
                    nextBucketShards[s] = new Dictionary<long, List<SimPlanEntry>>();
                    clonedPlanShard[s] = true;
                    clonedBucketShard[s] = true;
                }
                nextChunkCounts = new Dictionary<long, int>();
                nextCount = 0;
            }

            Dictionary<long, SimPlanEntry> WritablePlanShard(int sh) {
                if (!clonedPlanShard[sh]) {
                    nextPlanShards[sh] = new Dictionary<long, SimPlanEntry>(nextPlanShards[sh]);
                    clonedPlanShard[sh] = true;
                }
                return nextPlanShards[sh];
            }

            Func<int, Dictionary<long, List<SimPlanEntry>>> writableBucketShard = sh => {
                if (!clonedBucketShard[sh]) {
                    nextBucketShards[sh] = new Dictionary<long, List<SimPlanEntry>>(nextBucketShards[sh]);
                    clonedBucketShard[sh] = true;
                }
                return nextBucketShards[sh];
            };

            for (int i = 0; i < delta.RemovedCells.Count; i++) {
                var rc = delta.RemovedCells[i];
                long key = StationWalkGraphWorkspace.Pack3(rc.X, rc.Y, rc.Z);
                int sh = ShardOfKey(key);
                if (nextPlanShards[sh].TryGetValue(key, out var oldEntry)) {
                    WritablePlanShard(sh).Remove(key);
                    RemoveEntryFromBuckets(oldEntry, nextBucketShards, writableBucketShard, nextChunkCounts);
                    nextCount--;
                }
            }

            for (int i = 0; i < delta.ChangedCells.Count; i++) {
                var cc = delta.ChangedCells[i];
                long key = StationWalkGraphWorkspace.Pack3(cc.X, cc.Y, cc.Z);
                int sh = ShardOfKey(key);
                if (nextPlanShards[sh].TryGetValue(key, out var oldEntry)) {
                    WritablePlanShard(sh).Remove(key);
                    RemoveEntryFromBuckets(oldEntry, nextBucketShards, writableBucketShard, nextChunkCounts);
                    nextCount--;
                }
                if (cc.Solid && cc.HasPlan) {
                    double spd = double.IsNaN(cc.Speed) ? unknownFloorSpeed : cc.Speed;
                    var entry = CreateEntry(cc.X, cc.Y, cc.Z, cc.Axis, cc.Solid, spd, cc.Plan, cc.Patches);
                    WritablePlanShard(sh)[key] = entry;
                    InsertEntryIntoBuckets(entry, nextBucketShards, writableBucketShard, nextChunkCounts);
                    nextCount++;
                }
            }

            return nextCount > 0 ? new SimPlanIndex(nextPlanShards, nextBucketShards, nextChunkCounts, nextCount) : null;
        }
    }
}

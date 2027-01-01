using System;
using System.Collections.Generic;
using Metro.Sim;

namespace Metro.Build {
    public sealed class StationRimEdge {
        public PlanPoint A;
        public PlanPoint B;
        public bool Exterior;

        public StationRimEdge() { }
        public StationRimEdge(PlanPoint a, PlanPoint b, bool exterior) {
            A = a; B = b; Exterior = exterior;
        }
    }

    /// <summary>
    /// Exact C# port of <c>game/src/build/model/WallProfiles.ts</c>: offsets the true outer
    /// perimeter of an oriented/multi-angle floor union inward by 1 m, fills concave corners
    /// up to their mitre intersection (beveling acute notches where `dot < -0.875`), and
    /// partitions the resulting wall ring by each floor column's original footprint.
    /// </summary>
    public static class StationWallProfiles {
        static string PointKey(PlanPoint p) =>
            ((long)Math.Floor(p.X * 1e5 + 0.5)).ToString(System.Globalization.CultureInfo.InvariantCulture) + "," +
            ((long)Math.Floor(p.Y * 1e5 + 0.5)).ToString(System.Globalization.CultureInfo.InvariantCulture);

        static PlanPoint Inward(StationRimEdge edge) {
            double dx = edge.B.X - edge.A.X, dy = edge.B.Y - edge.A.Y;
            double len = Math.Sqrt(dx * dx + dy * dy);
            return new PlanPoint(-dy / len, dx / len);
        }

        public static Func<StationCellRecord, PlanPoint[][], StationCellPlanDraft> Build(IReadOnlyList<StationRimEdge> edges) {
            var at = new Dictionary<string, List<StationRimEdge>>(StringComparer.Ordinal);
            if (edges != null) {
                for (int i = 0; i < edges.Count; i++) {
                    var edge = edges[i];
                    var ka = PointKey(edge.A);
                    if (!at.TryGetValue(ka, out var listA)) at[ka] = listA = new List<StationRimEdge>(2);
                    listA.Add(edge);
                    var kb = PointKey(edge.B);
                    if (!at.TryGetValue(kb, out var listB)) at[kb] = listB = new List<StationRimEdge>(2);
                    listB.Add(edge);
                }
            }

            // Follow the connected exterior boundary so deep acute notches stay marked exterior.
            var queue = new List<StationRimEdge>();
            if (edges != null) {
                for (int i = 0; i < edges.Count; i++) if (edges[i].Exterior) queue.Add(edges[i]);
            }
            for (int qi = 0; qi < queue.Count; qi++) {
                var e = queue[qi];
                foreach (var pt in new[] { e.A, e.B }) {
                    if (!at.TryGetValue(PointKey(pt), out var adj)) continue;
                    for (int k = 0; k < adj.Count; k++) {
                        if (adj[k].Exterior) continue;
                        adj[k].Exterior = true;
                        queue.Add(adj[k]);
                    }
                }
            }

            var buckets = new Dictionary<long, List<PlanPoint[]>>();
            static long BucketKey(int x, int y) => ((long)(x + 32768) << 24) | (uint)(y + 32768);

            void Visit(PlanPoint[] poly, Action<long> apply) {
                StationBlockPlans.PolygonBounds(poly, out double x0, out double y0, out double x1, out double y1);
                int ix0 = (int)Math.Floor(x0), ix1 = (int)Math.Ceiling(x1);
                int iy0 = (int)Math.Floor(y0), iy1 = (int)Math.Ceiling(y1);
                for (int x = ix0; x < ix1; x++) {
                    for (int y = iy0; y < iy1; y++) apply(BucketKey(x, y));
                }
            }

            void AddStrip(PlanPoint[] poly) {
                Visit(poly, k => {
                    if (!buckets.TryGetValue(k, out var list)) buckets[k] = list = new List<PlanPoint[]>(2);
                    list.Add(poly);
                });
            }

            if (edges != null) {
                for (int i = 0; i < edges.Count; i++) {
                    var edge = edges[i];
                    if (!edge.Exterior) continue;
                    var a = edge.A;
                    var b = edge.B;
                    var inw = Inward(edge);
                    double x = inw.X, y = inw.Y;
                    var inner = new PlanPoint(b.X + x, b.Y + y);
                    AddStrip(new[] { a, b, inner, new PlanPoint(a.X + x, a.Y + y) });

                    var kb = PointKey(b);
                    if (!at.TryGetValue(kb, out var adj)) continue;
                    StationRimEdge next = null;
                    for (int k = 0; k < adj.Count; k++) {
                        var cand = adj[k];
                        if (!ReferenceEquals(cand, edge) && cand.Exterior && PointKey(cand.A) == kb) {
                            next = cand;
                            break;
                        }
                    }
                    if (next == null) continue;
                    var inwNext = Inward(next);
                    double u = inwNext.X, v = inwNext.Y;
                    if (x * v - y * u >= -1e-6) continue;
                    var far = new PlanPoint(b.X + u, b.Y + v);
                    double dot = x * u + y * v;
                    if (dot < -0.875) {
                        AddStrip(new[] { b, far, inner });
                    } else {
                        AddStrip(new[] {
                            b,
                            far,
                            new PlanPoint(b.X + (x + u) / (1.0 + dot), b.Y + (y + v) / (1.0 + dot)),
                            inner,
                        });
                    }
                }
            }

            return (StationCellRecord cell, PlanPoint[][] polys) => {
                var parts = new List<PlanPoint[]>();
                bool whole = true;
                for (int pi = 0; pi < polys.Length; pi++) {
                    var poly = polys[pi];
                    var nearby = new HashSet<PlanPoint[]>();
                    Visit(poly, k => {
                        if (buckets.TryGetValue(k, out var list)) {
                            for (int m = 0; m < list.Count; m++) nearby.Add(list[m]);
                        }
                    });
                    var left = new List<PlanPoint[]> { poly };
                    foreach (var strip in nearby) {
                        var nextLeft = new List<PlanPoint[]>();
                        for (int li = 0; li < left.Count; li++) {
                            var sub = StationBlockPlans.SubtractConvex(left[li], strip, parts);
                            for (int s = 0; s < sub.Count; s++) nextLeft.Add(sub[s]);
                        }
                        left = nextLeft;
                        if (left.Count == 0) break;
                    }
                    for (int li = 0; li < left.Count; li++) {
                        if (StationBlockPlans.PolygonArea(left[li]) > 1e-7) { whole = false; break; }
                    }
                }
                if (parts.Count == 0) return null;
                var draft = StationCellPlanDraft.FromRecord(cell);
                if (whole) return draft;
                if (draft.Plan == null) draft.Plan = (double[])StationBlockPlans.UnitSquare.Clone();
                draft.Patches = new double[parts.Count][];
                for (int p = 0; p < parts.Count; p++) {
                    draft.Patches[p] = StationBlockPlans.RelativeFlat(cell.X, cell.Y, parts[p]);
                }
                return draft;
            };
        }

        public static Func<int, int, int, int, double[], double[], double[][], IReadOnlyList<PlanPoint[]>, StationCellPlanDraft> BuildForDrafts(
            IReadOnlyList<StationRimEdge> edges) {
            var baseFn = Build(edges);
            return (int x, int y, int z, int axis, double[] plan, double[] planUv, double[][] patches, IReadOnlyList<PlanPoint[]> polys) => {
                var polyArr = new PlanPoint[polys.Count][];
                for (int i = 0; i < polys.Count; i++) polyArr[i] = polys[i];
                var synthetic = new StationCellRecord(x, y, z, "full", "solid", null, null, null, null, null,
                    0, axis, plan, planUv, patches);
                return baseFn(synthetic, polyArr);
            };
        }
    }
}

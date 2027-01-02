using System;
using System.Collections.Generic;
using Metro.Sim;

namespace Metro.Build {
    /// <summary>One clipped world-space convex polygon for the zone overlay or brush preview.</summary>
    public readonly struct StationResolvedZonePoly {
        public readonly PlanPoint[] Poly;
        public readonly double Z;
        public readonly int Display;

        public StationResolvedZonePoly(PlanPoint[] poly, double z, int display) {
            Poly = poly;
            Z = z;
            Display = display;
        }
    }

    /// <summary>One clipped world-space convex polygon for the oriented zone brush preview.</summary>
    public readonly struct StationZoneBrushPoly {
        public readonly PlanPoint[] Poly;
        public readonly double Z;

        public StationZoneBrushPoly(PlanPoint[] poly, double z) {
            Poly = poly;
            Z = z;
        }
    }

    /// <summary>
    /// Exact C# port of <c>game/src/sim/zoneTiles.ts</c>: oriented 1 m × 1 m zone-tile polygons,
    /// Sutherland-Hodgman convex intersection, spatial lookup, pruning of occluded tiles, and
    /// watertight overlay/brush polygon clipping.
    /// </summary>
    public static class StationZoneTiles {
        const double Eps = 1e-8;

        /// <summary>World-space CCW 4-corner polygon of a 1 m × 1 m tile at `(x, y, z)` in `axis` orientation.</summary>
        public static PlanPoint[] TilePolygon(int axis, int x, int y, int z) {
            int norm = StationBlockAxis.AxisDegrees(axis);
            if (norm == 0) {
                return new[] {
                    new PlanPoint(x, y),
                    new PlanPoint(x + 1, y),
                    new PlanPoint(x + 1, y + 1),
                    new PlanPoint(x, y + 1),
                };
            }
            var plan = StationBlockAxis.OrientedCellPlan(x, y, z, norm);
            return StationBlockPlans.AbsolutePolygon(x, y, plan);
        }

        /// <summary>Sutherland-Hodgman intersection of two CCW convex polygons. Returns null when area &lt;= Eps.</summary>
        public static PlanPoint[] IntersectConvex(IReadOnlyList<PlanPoint> subject, IReadOnlyList<PlanPoint> clipper) {
            if (subject == null || clipper == null || subject.Count < 3 || clipper.Count < 3) return null;
            StationBlockPlans.PolygonBounds(subject, out double sx0, out double sy0, out double sx1, out double sy1);
            StationBlockPlans.PolygonBounds(clipper, out double cx0, out double cy0, out double cx1, out double cy1);
            if (sx1 <= cx0 + Eps || cx1 <= sx0 + Eps || sy1 <= cy0 + Eps || cy1 <= sy0 + Eps) return null;

            var output = new List<PlanPoint>(subject.Count + 4);
            for (int i = 0; i < subject.Count; i++) output.Add(subject[i]);
            var next = new List<PlanPoint>(subject.Count + 4);

            for (int i = 0; i < clipper.Count; i++) {
                var a = clipper[i];
                var b = clipper[(i + 1) % clipper.Count];
                double ex = b.X - a.X;
                double ey = b.Y - a.Y;
                if (Math.Abs(ex) + Math.Abs(ey) < Eps) continue;
                next.Clear();
                if (output.Count == 0) return null;
                var s = output[output.Count - 1];
                double ds = ex * (s.Y - a.Y) - ey * (s.X - a.X);
                for (int j = 0; j < output.Count; j++) {
                    var e = output[j];
                    double de = ex * (e.Y - a.Y) - ey * (e.X - a.X);
                    if (de >= -Eps) {
                        if (ds < -Eps) {
                            double t = ds / (ds - de);
                            next.Add(new PlanPoint(s.X + t * (e.X - s.X), s.Y + t * (e.Y - s.Y)));
                        }
                        next.Add(e);
                    } else if (ds >= -Eps) {
                        double t = ds / (ds - de);
                        next.Add(new PlanPoint(s.X + t * (e.X - s.X), s.Y + t * (e.Y - s.Y)));
                    }
                    s = e;
                    ds = de;
                }
                if (next.Count < 3) return null;
                var tmp = output;
                output = next;
                next = tmp;
            }
            if (StationBlockPlans.PolygonArea(output) <= Eps * 0.5) return null;
            return output.ToArray();
        }

        public sealed class Entry {
            public readonly StationZoneTileRecord Tile;
            public readonly int Index;
            public readonly PlanPoint[] Poly;
            public readonly double X0, Y0, X1, Y1;

            public Entry(StationZoneTileRecord tile, int index, PlanPoint[] poly, double x0, double y0, double x1, double y1) {
                Tile = tile;
                Index = index;
                Poly = poly;
                X0 = x0;
                Y0 = y0;
                X1 = x1;
                Y1 = y1;
            }
        }

        public sealed class TileIndex {
            public readonly List<Entry> Entries = new List<Entry>();
            public readonly Dictionary<int, List<Entry>> ByZ = new Dictionary<int, List<Entry>>();
            readonly Dictionary<(int Bx, int By, int Z), List<Entry>> buckets = new Dictionary<(int, int, int), List<Entry>>();

            public static TileIndex Build(IReadOnlyList<StationZoneTileRecord> tiles) {
                if (tiles == null || tiles.Count == 0) return null;
                var idx = new TileIndex();
                for (int i = 0; i < tiles.Count; i++) {
                    var t = tiles[i];
                    if (t == null || !t.IsValid) continue;
                    var poly = TilePolygon(t.Axis, t.X, t.Y, t.Z);
                    StationBlockPlans.PolygonBounds(poly, out double x0, out double y0, out double x1, out double y1);
                    var entry = new Entry(t, i, poly, x0, y0, x1, y1);
                    idx.Entries.Add(entry);
                    if (!idx.ByZ.TryGetValue(t.Z, out var zList)) idx.ByZ[t.Z] = zList = new List<Entry>();
                    zList.Add(entry);
                    int bx0 = (int)Math.Floor(x0 - 0.05), bx1 = (int)Math.Floor(x1 + 0.05);
                    int by0 = (int)Math.Floor(y0 - 0.05), by1 = (int)Math.Floor(y1 + 0.05);
                    for (int bx = bx0; bx <= bx1; bx++) {
                        for (int by = by0; by <= by1; by++) {
                            var bk = (bx, by, t.Z);
                            if (!idx.buckets.TryGetValue(bk, out var bList)) idx.buckets[bk] = bList = new List<Entry>();
                            bList.Add(entry);
                        }
                    }
                }
                return idx.Entries.Count > 0 ? idx : null;
            }

            public List<Entry> EntriesInBox(double x0, double y0, double x1, double y1, int z) {
                var outList = new List<Entry>();
                if (!ByZ.ContainsKey(z)) return outList;
                int bx0 = (int)Math.Floor(x0 - 0.05), bx1 = (int)Math.Floor(x1 + 0.05);
                int by0 = (int)Math.Floor(y0 - 0.05), by1 = (int)Math.Floor(y1 + 0.05);
                HashSet<int> seen = null;
                for (int bx = bx0; bx <= bx1; bx++) {
                    for (int by = by0; by <= by1; by++) {
                        if (!buckets.TryGetValue((bx, by, z), out var bList)) continue;
                        for (int i = 0; i < bList.Count; i++) {
                            var e = bList[i];
                            if (e.X1 <= x0 + Eps || x1 <= e.X0 + Eps || e.Y1 <= y0 + Eps || y1 <= e.Y0 + Eps) continue;
                            if (seen == null) {
                                if (outList.Count == 0) { outList.Add(e); continue; }
                                if (outList.Count == 1 && outList[0].Index == e.Index) continue;
                                seen = new HashSet<int>();
                                for (int k = 0; k < outList.Count; k++) seen.Add(outList[k].Index);
                            }
                            if (seen.Add(e.Index)) outList.Add(e);
                        }
                    }
                }
                if (outList.Count > 1) outList.Sort((a, b) => a.Index.CompareTo(b.Index));
                return outList;
            }

            public StationZoneTileRecord TopAt(double wx, double wy, int z) {
                if (!ByZ.ContainsKey(z)) return null;
                int bx = (int)Math.Floor(wx), by = (int)Math.Floor(wy);
                if (!buckets.TryGetValue((bx, by, z), out var bList)) return null;
                for (int i = bList.Count - 1; i >= 0; i--) {
                    var e = bList[i];
                    if (wx < e.X0 - 1e-6 || wx > e.X1 + 1e-6 || wy < e.Y0 - 1e-6 || wy > e.Y1 + 1e-6) continue;
                    if (StationBlockPlans.PointInPolygon(wx, wy, e.Poly, 1e-6)) return e.Tile;
                }
                return null;
            }
        }

        /// <summary>Resolve effective fare zone at world point `(wx, wy, z)`.</summary>
        public static string EffectiveZoneAtPoint(TileIndex index, double wx, double wy, int z, string fallbackZone) {
            if (index != null) {
                var tile = index.TopAt(wx, wy, z);
                if (tile != null && !string.IsNullOrEmpty(tile.Zone)) return tile.Zone;
            }
            return fallbackZone ?? "";
        }

        /// <summary>Drop earlier zone tiles that are completely covered by later zone tiles at the same `z`.</summary>
        public static List<StationZoneTileRecord> PruneCovered(IReadOnlyList<StationZoneTileRecord> tiles) {
            var kept = new List<StationZoneTileRecord>();
            if (tiles == null || tiles.Count == 0) return kept;
            if (tiles.Count == 1) {
                if (tiles[0] != null && tiles[0].IsValid) kept.Add(tiles[0]);
                return kept;
            }
            var idx = TileIndex.Build(tiles);
            if (idx == null) return kept;
            var laterCutters = new List<PlanPoint[]>();
            for (int i = 0; i < idx.Entries.Count; i++) {
                var entry = idx.Entries[i];
                laterCutters.Clear();
                var near = idx.EntriesInBox(entry.X0, entry.Y0, entry.X1, entry.Y1, entry.Tile.Z);
                for (int j = 0; j < near.Count; j++) {
                    if (near[j].Index > entry.Index) laterCutters.Add(near[j].Poly);
                }
                if (laterCutters.Count == 0) {
                    kept.Add(entry.Tile);
                    continue;
                }
                var rem = StationBlockPlans.SubtractPolygons(new[] { entry.Poly }, laterCutters);
                if (rem.Count > 0) kept.Add(entry.Tile);
            }
            return kept;
        }

        /// <summary>World-space convex polygons of a cell record (respecting `plan`, `patches`, and 2D cuts).</summary>
        public static List<PlanPoint[]> CellWorldPolygons(StationCellRecord cell) {
            var list = new List<PlanPoint[]>();
            if (cell == null) return list;
            if (cell.HasPatches) {
                for (int i = 0; i < cell.Patches.Length; i++) {
                    var poly = StationBlockPlans.AbsolutePolygon(cell.X, cell.Y, cell.Patches[i]);
                    if (poly.Length >= 3) list.Add(poly);
                }
                return list;
            }
            if (cell.HasPlan) {
                var poly = StationBlockPlans.AbsolutePolygon(cell.X, cell.Y, cell.Plan);
                if (poly.Length >= 3) list.Add(poly);
                return list;
            }
            list.Add(new[] {
                new PlanPoint(cell.X, cell.Y),
                new PlanPoint(cell.X + 1, cell.Y),
                new PlanPoint(cell.X + 1, cell.Y + 1),
                new PlanPoint(cell.X, cell.Y + 1),
            });
            return list;
        }

        /// <summary>Clip candidate brush tiles in orientation `axis` to walkable floors at `z` for the preview ghost.</summary>
        public static List<StationZoneBrushPoly> ClipBrushTilesToFloors(
            StationZoneWorld world,
            StationIndex index,
            int axis,
            IReadOnlyList<StationCellKey> tiles) {
            var outList = new List<StationZoneBrushPoly>();
            if (world == null || tiles == null || tiles.Count == 0) return outList;
            int targetZ = tiles[0].Z;
            var surfaceLift = StationZoneSurfaceLiftIndex.Build(index);
            var buckets = new Dictionary<(int Bx, int By), List<(StationCellRecord Cell, List<PlanPoint[]> Polys, double X0, double Y0, double X1, double Y1, double Lift)>>();
            var explicitAtGround = targetZ == world.GroundZ ? new HashSet<(int, int)>() : null;

            var doc = index?.Document;
            if (doc != null) {
                var pages = doc.CellPages;
                for (int p = 0; p < pages.PageCount; p++) {
                    var span = pages.PageSpan(p);
                    for (int i = 0; i < span.Length; i++) {
                        var c = span[i];
                        if (c == null || c.Z != targetZ) continue;
                        if (explicitAtGround != null && !c.HasPlan) explicitAtGround.Add((c.X, c.Y));
                        if (!world.IsFloor(c.Key)) continue;
                        var polys = CellWorldPolygons(c);
                        if (polys.Count == 0) continue;
                        double x0 = double.PositiveInfinity, y0 = double.PositiveInfinity;
                        double x1 = double.NegativeInfinity, y1 = double.NegativeInfinity;
                        for (int k = 0; k < polys.Count; k++) {
                            StationBlockPlans.PolygonBounds(polys[k], out double px0, out double py0, out double px1, out double py1);
                            if (px0 < x0) x0 = px0; if (py0 < y0) y0 = py0;
                            if (px1 > x1) x1 = px1; if (py1 > y1) y1 = py1;
                        }
                        var fe = (c, polys, x0, y0, x1, y1, surfaceLift.LiftAt(c.X, c.Y, c.Z));
                        int bx0 = (int)Math.Floor(x0 - 0.05), bx1 = (int)Math.Floor(x1 + 0.05);
                        int by0 = (int)Math.Floor(y0 - 0.05), by1 = (int)Math.Floor(y1 + 0.05);
                        for (int bx = bx0; bx <= bx1; bx++) {
                            for (int by = by0; by <= by1; by++) {
                                if (!buckets.TryGetValue((bx, by), out var list)) buckets[(bx, by)] = list = new List<(StationCellRecord, List<PlanPoint[]>, double, double, double, double, double)>();
                                list.Add(fe);
                            }
                        }
                    }
                }
            }

            var seen = new HashSet<StationCellKey>();
            var explicitPolys = new List<PlanPoint[]>();
            for (int t = 0; t < tiles.Count; t++) {
                var key = tiles[t];
                if (key.Z != targetZ) continue;
                var poly = TilePolygon(axis, key.X, key.Y, key.Z);
                StationBlockPlans.PolygonBounds(poly, out double x0, out double y0, out double x1, out double y1);
                int bx0 = (int)Math.Floor(x0 - 0.05), bx1 = (int)Math.Floor(x1 + 0.05);
                int by0 = (int)Math.Floor(y0 - 0.05), by1 = (int)Math.Floor(y1 + 0.05);
                seen.Clear();
                explicitPolys.Clear();
                for (int bx = bx0; bx <= bx1; bx++) {
                    for (int by = by0; by <= by1; by++) {
                        if (!buckets.TryGetValue((bx, by), out var list)) continue;
                        for (int i = 0; i < list.Count; i++) {
                            var fe = list[i];
                            if (!seen.Add(fe.Cell.Key)) continue;
                            if (fe.X1 <= x0 + Eps || x1 <= fe.X0 + Eps || fe.Y1 <= y0 + Eps || y1 <= fe.Y0 + Eps) continue;
                            for (int fp = 0; fp < fe.Polys.Count; fp++) {
                                var inter = IntersectConvex(poly, fe.Polys[fp]);
                                if (inter != null) {
                                    outList.Add(new StationZoneBrushPoly(inter, targetZ + 1.0 + fe.Lift));
                                    if (explicitAtGround != null) explicitPolys.Add(fe.Polys[fp]);
                                }
                            }
                        }
                    }
                }
                if (targetZ == world.GroundZ) {
                    int gx0 = (int)Math.Floor(x0), gx1 = (int)Math.Floor(x1 - Eps);
                    int gy0 = (int)Math.Floor(y0), gy1 = (int)Math.Floor(y1 - Eps);
                    for (int gx = gx0; gx <= gx1; gx++) {
                        for (int gy = gy0; gy <= gy1; gy++) {
                            if (explicitAtGround != null && explicitAtGround.Contains((gx, gy))) continue;
                            if (!world.IsFloor(gx, gy, targetZ)) continue;
                            var gPoly = new[] {
                                new PlanPoint(gx, gy),
                                new PlanPoint(gx + 1, gy),
                                new PlanPoint(gx + 1, gy + 1),
                                new PlanPoint(gx, gy + 1),
                            };
                            IReadOnlyList<PlanPoint[]> clipped = explicitPolys.Count > 0
                                ? (IReadOnlyList<PlanPoint[]>)StationBlockPlans.SubtractPolygons(new[] { gPoly }, explicitPolys)
                                : new[] { gPoly };
                            double lift = surfaceLift.LiftAt(gx, gy, targetZ);
                            for (int gp = 0; gp < clipped.Count; gp++) {
                                var inter = IntersectConvex(poly, clipped[gp]);
                                if (inter != null) outList.Add(new StationZoneBrushPoly(inter, targetZ + 1.0 + lift));
                            }
                        }
                    }
                }
            }
            return outList;
        }
    }
}

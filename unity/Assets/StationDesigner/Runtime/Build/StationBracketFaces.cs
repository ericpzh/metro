using System;
using System.Collections.Generic;
using System.Linq;
using Metro.Sim;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using Point = System.ValueTuple<double, double>;

namespace Metro.Build {
    /// <summary>Bracket face geometry. Mirrors game/src/sim/bracketFaces.ts.</summary>
    public static class StationBracketFaces {
        const double HalfPlate = 0.08, HalfHeight = 0.20, Centre = 0.75, Eps = 1e-7;

        public readonly struct Pose {
            public readonly double X, Y, Turn, Lift;
            public Pose(double x, double y, double turn, double lift) {
                X = x; Y = y; Turn = turn; Lift = lift;
            }

            public string Json() => new JObject {
                ["x"] = X, ["y"] = Y, ["turn"] = Turn, ["lift"] = Lift,
            }.ToString(Formatting.None);
        }

        public readonly struct WallFaceSpec {
            public readonly double HalfW, Depth, Z0, Z1;
            public readonly int WidthCells;
            public readonly bool NarrowAllowed;
            public WallFaceSpec(double halfW, double depth, double z0, double z1, int widthCells = 0, bool narrowAllowed = false) {
                HalfW = halfW; Depth = depth; Z0 = z0; Z1 = z1; WidthCells = widthCells; NarrowAllowed = narrowAllowed;
            }
        }

        public static bool TryPose(ModuleConfig config, out Pose pose) => TryPoseKey(config, "bracketFace", out pose);

        public static bool TryWallFace(ModuleConfig config, out Pose pose) => TryPoseKey(config, "wallFace", out pose);

        static bool TryPoseKey(ModuleConfig config, string keyName, out Pose pose) {
            pose = default;
            if (config == null) return false;
            string json = config.Json(keyName);
            if (string.IsNullOrEmpty(json)) return false;
            try {
                var obj = JObject.Parse(json);
                if (!Read("x", out var x) || !Read("y", out var y) ||
                    !Read("turn", out var turn) || !Read("lift", out var lift)) return false;
                pose = new Pose(x, y, turn, lift);
                return true;
                bool Read(string key, out double value) {
                    value = 0;
                    if (obj[key]?.Type != JTokenType.Float && obj[key]?.Type != JTokenType.Integer) return false;
                    value = (double)obj[key];
                    return !double.IsNaN(value) && !double.IsInfinity(value);
                }
            } catch (JsonException) {
                return false;
            }
        }

        static Point[] Rect(double x0, double y0, double x1, double y1) =>
            new Point[] { (x0, y0), (x1, y0), (x1, y1), (x0, y1) };

        static IEnumerable<(Point A, Point B)> Edges(Point[] polygon) {
            for (int i = 0; i < polygon.Length; i++)
                yield return (polygon[i], polygon[(i + 1) % polygon.Length]);
        }

        static Point[] WedgeRect(StationWallSide side, double depth) => side switch {
            StationWallSide.N => Rect(0, 1 - depth, 1, 1),
            StationWallSide.S => Rect(0, 0, 1, depth),
            StationWallSide.E => Rect(1 - depth, 0, 1, 1),
            _ => Rect(0, 0, depth, 1),
        };

        static IEnumerable<Point[]> Sections(StationCellShape shape, double low, double high) {
            if (!shape.IsTriangle) {
                var rects = shape.Kind == StationShapeKind.Cuts
                    ? StationCellRules.CutRectangles(shape.Mask) : new List<StationCutRect> { StationCellRules.Bounds(shape) };
                return rects.Select(r => Rect(r.X0, r.Y0, r.X1, r.Y1));
            }
            if (shape.Triangle != StationTriangleKind.Plan)
                return new[] { WedgeRect(shape.Side, shape.Triangle == StationTriangleKind.Upper ? 1 - low : high) };
            var (x, y) = StationCellRules.PlanTriangleCorner(shape.Side);
            Point a = (x, y), b = (1 - x, y), c = (x, 1 - y);
            return new[] { x == y ? new[] { a, b, c } : new[] { a, c, b } };
        }

        static IEnumerable<(Point A, Point B)> Faces(StationCellShape shape) {
            if (shape.Kind != StationShapeKind.Cuts) {
                foreach (var edge in Edges(Sections(shape, 0, 1).First())) yield return edge;
                yield break;
            }
            var parts = StationCellRules.CutRectangles(shape.Mask);
            foreach (var r in parts) {
                foreach (var (a, b) in Edges(Rect(r.X0, r.Y0, r.X1, r.Y1))) {
                    double dx = b.Item1 - a.Item1, dy = b.Item2 - a.Item2;
                    int count = (int)Math.Round(2 * Math.Sqrt(dx * dx + dy * dy));
                    Point Step(int t) => (a.Item1 + dx * t / count, a.Item2 + dy * t / count);
                    for (int i = 0; i < count; i++) {
                        var p = Step(i); var q = Step(i + 1);
                        double x = (p.Item1 + q.Item1) / 2 + dy * Eps, y = (p.Item2 + q.Item2) / 2 - dx * Eps;
                        if (!parts.Any(part => x > part.X0 && x < part.X1 && y > part.Y0 && y < part.Y1))
                            yield return (p, q);
                    }
                }
            }
        }

        static Point[] FlatToPoints(double[] path) {
            int n = path.Length / 2;
            var pts = new Point[n];
            for (int i = 0; i < n; i++) pts[i] = (path[i * 2], path[i * 2 + 1]);
            return pts;
        }

        static bool PointInConvexLocal(double px, double py, Point[] poly) {
            for (int i = 0; i < poly.Length; i++) {
                var a = poly[i];
                var b = poly[(i + 1) % poly.Length];
                if ((b.Item1 - a.Item1) * (py - a.Item2) - (b.Item2 - a.Item2) * (px - a.Item1) < -Eps) return false;
            }
            return true;
        }

        static IEnumerable<Point[]> CellSections(StationCellRecord cell, double low, double high) {
            var shape = StationCellRules.ShapeOf(cell.Tags);
            if (!cell.HasPlan) return Sections(shape, low, high);
            if (!cell.HasPatches && shape.IsTriangle && shape.Triangle != StationTriangleKind.Plan) {
                double depth = shape.Triangle == StationTriangleKind.Upper ? 1 - low : high;
                var wRect = WedgeRect(shape.Side, depth);
                var mapped = new Point[wRect.Length];
                for (int i = 0; i < wRect.Length; i++) {
                    StationBlockAxis.MapPlanPoint(cell.Plan, wRect[i].Item1, wRect[i].Item2, out double mx, out double my);
                    mapped[i] = (mx, my);
                }
                return new[] { mapped };
            }
            var contours = StationCellPlans.Contours(cell);
            var list = new List<Point[]>(contours.Length);
            for (int i = 0; i < contours.Length; i++) {
                if (contours[i] != null && contours[i].Length >= 6) list.Add(FlatToPoints(contours[i]));
            }
            return list;
        }

        static IEnumerable<Point[]> CellSupportSections(StationCellRecord cell, double low, double high) {
            var shape = StationCellRules.ShapeOf(cell.Tags);
            if (!cell.HasPlan) return SolidSupportSections(shape, low, high);
            if (!cell.HasPatches && shape.IsTriangle && shape.Triangle != StationTriangleKind.Plan) {
                double depth = shape.Triangle == StationTriangleKind.Upper ? 1 - high : low;
                if (depth <= Eps) return Array.Empty<Point[]>();
                var wRect = WedgeRect(shape.Side, depth);
                var mapped = new Point[wRect.Length];
                for (int i = 0; i < wRect.Length; i++) {
                    StationBlockAxis.MapPlanPoint(cell.Plan, wRect[i].Item1, wRect[i].Item2, out double mx, out double my);
                    mapped[i] = (mx, my);
                }
                return new[] { mapped };
            }
            var contours = StationCellPlans.Contours(cell);
            var list = new List<Point[]>(contours.Length);
            for (int i = 0; i < contours.Length; i++) {
                if (contours[i] != null && contours[i].Length >= 6) list.Add(FlatToPoints(contours[i]));
            }
            return list;
        }

        static IEnumerable<(Point A, Point B)> CellFaces(StationCellRecord cell) {
            var shape = StationCellRules.ShapeOf(cell.Tags);
            if (!cell.HasPlan) {
                if (shape.IsFull) yield break;
                foreach (var edge in Faces(shape)) yield return edge;
                yield break;
            }
            var polys = CellSections(cell, 0, 1).ToList();
            if (polys.Count == 1) {
                foreach (var edge in Edges(polys[0])) yield return edge;
                yield break;
            }
            for (int pi = 0; pi < polys.Count; pi++) {
                foreach (var (a, b) in Edges(polys[pi])) {
                    double dx = b.Item1 - a.Item1, dy = b.Item2 - a.Item2;
                    double len = Math.Sqrt(dx * dx + dy * dy);
                    if (len < Eps) continue;
                    double mx = (a.Item1 + b.Item1) * 0.5 + (dy / len) * 1e-4;
                    double my = (a.Item2 + b.Item2) * 0.5 - (dx / len) * 1e-4;
                    bool insideOther = false;
                    for (int oi = 0; oi < polys.Count; oi++) {
                        if (oi != pi && PointInConvexLocal(mx, my, polys[oi])) { insideOther = true; break; }
                    }
                    if (!insideOther) yield return (a, b);
                }
            }
        }

        static bool Fit(StationCellShape shape, (Point A, Point B) edge, double x, double y,
                out Pose pose, out double distance, out double nx, out double ny, bool snap = false, double[] plan = null) {
            pose = default;
            var (a, b) = edge;
            double dx = b.Item1 - a.Item1, dy = b.Item2 - a.Item2;
            double len = Math.Sqrt(dx * dx + dy * dy);
            if (len < Eps) { distance = double.PositiveInfinity; nx = ny = 0; return false; }
            double tx = dx / len, ty = dy / len;
            nx = ty; ny = -tx;
            double target = (x - a.Item1) * tx + (y - a.Item2) * ty;
            double nearest = Math.Clamp(target, 0, len);
            double ex = x - a.Item1 - tx * nearest, ey = y - a.Item2 - ty * nearest;
            distance = Math.Sqrt(ex * ex + ey * ey);
            double lo = HalfPlate, hi = len - HalfPlate, lift = 0;
            if (shape.IsTriangle && shape.Triangle != StationTriangleKind.Plan) {
                double Tall(Point p) {
                    if (plan == null) {
                        return shape.Side switch {
                            StationWallSide.N => p.Item2, StationWallSide.S => 1 - p.Item2,
                            StationWallSide.E => p.Item1, _ => 1 - p.Item1,
                        };
                    }
                    double ux = plan[2] - plan[0], uy = plan[3] - plan[1];
                    double uLen = Math.Sqrt(ux * ux + uy * uy);
                    if (uLen < Eps) uLen = 1;
                    double c = ux / uLen, s = uy / uLen;
                    double rx = p.Item1 - plan[0], ry = p.Item2 - plan[1];
                    double u = rx * c + ry * s, v = -rx * s + ry * c;
                    return shape.Side switch {
                        StationWallSide.N => v, StationWallSide.S => 1 - v,
                        StationWallSide.E => u, _ => 1 - u,
                    };
                }
                double start = Tall(a), end = Tall(b);
                if (start <= Eps && end <= Eps) return false;
                if (Math.Abs(start - end) > Eps) {
                    if (shape.Triangle == StationTriangleKind.Upper) lift = -0.12;
                    double depth = shape.Triangle == StationTriangleKind.Upper ? 1 - (Centre + lift + HalfHeight) : Centre - HalfHeight;
                    if (start > end) hi = Math.Min(hi, depth - HalfPlate);
                    else lo = Math.Max(lo, len - depth + HalfPlate);
                }
            }
            if (lo > hi + Eps) return false;
            double at = snap ? (lo + hi) / 2 : Math.Clamp(target, lo, hi);
            pose = new Pose(a.Item1 + tx * at, a.Item2 + ty * at, Math.Atan2(-nx, ny) / (Math.PI / 2), lift);
            return true;
        }

        public static bool Snap(StationCellRecord cell, StationPlacementHit hit, out Pose pose) {
            pose = default;
            if (cell == null) return false;
            var shape = StationCellRules.ShapeOf(cell.Tags);
            if (shape.IsFull && !cell.HasPlan) return false;
            int dx = hit.PlaceX - hit.X, dy = hit.PlaceY - hit.Y;
            if (dx == 0 && dy == 0 && (!shape.IsTriangle || shape.Triangle == StationTriangleKind.Plan ||
                hit.Point.Z <= cell.Z + Eps || hit.Point.Z >= cell.Z + 1 - Eps)) return false;
            double score = double.PositiveInfinity;
            foreach (var edge in CellFaces(cell)) {
                if (!Fit(shape, edge, hit.Point.X - cell.X, hit.Point.Y - cell.Y, out var fit, out var distance, out var nx, out var ny, snap: true, plan: cell.Plan)) continue;
                double rank = distance - Eps * (nx * dx + ny * dy);
                if (rank >= score) continue;
                pose = fit;
                score = rank;
            }
            return !double.IsPositiveInfinity(score);
        }

        public static bool IsPsdEndCover(StationModuleRecord m) =>
            m != null && m.Type == "psd-end" && m.Config.Text("variant") == "cover";

        public static StationModuleRecord FindPsdEndCoverAt(StationIndex index, int x, int y, int z) {
            if (index == null) return null;
            var list = index.ModulesOfType("psd-end");
            for (int i = 0; i < list.Count; i++) {
                var m = list[i];
                if (IsPsdEndCover(m) && m.X == x && m.Y == y && m.Z == z) return m;
            }
            return null;
        }

        public static void PsdEndCoverRect(StationModuleRecord m, out double x0, out double y0, out double x1, out double y1) {
            int side = m.Config.Text("side") == "right" ? 1 : -1;
            double width = m.Config.Number("width", 1);
            double depth = m.Config.Number("depth", 0.24);
            StationFootprints.RotateLocal(m.Rotation, m.OffsetX, side * 0.34 + m.OffsetY, out var cx, out var cy);
            StationFootprints.RotateLocal(m.Rotation, 1, 0, out var axX, out var axY);
            StationFootprints.RotateLocal(m.Rotation, 0, 1, out var ayX, out var ayY);
            double rx = Math.Abs(axX) * width * 0.5 + Math.Abs(ayX) * depth * 0.5;
            double ry = Math.Abs(axY) * width * 0.5 + Math.Abs(ayY) * depth * 0.5;
            x0 = 0.5 + cx - rx;
            y0 = 0.5 + cy - ry;
            x1 = 0.5 + cx + rx;
            y1 = 0.5 + cy + ry;
        }

        static bool FitRectEdge((Point A, Point B) edge, double x, double y,
                out Pose pose, out double distance, out double nx, out double ny, bool snap = false) {
            pose = default;
            var (a, b) = edge;
            double dx = b.Item1 - a.Item1, dy = b.Item2 - a.Item2;
            double len = Math.Sqrt(dx * dx + dy * dy);
            if (len < Eps) { distance = double.PositiveInfinity; nx = ny = 0; return false; }
            double tx = dx / len, ty = dy / len;
            nx = ty; ny = -tx;
            double target = (x - a.Item1) * tx + (y - a.Item2) * ty;
            double nearest = Math.Clamp(target, 0, len);
            double ex = x - a.Item1 - tx * nearest, ey = y - a.Item2 - ty * nearest;
            distance = Math.Sqrt(ex * ex + ey * ey);
            double lo = HalfPlate, hi = len - HalfPlate;
            if (lo > hi + Eps) return false;
            double at = snap ? (lo + hi) / 2 : Math.Clamp(target, lo, hi);
            pose = new Pose(a.Item1 + tx * at, a.Item2 + ty * at, Math.Atan2(-nx, ny) / (Math.PI / 2), 0);
            return true;
        }

        public static bool SnapOnCover(StationModuleRecord cover, StationPlacementHit hit, out Pose pose) {
            pose = default;
            if (!IsPsdEndCover(cover)) return false;
            int dx = hit.PlaceX - hit.X, dy = hit.PlaceY - hit.Y;
            if (dx == 0 && dy == 0) return false;
            PsdEndCoverRect(cover, out var x0, out var y0, out var x1, out var y1);
            double score = double.PositiveInfinity;
            foreach (var edge in Edges(Rect(x0, y0, x1, y1))) {
                if (!FitRectEdge(edge, hit.Point.X - cover.X, hit.Point.Y - cover.Y, out var fit, out var distance, out var nx, out var ny, snap: true)) continue;
                double rank = distance - Eps * (nx * dx + ny * dy);
                if (rank >= score) continue;
                pose = fit;
                score = rank;
            }
            return !double.IsPositiveInfinity(score);
        }

        public static bool SupportedOnCover(StationIndex index, int x, int y, int z, Pose pose) {
            if (index == null) return false;
            var list = index.ModulesOfType("psd-end");
            for (int i = 0; i < list.Count; i++) {
                var m = list[i];
                if (!IsPsdEndCover(m) || m.X != x || m.Y != y || m.Z != z) continue;
                PsdEndCoverRect(m, out var x0, out var y0, out var x1, out var y1);
                foreach (var edge in Edges(Rect(x0, y0, x1, y1))) {
                    if (FitRectEdge(edge, pose.X, pose.Y, out var fit, out _, out _, out _) &&
                        Math.Abs(fit.X - pose.X) < Eps && Math.Abs(fit.Y - pose.Y) < Eps &&
                        Math.Abs(Math.Sin((fit.Turn - pose.Turn) * Math.PI / 4)) < Eps && fit.Lift == pose.Lift)
                        return true;
                }
            }
            return false;
        }

        public static bool Supported(StationCellRecord cell, Pose pose) {
            if (cell?.IsSolid != true) return false;
            var shape = StationCellRules.ShapeOf(cell.Tags);
            if (shape.IsFull && !cell.HasPlan) return false;
            return CellFaces(cell).Any(edge =>
                Fit(shape, edge, pose.X, pose.Y, out var fit, out _, out _, out _, plan: cell.Plan) &&
                Math.Sqrt((fit.X - pose.X) * (fit.X - pose.X) + (fit.Y - pose.Y) * (fit.Y - pose.Y)) < 1e-4 &&
                Math.Abs(Math.Sin((fit.Turn - pose.Turn) * Math.PI / 4)) < 1e-4 &&
                Math.Abs(fit.Lift - pose.Lift) < 1e-4);
        }

        public static Point[] WallFacePlan(int x, int y, Pose pose, double halfW, double depth) {
            double angle = pose.Turn * Math.PI / 2;
            double tx = Math.Cos(angle) * halfW, ty = Math.Sin(angle) * halfW;
            double nx = -Math.Sin(angle) * depth, ny = Math.Cos(angle) * depth;
            double cx = x + pose.X, cy = y + pose.Y;
            return new Point[] { (cx - tx, cy - ty), (cx + tx, cy + ty), (cx + tx + nx, cy + ty + ny), (cx - tx + nx, cy - ty + ny) };
        }

        public static StationBox WallFaceEnvelope(int x, int y, Pose pose, double halfW, double depth, double z0, double z1) {
            var outline = WallFacePlan(x, y, pose, halfW, depth);
            return new StationBox(
                outline.Min(p => p.Item1), outline.Min(p => p.Item2), z0 + pose.Lift,
                outline.Max(p => p.Item1), outline.Max(p => p.Item2), z1 + pose.Lift);
        }

        public static Point[] Plan(int x, int y, Pose pose, double length) =>
            WallFacePlan(x, y, pose, HalfPlate, length);

        static IEnumerable<Point[]> SolidSupportSections(StationCellShape shape, double low, double high) {
            if (!shape.IsTriangle) {
                var rects = shape.Kind == StationShapeKind.Cuts
                    ? StationCellRules.CutRectangles(shape.Mask) : new List<StationCutRect> { StationCellRules.Bounds(shape) };
                return rects.Select(r => Rect(r.X0, r.Y0, r.X1, r.Y1));
            }
            if (shape.Triangle != StationTriangleKind.Plan) {
                double depth = shape.Triangle == StationTriangleKind.Upper ? 1 - high : low;
                return depth > Eps ? new[] { WedgeRect(shape.Side, depth) } : Array.Empty<Point[]>();
            }
            var (x, y) = StationCellRules.PlanTriangleCorner(shape.Side);
            Point a = (x, y), b = (1 - x, y), c = (x, 1 - y);
            return new[] { x == y ? new[] { a, b, c } : new[] { a, c, b } };
        }

        static List<(double Lo, double Hi)> CoplanarIntervals(
                StationIndex index, double cx, double cy,
                double tx, double ty, double nx, double ny,
                int cz, double low, double high, double reach) {
            var raw = new List<(double Lo, double Hi)>();
            if (index == null) return raw;
            double pad = reach + 3.05;
            int minX = (int)Math.Floor(cx - pad), maxX = (int)Math.Floor(cx + pad);
            int minY = (int)Math.Floor(cy - pad), maxY = (int)Math.Floor(cy + pad);
            void CollectPoly(int ox, int oy, Point[] poly) {
                foreach (var (a, b) in Edges(poly)) {
                    double edx = b.Item1 - a.Item1, edy = b.Item2 - a.Item2;
                    double elen = Math.Sqrt(edx * edx + edy * edy);
                    if (elen < Eps) continue;
                    double enx = edy / elen, eny = -edx / elen;
                    if (enx * nx + eny * ny < 1 - 1e-4) continue;
                    double ax = ox + a.Item1, ay = oy + a.Item2;
                    if (Math.Abs((ax - cx) * nx + (ay - cy) * ny) > 1e-3) continue;
                    double s0 = (ax - cx) * tx + (ay - cy) * ty;
                    double s1 = (ox + b.Item1 - cx) * tx + (oy + b.Item2 - cy) * ty;
                    raw.Add((Math.Min(s0, s1), Math.Max(s0, s1)));
                }
            }
            for (int bx = minX; bx <= maxX; bx++) {
                for (int by = minY; by <= maxY; by++) {
                    var c = index.GetCell(bx, by, cz);
                    if (c == null || !c.IsSolid) continue;
                    foreach (var poly in CellSupportSections(c, low, high)) {
                        CollectPoly(c.X, c.Y, poly);
                    }
                }
            }
            var psdEnds = index.ModulesOfType("psd-end");
            for (int i = 0; i < psdEnds.Count; i++) {
                var m = psdEnds[i];
                if (!IsPsdEndCover(m) || m.Z != cz || m.X < minX || m.X > maxX || m.Y < minY || m.Y > maxY) continue;
                PsdEndCoverRect(m, out var x0, out var y0, out var x1, out var y1);
                CollectPoly(m.X, m.Y, Rect(x0, y0, x1, y1));
            }
            if (raw.Count == 0) return raw;
            raw.Sort((u, v) => u.Lo.CompareTo(v.Lo));
            var merged = new List<(double Lo, double Hi)> { raw[0] };
            for (int i = 1; i < raw.Count; i++) {
                var cur = raw[i];
                var prev = merged[merged.Count - 1];
                if (cur.Lo <= prev.Hi + 1e-4) merged[merged.Count - 1] = (prev.Lo, Math.Max(prev.Hi, cur.Hi));
                else merged.Add(cur);
            }
            return merged;
        }

        public static bool SnapWallFaceOnCover(
                StationIndex index, StationModuleRecord cover, StationPlacementHit hit,
                WallFaceSpec spec, out Pose pose) {
            pose = default;
            if (!IsPsdEndCover(cover)) return false;
            int dx = hit.PlaceX - hit.X, dy = hit.PlaceY - hit.Y;
            if (dx == 0 && dy == 0) return false;
            PsdEndCoverRect(cover, out var x0, out var y0, out var x1, out var y1);
            double lx = hit.Point.X - cover.X, ly = hit.Point.Y - cover.Y;
            bool hasBest = false;
            (Point A, Point B) bestEdge = default;
            double bestScore = double.PositiveInfinity;
            foreach (var edge in Edges(Rect(x0, y0, x1, y1))) {
                var (a, b) = edge;
                double edx = b.Item1 - a.Item1, edy = b.Item2 - a.Item2;
                double elen = Math.Sqrt(edx * edx + edy * edy);
                if (elen < Eps) continue;
                double etx = edx / elen, ety = edy / elen;
                double enx = ety, eny = -etx;
                double nearest = Math.Clamp((lx - a.Item1) * etx + (ly - a.Item2) * ety, 0, elen);
                double ex = lx - a.Item1 - etx * nearest, ey = ly - a.Item2 - ety * nearest;
                double rank = Math.Sqrt(ex * ex + ey * ey) - Eps * (enx * dx + eny * dy);
                if (rank < bestScore) { bestEdge = edge; bestScore = rank; hasBest = true; }
            }
            if (!hasBest) return false;
            var (ba, bb) = bestEdge;
            double len = Math.Sqrt((bb.Item1 - ba.Item1) * (bb.Item1 - ba.Item1) + (bb.Item2 - ba.Item2) * (bb.Item2 - ba.Item2));
            double tx = (bb.Item1 - ba.Item1) / len, ty = (bb.Item2 - ba.Item2) / len;
            double nx = ty, ny = -tx;
            double turn = Math.Atan2(-nx, ny) / (Math.PI / 2);
            double lo = spec.HalfW, hi = len - spec.HalfW;
            double at;
            if (lo <= hi + Eps) {
                at = (lo + hi) / 2;
            } else {
                double mid = len / 2;
                double midX = cover.X + ba.Item1 + tx * mid, midY = cover.Y + ba.Item2 + ty * mid;
                double low = Math.Max(0, spec.Z0 - cover.Z), high = Math.Min(1, spec.Z1 - cover.Z);
                (double Lo, double Hi)? span = null;
                if (high - low > Eps) {
                    foreach (var iv in CoplanarIntervals(index, midX, midY, tx, ty, nx, ny, cover.Z, low, high, spec.HalfW + 1)) {
                        if (iv.Lo <= 1e-4 && iv.Hi >= -1e-4) { span = iv; break; }
                    }
                }
                if (span.HasValue && span.Value.Hi - span.Value.Lo >= 2 * spec.HalfW - 1e-4) {
                    bool axisAligned = Math.Abs(tx) < Eps || Math.Abs(ty) < Eps;
                    double pref = axisAligned && spec.WidthCells > 0 && spec.WidthCells % 2 == 0 ? 0.5 : 0;
                    double clamped = Math.Clamp(pref, span.Value.Lo + spec.HalfW, span.Value.Hi - spec.HalfW);
                    at = mid + clamped;
                } else {
                    at = mid;
                }
            }
            pose = new Pose(ba.Item1 + tx * at, ba.Item2 + ty * at, turn, 0);
            return true;
        }

        public static bool SnapWallFace(
                StationIndex index, StationCellRecord cell, StationPlacementHit hit,
                WallFaceSpec spec, out Pose pose) {
            pose = default;
            if (cell == null) return false;
            var shape = StationCellRules.ShapeOf(cell.Tags);
            if (shape.IsFull && !cell.HasPlan) return false;
            int dx = hit.PlaceX - hit.X, dy = hit.PlaceY - hit.Y;
            if (dx == 0 && dy == 0 && (!shape.IsTriangle || shape.Triangle == StationTriangleKind.Plan ||
                hit.Point.Z <= cell.Z + Eps || hit.Point.Z >= cell.Z + 1 - Eps)) return false;
            double lx = hit.Point.X - cell.X, ly = hit.Point.Y - cell.Y;
            bool hasBest = false;
            (Point A, Point B) bestEdge = default;
            double bestScore = double.PositiveInfinity;
            double Tall(Point p) {
                if (!shape.IsTriangle || shape.Triangle == StationTriangleKind.Plan) return 1;
                if (!cell.HasPlan) {
                    return shape.Side switch {
                        StationWallSide.N => p.Item2, StationWallSide.S => 1 - p.Item2,
                        StationWallSide.E => p.Item1, _ => 1 - p.Item1,
                    };
                }
                double ux = cell.Plan[2] - cell.Plan[0], uy = cell.Plan[3] - cell.Plan[1];
                double uLen = Math.Sqrt(ux * ux + uy * uy);
                if (uLen < Eps) uLen = 1;
                double c = ux / uLen, s = uy / uLen;
                double rx = p.Item1 - cell.Plan[0], ry = p.Item2 - cell.Plan[1];
                double u = rx * c + ry * s, v = -rx * s + ry * c;
                return shape.Side switch {
                    StationWallSide.N => v, StationWallSide.S => 1 - v,
                    StationWallSide.E => u, _ => 1 - u,
                };
            }
            foreach (var edge in CellFaces(cell)) {
                var (a, b) = edge;
                double edx = b.Item1 - a.Item1, edy = b.Item2 - a.Item2;
                double elen = Math.Sqrt(edx * edx + edy * edy);
                if (elen < Eps) continue;
                if (shape.IsTriangle && shape.Triangle != StationTriangleKind.Plan && Tall(a) <= Eps && Tall(b) <= Eps) continue;
                double etx = edx / elen, ety = edy / elen;
                double enx = ety, eny = -etx;
                double nearest = Math.Clamp((lx - a.Item1) * etx + (ly - a.Item2) * ety, 0, elen);
                double ex = lx - a.Item1 - etx * nearest, ey = ly - a.Item2 - ety * nearest;
                double rank = Math.Sqrt(ex * ex + ey * ey) - Eps * (enx * dx + eny * dy);
                if (rank < bestScore) { bestEdge = edge; bestScore = rank; hasBest = true; }
            }
            if (!hasBest) return false;
            var (ba, bb) = bestEdge;
            double len = Math.Sqrt((bb.Item1 - ba.Item1) * (bb.Item1 - ba.Item1) + (bb.Item2 - ba.Item2) * (bb.Item2 - ba.Item2));
            double tx = (bb.Item1 - ba.Item1) / len, ty = (bb.Item2 - ba.Item2) / len;
            double nx = ty, ny = -tx;
            double turn = Math.Atan2(-nx, ny) / (Math.PI / 2);
            double lo = spec.HalfW, hi = len - spec.HalfW, lift = 0;
            if (shape.IsTriangle && shape.Triangle != StationTriangleKind.Plan) {
                double start = Tall(ba), end = Tall(bb);
                if (Math.Abs(start - end) > Eps) {
                    double bandLo = Math.Max(0, spec.Z0 - cell.Z);
                    double bandHi = Math.Min(1, spec.Z1 - cell.Z);
                    if (shape.Triangle == StationTriangleKind.Upper && bandLo >= 0.12 && 1 - bandHi < 2 * spec.HalfW) lift = -0.12;
                    double depth = shape.Triangle == StationTriangleKind.Upper ? 1 - (bandHi + lift) : bandLo;
                    if (start > end) hi = Math.Min(hi, depth - spec.HalfW);
                    else lo = Math.Max(lo, len - depth + spec.HalfW);
                }
            }
            double at;
            if (lo <= hi + Eps) {
                at = (lo + hi) / 2;
            } else {
                double mid = len / 2;
                double midX = cell.X + ba.Item1 + tx * mid, midY = cell.Y + ba.Item2 + ty * mid;
                double low = Math.Max(0, spec.Z0 + lift - cell.Z), high = Math.Min(1, spec.Z1 + lift - cell.Z);
                (double Lo, double Hi)? span = null;
                if (high - low > Eps) {
                    foreach (var iv in CoplanarIntervals(index, midX, midY, tx, ty, nx, ny, cell.Z, low, high, spec.HalfW + 1)) {
                        if (iv.Lo <= 1e-4 && iv.Hi >= -1e-4) { span = iv; break; }
                    }
                }
                if (span.HasValue && span.Value.Hi - span.Value.Lo >= 2 * spec.HalfW - 1e-4) {
                    bool axisAligned = Math.Abs(tx) < Eps || Math.Abs(ty) < Eps || cell.HasPlan;
                    double pref = axisAligned && spec.WidthCells > 0 && spec.WidthCells % 2 == 0 ? 0.5 : 0;
                    double clamped = Math.Clamp(pref, span.Value.Lo + spec.HalfW, span.Value.Hi - spec.HalfW);
                    at = mid + clamped;
                } else {
                    at = mid;
                }
            }
            pose = new Pose(ba.Item1 + tx * at, ba.Item2 + ty * at, turn, lift);
            return true;
        }

        public static bool WallFaceSupported(StationIndex index, int x, int y, Pose pose, WallFaceSpec spec) {
            double angle = pose.Turn * Math.PI / 2;
            double tx = Math.Cos(angle), ty = Math.Sin(angle);
            double nx = -Math.Sin(angle), ny = Math.Cos(angle);
            double cx = x + pose.X, cy = y + pose.Y;
            double z0 = spec.Z0 + pose.Lift, z1 = spec.Z1 + pose.Lift;
            if (z1 - z0 < Eps) return false;
            int firstCourse = (int)Math.Floor(z0 + Eps);
            int lastCourse = (int)Math.Ceiling(z1 - Eps) - 1;
            for (int cz = firstCourse; cz <= lastCourse; cz++) {
                double low = Math.Max(0, z0 - cz), high = Math.Min(1, z1 - cz);
                if (high - low < Eps) continue;
                var intervals = CoplanarIntervals(index, cx, cy, tx, ty, nx, ny, cz, low, high, spec.HalfW);
                bool covered = false;
                for (int i = 0; i < intervals.Count; i++) {
                    var iv = intervals[i];
                    if (iv.Lo <= -spec.HalfW + 1e-4 && iv.Hi >= spec.HalfW - 1e-4) {
                        if (iv.Hi - iv.Lo < 1 - 1e-4 && !spec.NarrowAllowed) return false;
                        covered = true;
                        break;
                    }
                }
                if (!covered) return false;
            }
            return true;
        }

        public static bool IntersectsCell(Point[] plan, StationBox box, StationCellRecord cell) {
            double low = Math.Max(0, box.Z0 - cell.Z), high = Math.Min(1, box.Z1 - cell.Z);
            if (high - low < Eps) return false;
            var local = plan.Select(p => (p.Item1 - cell.X, p.Item2 - cell.Y)).ToArray();
            return CellSections(cell, low, high).Any(shape =>
                !Edges(local).Concat(Edges(shape)).Any(edge => {
                    double Project(Point p) => (edge.B.Item2 - edge.A.Item2) * p.Item1 - (edge.B.Item1 - edge.A.Item1) * p.Item2;
                    var body = local.Select(Project).ToArray();
                    var solid = shape.Select(Project).ToArray();
                    return body.Max() <= solid.Min() + Eps || solid.Max() <= body.Min() + Eps;
                }));
        }
    }
}

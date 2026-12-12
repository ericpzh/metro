using System;
using System.Collections.Generic;
using System.Linq;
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

        public static bool TryPose(ModuleConfig config, out Pose pose) {
            pose = default;
            string json = config.Json("bracketFace");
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

        static bool Fit(StationCellShape shape, (Point A, Point B) edge, double x, double y,
                out Pose pose, out double distance, out double nx, out double ny, bool snap = false) {
            pose = default;
            var (a, b) = edge;
            double dx = b.Item1 - a.Item1, dy = b.Item2 - a.Item2;
            double len = Math.Sqrt(dx * dx + dy * dy);
            double tx = dx / len, ty = dy / len;
            nx = ty; ny = -tx;
            double target = (x - a.Item1) * tx + (y - a.Item2) * ty;
            double nearest = Math.Clamp(target, 0, len);
            double ex = x - a.Item1 - tx * nearest, ey = y - a.Item2 - ty * nearest;
            distance = Math.Sqrt(ex * ex + ey * ey);
            double lo = HalfPlate, hi = len - HalfPlate, lift = 0;
            if (shape.IsTriangle && shape.Triangle != StationTriangleKind.Plan) {
                double Tall(Point p) => shape.Side switch {
                    StationWallSide.N => p.Item2, StationWallSide.S => 1 - p.Item2,
                    StationWallSide.E => p.Item1, _ => 1 - p.Item1,
                };
                double start = Tall(a), end = Tall(b);
                if (start == 0 && end == 0) return false;
                if (start != end) {
                    if (shape.Triangle == StationTriangleKind.Upper) lift = -0.12;
                    double depth = shape.Triangle == StationTriangleKind.Upper ? 1 - (Centre + lift + HalfHeight) : Centre - HalfHeight;
                    if (start > end) hi = Math.Min(hi, depth - HalfPlate);
                    else lo = Math.Max(lo, len - depth + HalfPlate);
                }
            }
            double at = snap ? (lo + hi) / 2 : Math.Clamp(target, lo, hi);
            pose = new Pose(a.Item1 + tx * at, a.Item2 + ty * at, Math.Atan2(-nx, ny) / (Math.PI / 2), lift);
            return true;
        }

        public static bool Snap(StationCellRecord cell, StationPlacementHit hit, out Pose pose) {
            pose = default;
            var shape = StationCellRules.ShapeOf(cell.Tags);
            if (shape.IsFull) return false;
            int dx = hit.PlaceX - hit.X, dy = hit.PlaceY - hit.Y;
            if (dx == 0 && dy == 0 && (!shape.IsTriangle || shape.Triangle == StationTriangleKind.Plan ||
                hit.Point.Z <= cell.Z + Eps || hit.Point.Z >= cell.Z + 1 - Eps)) return false;
            double score = double.PositiveInfinity;
            foreach (var edge in Faces(shape)) {
                if (!Fit(shape, edge, hit.Point.X - cell.X, hit.Point.Y - cell.Y, out var fit, out var distance, out var nx, out var ny, snap: true)) continue;
                double rank = distance - Eps * (nx * dx + ny * dy);
                if (rank >= score) continue;
                pose = fit;
                score = rank;
            }
            return !double.IsPositiveInfinity(score);
        }

        public static bool Supported(StationCellRecord cell, Pose pose) {
            if (cell?.IsSolid != true) return false;
            var shape = StationCellRules.ShapeOf(cell.Tags);
            return !shape.IsFull && Faces(shape).Any(edge =>
                Fit(shape, edge, pose.X, pose.Y, out var fit, out _, out _, out _) &&
                Math.Abs(fit.X - pose.X) < Eps && Math.Abs(fit.Y - pose.Y) < Eps &&
                Math.Abs(Math.Sin((fit.Turn - pose.Turn) * Math.PI / 4)) < Eps && fit.Lift == pose.Lift);
        }

        public static Point[] Plan(int x, int y, Pose pose, double length) {
            double angle = pose.Turn * Math.PI / 2;
            double tx = Math.Cos(angle) * HalfPlate, ty = Math.Sin(angle) * HalfPlate;
            double nx = -Math.Sin(angle) * length, ny = Math.Cos(angle) * length;
            double cx = x + pose.X, cy = y + pose.Y;
            return new Point[] { (cx - tx, cy - ty), (cx + tx, cy + ty), (cx + tx + nx, cy + ty + ny), (cx - tx + nx, cy - ty + ny) };
        }

        public static bool IntersectsCell(Point[] plan, StationBox box, StationCellRecord cell) {
            double low = Math.Max(0, box.Z0 - cell.Z), high = Math.Min(1, box.Z1 - cell.Z);
            if (high - low < Eps) return false;
            var local = plan.Select(p => (p.Item1 - cell.X, p.Item2 - cell.Y)).ToArray();
            return Sections(StationCellRules.ShapeOf(cell.Tags), low, high).Any(shape =>
                !Edges(local).Concat(Edges(shape)).Any(edge => {
                    double Project(Point p) => (edge.B.Item2 - edge.A.Item2) * p.Item1 - (edge.B.Item1 - edge.A.Item1) * p.Item2;
                    var body = local.Select(Project).ToArray();
                    var solid = shape.Select(Project).ToArray();
                    return body.Max() <= solid.Min() + Eps || solid.Max() <= body.Min() + Eps;
                }));
        }
    }
}

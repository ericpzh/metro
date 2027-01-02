using System;
using System.Collections.Generic;
using Metro.Build;
using Metro.Sim;

namespace Metro.View {
    /// <summary>
    /// Vertex emitted in document axes (Z-up), matching <c>game/src/render/planFaces.ts</c>.
    /// </summary>
    public readonly struct PlanVertex {
        public readonly double X, Y, Z;
        public PlanVertex(double x, double y, double z) { X = x; Y = y; Z = z; }
    }

    public readonly struct PlanStep {
        public readonly int X, Y, Z;
        public PlanStep(int x, int y, int z) { X = x; Y = y; Z = z; }
    }

    /// <summary>Options controlling shape override, cap clipping, and side occlusion in <see cref="StationPlanFaces"/>.</summary>
    public struct PlanFaceOptions {
        public bool HasShapeOverride;
        public StationCellShape ShapeOverride;
        public bool ClipTopAll;
        public IReadOnlyList<PlanPoint[]> ClipTop;
        public bool ClipBottomAll;
        public IReadOnlyList<PlanPoint[]> ClipBottom;
        public IReadOnlyList<PlanPoint[]> SideOccluders;
        public bool SkipSides;
        public bool HasZRange;
        public double ZLo;
        public double ZHi;
    }

    /// <summary>Options for oriented 3D triangular wedges (<c>tri-upper</c> / <c>tri-lower</c>).</summary>
    public struct PlanWedgeOptions {
        public bool ClipBaseAll;
        public IReadOnlyList<PlanPoint[]> ClipBase;
        public IReadOnlyList<PlanPoint[]> SideOccluders;
        public bool HideEnd0;
        public bool HideEnd1;
    }

    public delegate void PlanTriangleEmitter(
        StationFace face,
        PlanVertex a,
        PlanVertex b,
        PlanVertex c,
        PlanVertex normal,
        PlanStep step);

    /// <summary>
    /// Exact C# port of <c>game/src/render/planFaces.ts</c>: one shared triangle topology for
    /// oriented cell meshing, triangle ownership, previews, and zone overlays.
    /// </summary>
    public static class StationPlanFaces {
        static PlanStep FaceStep(StationFace side) => side switch {
            StationFace.E => new PlanStep(1, 0, 0),
            StationFace.W => new PlanStep(-1, 0, 0),
            StationFace.N => new PlanStep(0, 1, 0),
            StationFace.S => new PlanStep(0, -1, 0),
            StationFace.Top => new PlanStep(0, 0, 1),
            _ => new PlanStep(0, 0, -1),
        };

        static StationFace LocalSideFace(double nx, double ny, double ux, double uy) {
            double lnx = nx * ux + ny * uy;
            double lny = -nx * uy + ny * ux;
            if (Math.Abs(lnx) >= Math.Abs(lny)) return lnx >= 0 ? StationFace.E : StationFace.W;
            return lny >= 0 ? StationFace.N : StationFace.S;
        }

        static void EmitCapPolys(
            IReadOnlyList<PlanPoint[]> polys,
            double z,
            bool top,
            PlanTriangleEmitter emit) {
            if (polys == null) return;
            var face = top ? StationFace.Top : StationFace.Bottom;
            var normal = new PlanVertex(0, 0, top ? 1 : -1);
            var step = new PlanStep(0, 0, top ? 1 : -1);
            for (int p = 0; p < polys.Count; p++) {
                var poly = polys[p];
                if (poly == null || poly.Length < 3) continue;
                var p0 = new PlanVertex(poly[0].X, poly[0].Y, z);
                for (int i = 1; i + 1 < poly.Length; i++) {
                    var p1 = new PlanVertex(poly[i].X, poly[i].Y, z);
                    var p2 = new PlanVertex(poly[i + 1].X, poly[i + 1].Y, z);
                    if (top) emit(face, p0, p1, p2, normal, step);
                    else emit(face, p0, p2, p1, normal, step);
                }
            }
        }

        public static void EmitFaces(
            in StationMeshCell cell,
            PlanTriangleEmitter emit,
            StationFace? only = null,
            HashSet<string> boundary = null,
            PlanFaceOptions options = default) {
            if (!cell.HasPlan || emit == null) return;
            var shape = options.HasShapeOverride ? options.ShapeOverride : cell.Shape;
            EmitFacesCore(cell.X, cell.Y, cell.Z, cell.Plan, cell.Patches, shape, emit, only, boundary, options);
        }

        public static void EmitFaces(
            StationCellRecord cell,
            PlanTriangleEmitter emit,
            StationFace? only = null,
            HashSet<string> boundary = null,
            PlanFaceOptions options = default) {
            if (cell == null || !cell.HasPlan || emit == null) return;
            var shape = options.HasShapeOverride ? options.ShapeOverride : StationCellRules.ShapeOf(cell.Tags);
            EmitFacesCore(cell.X, cell.Y, cell.Z, cell.Plan, cell.Patches, shape, emit, only, boundary, options);
        }

        public static void EmitFaces(
            StationCellPlanDraft cell,
            PlanTriangleEmitter emit,
            StationFace? only = null,
            HashSet<string> boundary = null,
            PlanFaceOptions options = default) {
            if (cell == null || !cell.HasPlan || emit == null) return;
            var shape = options.HasShapeOverride ? options.ShapeOverride : StationCellRules.ShapeOf(cell.Tags);
            EmitFacesCore(cell.X, cell.Y, cell.Z, cell.Plan, cell.Patches, shape, emit, only, boundary, options);
        }

        public static void EmitFacesCore(
            int x,
            int y,
            int z,
            double[] plan,
            double[][] patches,
            StationCellShape shape,
            PlanTriangleEmitter emit,
            StationFace? only = null,
            HashSet<string> boundary = null,
            PlanFaceOptions options = default) {
            if (plan == null || plan.Length < 8 || emit == null) return;
            double rawUx = plan[2] - plan[0];
            double rawUy = plan[3] - plan[1];
            double uLen = Math.Sqrt(rawUx * rawUx + rawUy * rawUy);
            if (uLen < 1e-12) uLen = 1.0;
            double ux = rawUx / uLen, uy = rawUy / uLen;
            double zLo = z + (options.HasZRange ? options.ZLo : 0.0);
            double zHi = z + (options.HasZRange ? options.ZHi : 1.0);

            double[][] paths;
            if (patches != null) {
                paths = patches;
            } else if (!shape.IsFull && !(shape.IsTriangle && shape.Triangle != StationTriangleKind.Plan)) {
                paths = StationCellPlans.ShapeFootprints(plan, shape);
            } else {
                paths = new[] { plan };
            }

            var worldPolys = new List<PlanPoint[]>(paths.Length);
            for (int i = 0; i < paths.Length; i++) {
                var path = paths[i];
                if (path != null && path.Length >= 6) {
                    var poly = StationBlockPlans.AbsolutePolygon(x, y, path);
                    if (poly.Length >= 3) worldPolys.Add(poly);
                }
            }
            if (worldPolys.Count == 0) return;

            if (!only.HasValue || only.Value == StationFace.Top) {
                if (!options.ClipTopAll) {
                    IReadOnlyList<PlanPoint[]> tops = options.ClipTop != null && options.ClipTop.Count > 0
                        ? StationBlockPlans.SubtractPolygons(worldPolys, options.ClipTop)
                        : worldPolys;
                    EmitCapPolys(tops, zHi, top: true, emit);
                }
            }
            if (!only.HasValue || only.Value == StationFace.Bottom) {
                if (!options.ClipBottomAll) {
                    IReadOnlyList<PlanPoint[]> bottoms = options.ClipBottom != null && options.ClipBottom.Count > 0
                        ? StationBlockPlans.SubtractPolygons(worldPolys, options.ClipBottom)
                        : worldPolys;
                    EmitCapPolys(bottoms, zLo, top: false, emit);
                }
            }
            if (only.HasValue && (only.Value == StationFace.Top || only.Value == StationFace.Bottom)) return;
            if (options.SkipSides) return;

            var sideOccluders = options.SideOccluders;
            for (int pIdx = 0; pIdx < worldPolys.Count; pIdx++) {
                var poly = worldPolys[pIdx];
                for (int i = 0; i < poly.Length; i++) {
                    var pA = poly[i];
                    var pB = poly[(i + 1) % poly.Length];
                    if (boundary != null && !boundary.Contains(EdgeKey(pA.X, pA.Y, zLo, pB.X, pB.Y))) continue;
                    double dx = pB.X - pA.X;
                    double dy = pB.Y - pA.Y;
                    double len = Math.Sqrt(dx * dx + dy * dy);
                    if (len < 1e-8) continue;
                    double nx = dy / len;
                    double ny = -dx / len;
                    var side = LocalSideFace(nx, ny, ux, uy);
                    if (only.HasValue && only.Value != side) continue;
                    var normal = new PlanVertex(nx, ny, 0);
                    var step = FaceStep(side);
                    if (sideOccluders != null && sideOccluders.Count > 0) {
                        var intervals = StationBlockPlans.UncoveredEdgeIntervals(pA.X, pA.Y, pB.X, pB.Y, sideOccluders);
                        for (int iv = 0; iv < intervals.Count; iv++) {
                            var (t0, t1) = intervals[iv];
                            double ax = pA.X + dx * t0, ay = pA.Y + dy * t0;
                            double bx = pA.X + dx * t1, by = pA.Y + dy * t1;
                            var va0 = new PlanVertex(ax, ay, zLo);
                            var vb0 = new PlanVertex(bx, by, zLo);
                            var vb1 = new PlanVertex(bx, by, zHi);
                            var va1 = new PlanVertex(ax, ay, zHi);
                            emit(side, va0, vb0, vb1, normal, step);
                            emit(side, va0, vb1, va1, normal, step);
                        }
                    } else {
                        var va0 = new PlanVertex(pA.X, pA.Y, zLo);
                        var vb0 = new PlanVertex(pB.X, pB.Y, zLo);
                        var vb1 = new PlanVertex(pB.X, pB.Y, zHi);
                        var va1 = new PlanVertex(pA.X, pA.Y, zHi);
                        emit(side, va0, vb0, vb1, normal, step);
                        emit(side, va0, vb1, va1, normal, step);
                    }
                }
            }
        }

        readonly struct TriFrameInfo {
            public readonly double Ox, Oy, Ux, Uy, Vx, Vy;
            public TriFrameInfo(double ox, double oy, double ux, double uy, double vx, double vy) {
                Ox = ox; Oy = oy; Ux = ux; Uy = uy; Vx = vx; Vy = vy;
            }
        }

        static TriFrameInfo FrameOf(StationWallSide side) => side switch {
            StationWallSide.E => new TriFrameInfo(1, 0, -1, 0, 0, 1),
            StationWallSide.W => new TriFrameInfo(0, 0, 1, 0, 0, 1),
            StationWallSide.N => new TriFrameInfo(0, 1, 0, -1, 1, 0),
            _ => new TriFrameInfo(0, 0, 0, 1, 1, 0),
        };

        static void EmitWoundFace(
            StationFace face,
            PlanVertex[] pts,
            PlanVertex normal,
            PlanStep step,
            PlanTriangleEmitter emit) {
            double turn = 0;
            for (int i = 0; i < pts.Length; i++) {
                var p = pts[i];
                var q = pts[(i + 1) % pts.Length];
                turn += (p.Y * q.Z - p.Z * q.Y) * normal.X
                      + (p.Z * q.X - p.X * q.Z) * normal.Y
                      + (p.X * q.Y - p.Y * q.X) * normal.Z;
            }
            if (turn >= 0) {
                for (int i = 1; i + 1 < pts.Length; i++) emit(face, pts[0], pts[i], pts[i + 1], normal, step);
            } else {
                int last = pts.Length - 1;
                for (int i = 1; i + 1 < pts.Length; i++) emit(face, pts[last], pts[last - i], pts[last - i - 1], normal, step);
            }
        }

        /// <summary>Oriented 3D triangular wedge (<c>tri-upper</c> / <c>tri-lower</c>) mapped through <c>plan</c>.</summary>
        public static void EmitWedgeFaces(
            int x,
            int y,
            int z,
            double[] plan,
            StationTriangleKind kind,
            StationWallSide side,
            PlanTriangleEmitter emit,
            StationFace? only = null,
            PlanWedgeOptions options = default) {
            if (plan == null || plan.Length < 8 || emit == null || kind == StationTriangleKind.Plan) return;
            var f = FrameOf(side);
            bool upper = kind == StationTriangleKind.Upper;
            double rawUx = plan[2] - plan[0];
            double rawUy = plan[3] - plan[1];
            double uLen = Math.Sqrt(rawUx * rawUx + rawUy * rawUy);
            if (uLen < 1e-12) uLen = 1.0;
            double cos = rawUx / uLen, sin = rawUy / uLen;

            void RotVec(double lx, double ly, out double rx, out double ry) {
                rx = lx * cos - ly * sin;
                ry = lx * sin + ly * cos;
            }

            PlanVertex At(double u, double v, double h) {
                StationBlockAxis.MapPlanPoint(plan, f.Ox + f.Ux * u + f.Vx * v, f.Oy + f.Uy * u + f.Vy * v, out double dx, out double dy);
                return new PlanVertex(x + dx, y + dy, z + h);
            }

            var sideFace = StationFaces.FaceOfSide(side);

            // 1. Full-height hugged side face.
            if (!only.HasValue || only.Value == sideFace) {
                RotVec(-f.Ux, -f.Uy, out double hnx, out double hny);
                var n = new PlanVertex(hnx, hny, 0);
                var p0 = At(0, 0, 0);
                var p1 = At(0, 1, 0);
                double dx = p1.X - p0.X, dy = p1.Y - p0.Y;
                bool ccw = (dy * hnx - dx * hny) >= 0;
                var a = ccw ? p0 : p1;
                var b = ccw ? p1 : p0;
                double ex = b.X - a.X, ey = b.Y - a.Y;
                var step = FaceStep(sideFace);
                if (options.SideOccluders != null && options.SideOccluders.Count > 0) {
                    var intervals = StationBlockPlans.UncoveredEdgeIntervals(a.X, a.Y, b.X, b.Y, options.SideOccluders);
                    for (int iv = 0; iv < intervals.Count; iv++) {
                        var (t0, t1) = intervals[iv];
                        var va0 = new PlanVertex(a.X + ex * t0, a.Y + ey * t0, z);
                        var vb0 = new PlanVertex(a.X + ex * t1, a.Y + ey * t1, z);
                        var vb1 = new PlanVertex(a.X + ex * t1, a.Y + ey * t1, z + 1);
                        var va1 = new PlanVertex(a.X + ex * t0, a.Y + ey * t0, z + 1);
                        emit(sideFace, va0, vb0, vb1, n, step);
                        emit(sideFace, va0, vb1, va1, n, step);
                    }
                } else {
                    var va0 = new PlanVertex(a.X, a.Y, z);
                    var vb0 = new PlanVertex(b.X, b.Y, z);
                    var vb1 = new PlanVertex(b.X, b.Y, z + 1);
                    var va1 = new PlanVertex(a.X, a.Y, z + 1);
                    emit(sideFace, va0, vb0, vb1, n, step);
                    emit(sideFace, va0, vb1, va1, n, step);
                }
            }

            // 2. Flat base cap (`bottom` for upper, `top` for lower).
            var baseFace = upper ? StationFace.Bottom : StationFace.Top;
            if ((!only.HasValue || only.Value == baseFace) && !options.ClipBaseAll) {
                var poly = StationBlockPlans.AbsolutePolygon(x, y, plan);
                var baseList = new[] { poly };
                IReadOnlyList<PlanPoint[]> caps = options.ClipBase != null && options.ClipBase.Count > 0
                    ? StationBlockPlans.SubtractPolygons(baseList, options.ClipBase)
                    : baseList;
                EmitCapPolys(caps, z + (upper ? 0 : 1), top: !upper, emit);
            }

            // 3. Two triangular ridge ends.
            for (int eIdx = 0; eIdx < 2; eIdx++) {
                bool hide = eIdx == 0 ? options.HideEnd0 : options.HideEnd1;
                if (hide) continue;
                StationFace endFace;
                double lnx, lny, v;
                if (f.Vx == 1) {
                    endFace = eIdx == 0 ? StationFace.W : StationFace.E;
                    lnx = eIdx == 0 ? -1 : 1;
                    lny = 0;
                    v = eIdx;
                } else {
                    endFace = eIdx == 0 ? StationFace.S : StationFace.N;
                    lnx = 0;
                    lny = eIdx == 0 ? -1 : 1;
                    v = eIdx;
                }
                if (only.HasValue && only.Value != endFace) continue;
                RotVec(lnx, lny, out double enx, out double eny);
                var a = At(0, v, 0);
                var b = At(1, v, 0);
                double edx = b.X - a.X, edy = b.Y - a.Y;
                bool ccw = (edy * enx - edx * eny) >= 0;
                var ea = ccw ? a : b;
                var eb = ccw ? b : a;
                if (options.SideOccluders != null && options.SideOccluders.Count > 0) {
                    var open = StationBlockPlans.UncoveredEdgeIntervals(ea.X, ea.Y, eb.X, eb.Y, options.SideOccluders);
                    if (open.Count == 0) continue;
                }
                var pts = upper
                    ? new[] { At(0, v, 0), At(1, v, 0), At(0, v, 1) }
                    : new[] { At(0, v, 0), At(0, v, 1), At(1, v, 1) };
                EmitWoundFace(endFace, pts, new PlanVertex(enx, eny, 0), FaceStep(endFace), emit);
            }

            // 4. Diagonal 45° slope face (`top` for upper, `bottom` for lower).
            var slopeFace = upper ? StationFace.Top : StationFace.Bottom;
            if (!only.HasValue || only.Value == slopeFace) {
                double s = Math.Sqrt(0.5);
                RotVec(f.Ux * s, f.Uy * s, out double snx, out double sny);
                var n = new PlanVertex(snx, sny, upper ? s : -s);
                var pts = upper
                    ? new[] { At(0, 0, 1), At(1, 0, 0), At(1, 1, 0), At(0, 1, 1) }
                    : new[] { At(0, 0, 0), At(1, 0, 1), At(1, 1, 1), At(0, 1, 0) };
                EmitWoundFace(slopeFace, pts, n, new PlanStep(0, 0, upper ? 1 : -1), emit);
            }
        }

        public static string EdgeKey(double ax, double ay, double z, double bx, double by) {
            long iax = (long)Math.Round(ax * 1e6), iay = (long)Math.Round(ay * 1e6);
            long ibx = (long)Math.Round(bx * 1e6), iby = (long)Math.Round(by * 1e6);
            string a = iax + "," + iay;
            string b = ibx + "," + iby;
            return z + ":" + (string.CompareOrdinal(a, b) < 0 ? a + ";" + b : b + ";" + a);
        }

        /// <summary>Exposed perimeter edge keys for translucent preview meshes.</summary>
        public static HashSet<string> PlanBoundary(
            IReadOnlyList<StationCellPlanDraft> cells,
            IReadOnlyDictionary<StationCellKey, StationCellShape> shapeOverrides = null) {
            var edges = new HashSet<string>(StringComparer.Ordinal);
            if (cells == null) return edges;
            for (int cIdx = 0; cIdx < cells.Count; cIdx++) {
                var cell = cells[cIdx];
                if (cell == null || !cell.HasPlan) continue;
                var shape = shapeOverrides != null && shapeOverrides.TryGetValue(cell.Key, out var ov)
                    ? ov
                    : StationCellRules.ShapeOf(cell.Tags);
                double[][] paths;
                if (cell.Patches != null) paths = cell.Patches;
                else if (!shape.IsFull && !(shape.IsTriangle && shape.Triangle != StationTriangleKind.Plan))
                    paths = StationCellPlans.ShapeFootprints(cell.Plan, shape);
                else paths = new[] { cell.Plan };
                for (int pIdx = 0; pIdx < paths.Length; pIdx++) {
                    var p = paths[pIdx];
                    if (p == null || p.Length < 6) continue;
                    for (int i = 0; i < p.Length; i += 2) {
                        int j = (i + 2) % p.Length;
                        var key = EdgeKey(cell.X + p[i], cell.Y + p[i + 1], cell.Z, cell.X + p[j], cell.Y + p[j + 1]);
                        if (!edges.Remove(key)) edges.Add(key);
                    }
                }
            }
            return edges;
        }
    }
}

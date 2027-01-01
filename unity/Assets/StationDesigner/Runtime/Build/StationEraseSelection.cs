using System;
using System.Collections.Generic;
using Metro.Sim;

namespace Metro.Build {
    /// <summary>
    /// Exact C# port of <c>game/src/app/tools/geometry/erase.ts</c>: when erasing a split
    /// wall cell with disjoint convex islands on opposite sides of a crossing, removes only
    /// the edge-connected island under the pressed point through the storey.
    /// </summary>
    public sealed class StationEraseSelection {
        public bool IsPartial => Kept.Count > 0;
        /// <summary>The partial island shapes being deleted (drawn as remove ghost).</summary>
        public readonly List<StationCellPlanDraft> Picked = new List<StationCellPlanDraft>();
        /// <summary>The surviving partial island shapes kept on the same cell coordinates.</summary>
        public readonly Dictionary<StationCellKey, StationCellPlanDraft> Kept = new Dictionary<StationCellKey, StationCellPlanDraft>();
        /// <summary>Full-cell keys to delete outright (not partial).</summary>
        public readonly List<StationCellKey> RemainingFullRemoves = new List<StationCellKey>();

        public static StationEraseSelection Analyze(
            StationIndex index,
            IReadOnlyList<StationCellKey> tiles,
            StationCellKey anchor,
            PlanPoint? pressPoint) {
            var sel = new StationEraseSelection();
            if (tiles == null || tiles.Count == 0) return sel;
            var planIndex = index?.PlanIndex;
            if (pressPoint.HasValue && planIndex != null && planIndex.HasPlans) {
                var pt = pressPoint.Value;
                for (int i = 0; i < tiles.Count; i++) {
                    var tile = tiles[i];
                    if (tile.X != anchor.X || tile.Y != anchor.Y) continue;
                    if (!planIndex.PlanByKey.TryGetValue(tile, out var c)) continue;
                    if (c.Patches == null || c.Patches.Length < 2 || (!c.HasTag("wall") && !c.HasTag("auto-wall"))) continue;
                    var parts = StationCellPlans.CellWorldPolygons(c);
                    int start = -1;
                    for (int pi = 0; pi < parts.Length; pi++) {
                        if (StationBlockPlans.PointInPolygon(pt.X, pt.Y, parts[pi], 1e-5)) { start = pi; break; }
                    }
                    if (start < 0) continue;
                    var connected = new HashSet<int> { start };
                    var queue = new List<int> { start };
                    for (int qi = 0; qi < queue.Count; qi++) {
                        int cur = queue[qi];
                        var curArr = new[] { parts[cur] };
                        for (int j = 0; j < parts.Length; j++) {
                            if (connected.Contains(j)) continue;
                            if (StationBlockPlans.PolygonsTouchEdge(curArr, new[] { parts[j] }, 1e-5, 1e-6)) {
                                connected.Add(j);
                                queue.Add(j);
                            }
                        }
                    }
                    if (connected.Count == parts.Length) continue;
                    var pickedPatches = new List<double[]>(connected.Count);
                    var keptPatches = new List<double[]>(c.Patches.Length - connected.Count);
                    for (int j = 0; j < c.Patches.Length; j++) {
                        if (connected.Contains(j)) pickedPatches.Add((double[])c.Patches[j].Clone());
                        else keptPatches.Add((double[])c.Patches[j].Clone());
                    }
                    var pickedDraft = StationCellPlanDraft.FromRecord(c);
                    pickedDraft.Patches = pickedPatches.ToArray();
                    sel.Picked.Add(pickedDraft);

                    var keptDraft = StationCellPlanDraft.FromRecord(c);
                    keptDraft.Patches = keptPatches.ToArray();
                    sel.Kept[tile] = keptDraft;
                }
            }
            for (int i = 0; i < tiles.Count; i++) {
                if (!sel.Kept.ContainsKey(tiles[i])) sel.RemainingFullRemoves.Add(tiles[i]);
            }
            return sel;
        }

        /// <summary>Append the partial `PatchPlan` writes into `patch` and return the remaining full removes.</summary>
        public void AppendPartialWrites(StationCellPatch patch) {
            if (patch == null) return;
            foreach (var kv in Kept) {
                var d = kv.Value;
                patch.Add(StationCellWrite.PatchPlan(d.Key, d.Axis, d.Plan, d.PlanUv, d.Patches, hasPatches: true));
            }
        }
    }

    /// <summary>
    /// Exact C# port of <c>game/src/app/tools/geometry/editFrame.ts</c>: computes drag rectangles
    /// and vertical wall spans in the pressed tile's native grid (including off-origin fitted decks).
    /// </summary>
    public sealed class StationEditFrame {
        public readonly StationCellKey A;
        public readonly StationCellKey B;
        public readonly int Axis;
        public readonly int Dx;
        public readonly int Dy;
        readonly Func<IReadOnlyList<StationCellKey>, List<StationCellKey>> toWorld;

        StationEditFrame(StationCellKey a, StationCellKey b, int axis, Func<IReadOnlyList<StationCellKey>, List<StationCellKey>> toWorld) {
            A = a;
            B = b;
            Axis = axis;
            Dx = Math.Abs(a.X - b.X) + 1;
            Dy = Math.Abs(a.Y - b.Y) + 1;
            this.toWorld = toWorld;
        }

        public List<StationCellKey> World(IReadOnlyList<StationCellKey> points) => toWorld(points);

        public List<StationCellKey> Rectangle(int z, bool line) => toWorld(RectCells(A, B, z, line));

        public List<StationCellKey> Vertical(StationFace face, bool line) => toWorld(VerticalRectCells(A, B, face, line));

        public static List<StationCellKey> RectCells(StationCellKey a, StationCellKey b, int z, bool line) {
            var outList = new List<StationCellKey>();
            int dx = b.X - a.X, dy = b.Y - a.Y;
            if (line) {
                if (Math.Abs(dx) >= Math.Abs(dy)) {
                    int step = dx >= 0 ? 1 : -1;
                    for (int x = a.X; ; x += step) {
                        outList.Add(new StationCellKey(x, a.Y, z));
                        if (x == b.X) break;
                    }
                } else {
                    int step = dy >= 0 ? 1 : -1;
                    for (int y = a.Y; ; y += step) {
                        outList.Add(new StationCellKey(a.X, y, z));
                        if (y == b.Y) break;
                    }
                }
                return outList;
            }
            int x0 = Math.Min(a.X, b.X), x1 = Math.Max(a.X, b.X);
            int y0 = Math.Min(a.Y, b.Y), y1 = Math.Max(a.Y, b.Y);
            for (int x = x0; x <= x1; x++) {
                for (int y = y0; y <= y1; y++) outList.Add(new StationCellKey(x, y, z));
            }
            return outList;
        }

        public static List<StationCellKey> VerticalRectCells(StationCellKey a, StationCellKey b, StationFace face, bool line) {
            var outList = new List<StationCellKey>();
            bool alongX = face == StationFace.N || face == StationFace.S;
            int h0 = alongX ? a.X : a.Y;
            int h1 = alongX ? b.X : b.Y;
            int z0 = a.Z, z1 = b.Z;
            if (line) {
                if (Math.Abs(h1 - h0) >= Math.Abs(z1 - z0)) z1 = z0;
                else h1 = h0;
            }
            int loH = Math.Min(h0, h1), hiH = Math.Max(h0, h1);
            int loZ = Math.Min(z0, z1), hiZ = Math.Max(z0, z1);
            for (int h = loH; h <= hiH; h++) {
                for (int z = loZ; z <= hiZ; z++) {
                    outList.Add(alongX ? new StationCellKey(h, a.Y, z) : new StationCellKey(a.X, h, z));
                }
            }
            return outList;
        }

        public static StationEditFrame Create(StationIndex index, StationCellKey anchor, StationCellKey target) =>
            Create(index?.PlanIndex, index?.Document?.Cells, anchor, target);

        public static StationEditFrame Create(StationPlanIndex plans, IReadOnlyList<StationCellRecord> allCells,
            StationCellKey anchor, StationCellKey target) {
            StationCellRecord host = null;
            plans?.PlanByKey.TryGetValue(anchor, out host);
            int axis = host?.Axis ?? 0;
            if (host != null && host.HasPlan && plans != null && allCells != null) {
                var manual = StationBlockAxis.OrientedCellPlan(anchor.X, anchor.Y, anchor.Z, axis) ?? StationBlockPlans.UnitSquare;
                bool isFitted = false;
                for (int i = 0; i < 8; i++) {
                    if (Math.Abs(host.Plan[i] - manual[i]) > 1e-6) { isFitted = true; break; }
                }
                if (isFitted) {
                    var p = host.Plan;
                    double yaw = Math.Atan2(p[3] - p[1], p[2] - p[0]);
                    double c = Math.Cos(yaw), s = Math.Sin(yaw);
                    double ox = anchor.X + (p[0] + p[4]) * 0.5;
                    double oy = anchor.Y + (p[1] + p[5]) * 0.5;
                    StationCellKey Local(StationCellKey k) {
                        double[] shape = plans.PlanByKey.TryGetValue(k, out var rec) ? rec.Plan : null;
                        double dx = k.X + (shape != null ? (shape[0] + shape[4]) * 0.5 : 0.5) - ox;
                        double dy = k.Y + (shape != null ? (shape[1] + shape[5]) * 0.5 : 0.5) - oy;
                        return new StationCellKey(
                            (int)StationBlockAxis.JsRound(c * dx + s * dy),
                            (int)StationBlockAxis.JsRound(c * dy - s * dx),
                            k.Z);
                    }
                    var la = new StationCellKey(0, 0, anchor.Z);
                    var lb = Local(target);
                    List<StationCellKey> FittedWorld(IReadOnlyList<StationCellKey> pts) {
                        if (pts.Count == 1 && anchor == target) return new List<StationCellKey> { anchor };
                        var wanted = new HashSet<StationCellKey>(pts);
                        var found = new List<StationCellKey>();
                        for (int i = 0; i < allCells.Count; i++) {
                            var cell = allCells[i];
                            if (cell != null && cell.IsSolid && wanted.Contains(Local(cell.Key))) found.Add(cell.Key);
                        }
                        return found;
                    }
                    return new StationEditFrame(la, lb, axis, FittedWorld);
                }
            }
            var aKey = axis != 0 ? ToCellKey(StationBlockAxis.AxisAddress(axis, anchor.X, anchor.Y, anchor.Z, inverse: true)) : anchor;
            var bKey = axis != 0 ? ToCellKey(StationBlockAxis.AxisAddress(axis, target.X, target.Y, target.Z, inverse: true)) : target;
            List<StationCellKey> AxisWorld(IReadOnlyList<StationCellKey> pts) {
                var outList = new List<StationCellKey>(pts.Count);
                if (axis == 0) {
                    for (int i = 0; i < pts.Count; i++) outList.Add(pts[i]);
                } else {
                    for (int i = 0; i < pts.Count; i++) {
                        var t = StationBlockAxis.AxisAddress(axis, pts[i].X, pts[i].Y, pts[i].Z, inverse: false);
                        outList.Add(new StationCellKey(t.X, t.Y, t.Z));
                    }
                }
                return outList;
            }
            return new StationEditFrame(aKey, bKey, axis, AxisWorld);
        }

        static StationCellKey ToCellKey(AxisGridTile t) => new StationCellKey(t.X, t.Y, t.Z);

        /// <summary>Port of `removalAxis` in `Cells.ts`.</summary>
        public static int RemovalAxis(StationIndex index, StationCellKey anchor) {
            if (index?.PlanIndex != null && index.PlanIndex.PlanByKey.TryGetValue(anchor, out var cell)) {
                return StationBlockAxis.AxisDegrees(cell.Axis);
            }
            return 0;
        }

        /// <summary>Port of `sameSweepFamily` in `sweep.ts`: equipment sweep stays within the pressed piece's native grid.</summary>
        public static bool SameSweepFamily(StationModuleRecord a, StationModuleRecord b) {
            if (a == null || b == null) return false;
            if (!string.Equals(a.Type, b.Type, StringComparison.Ordinal)) return false;
            if (a.EffectiveAxisDegrees != b.EffectiveAxisDegrees) return false;
            return true;
        }
    }
}

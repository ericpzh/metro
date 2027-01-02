using System;
using System.Collections.Generic;
using System.Runtime.CompilerServices;
using Metro.Sim;

namespace Metro.Build {
    /// <summary>Indexed solid cell entry with precomputed world-space convex polygons and XY bounds.</summary>
    public sealed class StationPlanEntry {
        public readonly StationCellRecord Cell;
        public readonly StationCellKey Key;
        public readonly PlanPoint[][] Polys;
        public readonly double X0, Y0, X1, Y1;

        public StationPlanEntry(StationCellRecord cell, PlanPoint[][] polys, double x0, double y0, double x1, double y1) {
            Cell = cell;
            Key = cell.Key;
            Polys = polys;
            X0 = x0; Y0 = y0; X1 = x1; Y1 = y1;
        }
    }

    /// <summary>
    /// Sharded copy-on-write spatial index over all solid cells with custom `Plan` geometry,
    /// shared by meshing, face painting, picking, and walking. Exact C# port of <c>PlanIndex</c>
    /// in <c>blockPlans.ts</c>.
    /// </summary>
    public sealed class StationPlanIndex {
        const int ShardCount = 64;
        const int ShardMask = ShardCount - 1;

        readonly Dictionary<StationCellKey, StationPlanEntry>[] planShards;
        readonly Dictionary<StationCellKey, List<StationPlanEntry>>[] bucketShards;
        readonly Dictionary<StationCellKey, int> planChunkCounts;
        readonly Dictionary<int, int> levelPlanCounts;
        readonly int chunkSize;
        readonly int planCount;

        public bool HasPlans => planCount > 0;
        public int PlanCount => planCount;

        StationPlanIndex(
            Dictionary<StationCellKey, StationPlanEntry>[] planShards,
            Dictionary<StationCellKey, List<StationPlanEntry>>[] bucketShards,
            Dictionary<StationCellKey, int> planChunkCounts,
            Dictionary<int, int> levelPlanCounts,
            int chunkSize,
            int planCount) {
            this.planShards = planShards;
            this.bucketShards = bucketShards;
            this.planChunkCounts = planChunkCounts;
            this.levelPlanCounts = levelPlanCounts;
            this.chunkSize = chunkSize;
            this.planCount = planCount;
        }

        static int ShardOf(StationCellKey key) => (key.GetHashCode() & 0x7FFFFFFF) & ShardMask;

        public bool HasPlanAt(StationCellKey key) => planShards[ShardOf(key)].ContainsKey(key);

        public bool HasPlanAt(int x, int y, int z) => HasPlanAt(new StationCellKey(x, y, z));

        public bool HasPlanOnLevel(int z) => levelPlanCounts.TryGetValue(z, out int cnt) && cnt > 0;

        public int PlanCountOnLevel(int z) => levelPlanCounts.TryGetValue(z, out int cnt) ? cnt : 0;

        public bool TryGetPlanCell(StationCellKey key, out StationCellRecord cell) {
            if (planShards[ShardOf(key)].TryGetValue(key, out var entry)) {
                cell = entry.Cell;
                return true;
            }
            cell = null;
            return false;
        }

        public bool HasPlanNear(int x, int y, int z) {
            var bk = new StationCellKey(x, y, z);
            return bucketShards[ShardOf(bk)].ContainsKey(bk);
        }

        public bool HasPlanNearChunk(int cx, int cy, int z) => planChunkCounts.ContainsKey(new StationCellKey(cx, cy, z));

        public List<StationPlanEntry> EntriesInBox(double x0, double y0, double x1, double y1, int z) {
            var outList = new List<StationPlanEntry>();
            int bx0 = (int)Math.Floor(x0 - 0.05), bx1 = (int)Math.Floor(x1 + 0.05);
            int by0 = (int)Math.Floor(y0 - 0.05), by1 = (int)Math.Floor(y1 + 0.05);
            HashSet<StationCellKey> seen = null;
            for (int bx = bx0; bx <= bx1; bx++) {
                for (int by = by0; by <= by1; by++) {
                    var bk = new StationCellKey(bx, by, z);
                    if (!bucketShards[ShardOf(bk)].TryGetValue(bk, out var list)) continue;
                    for (int i = 0; i < list.Count; i++) {
                        var e = list[i];
                        if (e.X1 < x0 - 0.05 || e.X0 > x1 + 0.05 || e.Y1 < y0 - 0.05 || e.Y0 > y1 + 0.05) continue;
                        if (seen == null) {
                            if (outList.Count == 0) { outList.Add(e); continue; }
                            if (outList.Count == 1 && outList[0].Key == e.Key) continue;
                            seen = new HashSet<StationCellKey>();
                            for (int k = 0; k < outList.Count; k++) seen.Add(outList[k].Key);
                        }
                        if (!seen.Add(e.Key)) continue;
                        outList.Add(e);
                    }
                }
            }
            return outList;
        }

        public StationPlanEntry EntryAt(double x, double y, int z, double tol = 1e-4) {
            var entries = EntriesInBox(x - tol, y - tol, x + tol, y + tol, z);
            for (int i = 0; i < entries.Count; i++) {
                var e = entries[i];
                for (int p = 0; p < e.Polys.Length; p++) {
                    if (StationBlockPlans.PointInPolygon(x, y, e.Polys[p], tol)) return e;
                }
            }
            return null;
        }

        static StationPlanEntry CreateEntry(StationCellRecord c) {
            var polys = StationCellPlans.CellWorldPolygons(c);
            double x0 = double.PositiveInfinity, y0 = double.PositiveInfinity;
            double x1 = double.NegativeInfinity, y1 = double.NegativeInfinity;
            for (int p = 0; p < polys.Length; p++) {
                StationBlockPlans.PolygonBounds(polys[p], out double px0, out double py0, out double px1, out double py1);
                if (px0 < x0) x0 = px0;
                if (py0 < y0) y0 = py0;
                if (px1 > x1) x1 = px1;
                if (py1 > y1) y1 = py1;
            }
            return new StationPlanEntry(c, polys, x0, y0, x1, y1);
        }

        static void InsertEntryBuckets(
            StationPlanEntry entry,
            Dictionary<StationCellKey, List<StationPlanEntry>>[] bShards,
            Func<int, Dictionary<StationCellKey, List<StationPlanEntry>>> writableBucketShard,
            Dictionary<StationCellKey, int> chunkCounts,
            int chunkSize) {
            if (entry.Polys == null || entry.Polys.Length == 0 || !double.IsFinite(entry.X0)) return;
            int bx0 = (int)Math.Floor(entry.X0 - 0.05), bx1 = (int)Math.Floor(entry.X1 + 0.05);
            int by0 = (int)Math.Floor(entry.Y0 - 0.05), by1 = (int)Math.Floor(entry.Y1 + 0.05);
            int z = entry.Key.Z;
            for (int bx = bx0; bx <= bx1; bx++) {
                for (int by = by0; by <= by1; by++) {
                    var bk = new StationCellKey(bx, by, z);
                    int sh = ShardOf(bk);
                    var shard = writableBucketShard != null ? writableBucketShard(sh) : bShards[sh];
                    if (!shard.TryGetValue(bk, out var list)) {
                        list = new List<StationPlanEntry>(2);
                        shard[bk] = list;
                    } else if (writableBucketShard != null) {
                        list = new List<StationPlanEntry>(list);
                        shard[bk] = list;
                    }
                    list.Add(entry);
                    int cx = FloorDiv(bx, chunkSize) * chunkSize;
                    int cy = FloorDiv(by, chunkSize) * chunkSize;
                    var ck = new StationCellKey(cx, cy, z);
                    chunkCounts[ck] = chunkCounts.TryGetValue(ck, out int cnt) ? cnt + 1 : 1;
                }
            }
        }

        static void RemoveEntryBuckets(
            StationPlanEntry entry,
            Dictionary<StationCellKey, List<StationPlanEntry>>[] bShards,
            Func<int, Dictionary<StationCellKey, List<StationPlanEntry>>> writableBucketShard,
            Dictionary<StationCellKey, int> chunkCounts,
            int chunkSize) {
            if (entry.Polys == null || entry.Polys.Length == 0 || !double.IsFinite(entry.X0)) return;
            int bx0 = (int)Math.Floor(entry.X0 - 0.05), bx1 = (int)Math.Floor(entry.X1 + 0.05);
            int by0 = (int)Math.Floor(entry.Y0 - 0.05), by1 = (int)Math.Floor(entry.Y1 + 0.05);
            int z = entry.Key.Z;
            for (int bx = bx0; bx <= bx1; bx++) {
                for (int by = by0; by <= by1; by++) {
                    var bk = new StationCellKey(bx, by, z);
                    int sh = ShardOf(bk);
                    if (!bShards[sh].TryGetValue(bk, out var _)) continue;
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
                            list = new List<StationPlanEntry>(list);
                            shard[bk] = list;
                        }
                        list.RemoveAt(found);
                    }
                    int cx = FloorDiv(bx, chunkSize) * chunkSize;
                    int cy = FloorDiv(by, chunkSize) * chunkSize;
                    var ck = new StationCellKey(cx, cy, z);
                    if (chunkCounts.TryGetValue(ck, out int cnt)) {
                        if (cnt <= 1) chunkCounts.Remove(ck);
                        else chunkCounts[ck] = cnt - 1;
                    }
                }
            }
        }

        public static StationPlanIndex Build(IReadOnlyList<StationCellRecord> cells, int chunkSize = 16) {
            if (cells == null || cells.Count == 0) return null;
            bool any = false;
            for (int i = 0; i < cells.Count; i++) {
                var c = cells[i];
                if (c != null && c.IsSolid && c.HasPlan) { any = true; break; }
            }
            if (!any) return null;

            var planShards = new Dictionary<StationCellKey, StationPlanEntry>[ShardCount];
            var bucketShards = new Dictionary<StationCellKey, List<StationPlanEntry>>[ShardCount];
            for (int s = 0; s < ShardCount; s++) {
                planShards[s] = new Dictionary<StationCellKey, StationPlanEntry>();
                bucketShards[s] = new Dictionary<StationCellKey, List<StationPlanEntry>>();
            }
            var planChunkCounts = new Dictionary<StationCellKey, int>();
            var levelPlanCounts = new Dictionary<int, int>();
            int count = 0;

            for (int i = 0; i < cells.Count; i++) {
                var c = cells[i];
                if (c == null || !c.IsSolid || !c.HasPlan) continue;
                var k = c.Key;
                int sh = ShardOf(k);
                if (planShards[sh].TryGetValue(k, out var existing)) {
                    RemoveEntryBuckets(existing, bucketShards, null, planChunkCounts, chunkSize);
                } else {
                    count++;
                    levelPlanCounts[k.Z] = levelPlanCounts.TryGetValue(k.Z, out int lc) ? lc + 1 : 1;
                }
                var entry = CreateEntry(c);
                planShards[sh][k] = entry;
                InsertEntryBuckets(entry, bucketShards, null, planChunkCounts, chunkSize);
            }
            if (count == 0) return null;
            return new StationPlanIndex(planShards, bucketShards, planChunkCounts, levelPlanCounts, chunkSize, count);
        }

        /// <summary>
        /// Copy-on-write incremental update for a <see cref="StationIndexDelta"/>.
        /// Returns <paramref name="prev"/> unchanged with zero allocations when no plan cells changed.
        /// </summary>
        public static StationPlanIndex ApplyDelta(StationPlanIndex prev, StationIndexDelta delta, int chunkSize = 16) {
            if (delta == null || (delta.RemovedCells.Count == 0 && delta.ChangedCells.Count == 0)) return prev;
            bool anyPlanTouch = false;
            if (prev != null) {
                for (int i = 0; i < delta.RemovedCells.Count; i++) {
                    if (prev.HasPlanAt(delta.RemovedCells[i])) { anyPlanTouch = true; break; }
                }
            }
            if (!anyPlanTouch) {
                for (int i = 0; i < delta.ChangedCells.Count; i++) {
                    var c = delta.ChangedCells[i];
                    if (c != null && ((c.IsSolid && c.HasPlan) || (prev != null && prev.HasPlanAt(c.Key)))) {
                        anyPlanTouch = true;
                        break;
                    }
                }
            }
            if (!anyPlanTouch) return prev;

            int cs = prev != null ? prev.chunkSize : chunkSize;
            Dictionary<StationCellKey, StationPlanEntry>[] nextPlanShards;
            Dictionary<StationCellKey, List<StationPlanEntry>>[] nextBucketShards;
            Dictionary<StationCellKey, int> nextChunkCounts;
            Dictionary<int, int> nextLevelCounts;
            int nextCount;
            bool[] clonedPlanShard = new bool[ShardCount];
            bool[] clonedBucketShard = new bool[ShardCount];

            if (prev != null) {
                nextPlanShards = (Dictionary<StationCellKey, StationPlanEntry>[])prev.planShards.Clone();
                nextBucketShards = (Dictionary<StationCellKey, List<StationPlanEntry>>[])prev.bucketShards.Clone();
                nextChunkCounts = new Dictionary<StationCellKey, int>(prev.planChunkCounts);
                nextLevelCounts = new Dictionary<int, int>(prev.levelPlanCounts);
                nextCount = prev.planCount;
            } else {
                nextPlanShards = new Dictionary<StationCellKey, StationPlanEntry>[ShardCount];
                nextBucketShards = new Dictionary<StationCellKey, List<StationPlanEntry>>[ShardCount];
                for (int s = 0; s < ShardCount; s++) {
                    nextPlanShards[s] = new Dictionary<StationCellKey, StationPlanEntry>();
                    nextBucketShards[s] = new Dictionary<StationCellKey, List<StationPlanEntry>>();
                    clonedPlanShard[s] = true;
                    clonedBucketShard[s] = true;
                }
                nextChunkCounts = new Dictionary<StationCellKey, int>();
                nextLevelCounts = new Dictionary<int, int>();
                nextCount = 0;
            }

            Dictionary<StationCellKey, StationPlanEntry> WritablePlanShard(int sh) {
                if (!clonedPlanShard[sh]) {
                    nextPlanShards[sh] = new Dictionary<StationCellKey, StationPlanEntry>(nextPlanShards[sh]);
                    clonedPlanShard[sh] = true;
                }
                return nextPlanShards[sh];
            }

            Func<int, Dictionary<StationCellKey, List<StationPlanEntry>>> writableBucketShard = sh => {
                if (!clonedBucketShard[sh]) {
                    nextBucketShards[sh] = new Dictionary<StationCellKey, List<StationPlanEntry>>(nextBucketShards[sh]);
                    clonedBucketShard[sh] = true;
                }
                return nextBucketShards[sh];
            };

            for (int i = 0; i < delta.RemovedCells.Count; i++) {
                var k = delta.RemovedCells[i];
                int sh = ShardOf(k);
                if (nextPlanShards[sh].TryGetValue(k, out var oldEntry)) {
                    WritablePlanShard(sh).Remove(k);
                    RemoveEntryBuckets(oldEntry, nextBucketShards, writableBucketShard, nextChunkCounts, cs);
                    nextCount--;
                    if (nextLevelCounts.TryGetValue(k.Z, out int lc)) {
                        if (lc <= 1) nextLevelCounts.Remove(k.Z);
                        else nextLevelCounts[k.Z] = lc - 1;
                    }
                }
            }

            for (int i = 0; i < delta.ChangedCells.Count; i++) {
                var c = delta.ChangedCells[i];
                if (c == null) continue;
                var k = c.Key;
                int sh = ShardOf(k);
                if (nextPlanShards[sh].TryGetValue(k, out var oldEntry)) {
                    WritablePlanShard(sh).Remove(k);
                    RemoveEntryBuckets(oldEntry, nextBucketShards, writableBucketShard, nextChunkCounts, cs);
                    nextCount--;
                    if (nextLevelCounts.TryGetValue(k.Z, out int lc)) {
                        if (lc <= 1) nextLevelCounts.Remove(k.Z);
                        else nextLevelCounts[k.Z] = lc - 1;
                    }
                }
                if (c.IsSolid && c.HasPlan) {
                    var entry = CreateEntry(c);
                    WritablePlanShard(sh)[k] = entry;
                    InsertEntryBuckets(entry, nextBucketShards, writableBucketShard, nextChunkCounts, cs);
                    nextCount++;
                    nextLevelCounts[k.Z] = nextLevelCounts.TryGetValue(k.Z, out int lc) ? lc + 1 : 1;
                }
            }

            return nextCount > 0
                ? new StationPlanIndex(nextPlanShards, nextBucketShards, nextChunkCounts, nextLevelCounts, cs, nextCount)
                : null;
        }

        static int FloorDiv(int a, int b) => a >= 0 ? a / b : (a - b + 1) / b;
    }

    /// <summary>Mutable oriented cell draft used during `JoinBlockPlans`, `ManualWall`, `WallProfiles`, and `QuickBuild`.</summary>
    public sealed class StationCellPlanDraft {
        public int X, Y, Z;
        public int Axis;
        public double[] Plan;
        public double[] PlanUv;
        public double[][] Patches;
        public string[] Tags = Array.Empty<string>();
        public Dictionary<string, string> Finish;
        public string Zone = "";
        public string Room = "";
        public bool IsExisting;
        public StationCellRecord SourceRecord;

        public StationCellKey Key => new StationCellKey(X, Y, Z);
        public bool HasPlan => Plan != null && Plan.Length >= 8;
        public bool HasPatches => Patches != null;

        public bool HasTag(string tag) {
            if (Tags == null) return false;
            for (int i = 0; i < Tags.Length; i++) if (string.Equals(Tags[i], tag, StringComparison.Ordinal)) return true;
            return false;
        }

        public StationCellPlanDraft Clone() {
            double[] planCopy = Plan != null ? (double[])Plan.Clone() : null;
            double[] uvCopy = PlanUv != null ? (double[])PlanUv.Clone() : null;
            double[][] patchCopy = null;
            if (Patches != null) {
                patchCopy = new double[Patches.Length][];
                for (int i = 0; i < Patches.Length; i++) patchCopy[i] = Patches[i] != null ? (double[])Patches[i].Clone() : null;
            }
            var tagsCopy = Tags != null && Tags.Length > 0 ? (string[])Tags.Clone() : Array.Empty<string>();
            Dictionary<string, string> finishCopy = Finish != null ? new Dictionary<string, string>(Finish, StringComparer.Ordinal) : null;
            return new StationCellPlanDraft {
                X = X, Y = Y, Z = Z, Axis = Axis, Plan = planCopy, PlanUv = uvCopy, Patches = patchCopy,
                Tags = tagsCopy, Finish = finishCopy, Zone = Zone, Room = Room,
                IsExisting = IsExisting, SourceRecord = SourceRecord,
            };
        }

        public static StationCellPlanDraft FromRecord(StationCellRecord c) {
            if (c == null) return null;
            double[] planCopy = c.Plan != null ? (double[])c.Plan.Clone() : null;
            double[] uvCopy = c.PlanUv != null ? (double[])c.PlanUv.Clone() : null;
            double[][] patchCopy = null;
            if (c.Patches != null) {
                patchCopy = new double[c.Patches.Length][];
                for (int i = 0; i < c.Patches.Length; i++) patchCopy[i] = c.Patches[i] != null ? (double[])c.Patches[i].Clone() : null;
            }
            var tags = new string[c.Tags.Count];
            for (int i = 0; i < c.Tags.Count; i++) tags[i] = c.Tags[i];
            Dictionary<string, string> finish = null;
            if (c.Finish.Count > 0) {
                finish = new Dictionary<string, string>(StringComparer.Ordinal);
                foreach (var kv in c.Finish) finish[kv.Key] = kv.Value;
            }
            return new StationCellPlanDraft {
                X = c.X, Y = c.Y, Z = c.Z, Axis = c.Axis, Plan = planCopy, PlanUv = uvCopy, Patches = patchCopy,
                Tags = tags, Finish = finish, Zone = c.Zone, Room = c.Room,
                IsExisting = true, SourceRecord = c,
            };
        }

        public static StationCellPlanDraft Oriented(int x, int y, int z, int axis, params string[] tags) {
            int a = StationBlockAxis.AxisDegrees(axis);
            return new StationCellPlanDraft {
                X = x, Y = y, Z = z, Axis = a,
                Plan = a != 0 ? StationBlockAxis.OrientedCellPlan(x, y, z, a) : null,
                Tags = tags != null && tags.Length > 0 ? (string[])tags.Clone() : Array.Empty<string>(),
            };
        }
    }

    /// <summary>
    /// Document-level cell plan helpers porting <c>game/src/sim/blockAxis.ts</c> shape footprints
    /// and <c>game/src/sim/blockPlans.ts</c> (`contours`, `cellWorldPolygons`, `joinBlockPlans`,
    /// `stationPlanIndex`).
    /// </summary>
    public static class StationCellPlans {
        public static StationPlanIndex ForIndex(StationIndex index) => index?.PlanIndex;

        /// <summary>Cell-relative 2D footprint polygons for any shape, mapped into `plan` when present.</summary>
        public static double[][] ShapeFootprints(double[] plan, StationCellShape shape) {
            var basePlan = plan ?? StationBlockPlans.UnitSquare;
            if (shape.IsFull) return new[] { basePlan };
            if (shape.Kind == StationShapeKind.Triangle) {
                if (shape.Triangle != StationTriangleKind.Plan) return new[] { basePlan };
                var (cx, cy) = StationCellRules.PlanTriangleCorner(shape.Side);
                StationBlockAxis.MapPlanPoint(basePlan, cx, cy, out double p0x, out double p0y);
                StationBlockAxis.MapPlanPoint(basePlan, 1 - cx, cy, out double p1x, out double p1y);
                StationBlockAxis.MapPlanPoint(basePlan, cx, 1 - cy, out double p2x, out double p2y);
                double cross = (p1x - p0x) * (p2y - p0y) - (p1y - p0y) * (p2x - p0x);
                return cross >= 0
                    ? new[] { new[] { p0x, p0y, p1x, p1y, p2x, p2y } }
                    : new[] { new[] { p0x, p0y, p2x, p2y, p1x, p1y } };
            }
            var rects = ShapeRectangles(shape);
            var outPolys = new double[rects.Count][];
            for (int i = 0; i < rects.Count; i++) {
                var r = rects[i];
                StationBlockAxis.MapPlanPoint(basePlan, r.X0, r.Y0, out double ax, out double ay);
                StationBlockAxis.MapPlanPoint(basePlan, r.X1, r.Y0, out double bx, out double by);
                StationBlockAxis.MapPlanPoint(basePlan, r.X1, r.Y1, out double cx, out double cy);
                StationBlockAxis.MapPlanPoint(basePlan, r.X0, r.Y1, out double dx, out double dy);
                outPolys[i] = new[] { ax, ay, bx, by, cx, cy, dx, dy };
            }
            return outPolys;
        }

        public static List<StationCutRect> ShapeRectangles(StationCellShape shape) {
            if (shape.Kind == StationShapeKind.Cuts) return StationCellRules.CutRectangles(shape.Mask);
            return new List<StationCutRect>(1) { StationCellRules.Bounds(shape) };
        }

        public static double[][] Contours(double[] plan, double[][] patches, IReadOnlyList<string> tags) {
            if (patches != null) return patches;
            var basePlan = plan ?? StationBlockPlans.UnitSquare;
            var shape = tags != null && tags.Count > 0 ? StationCellRules.ShapeOf(tags) : StationCellShape.Full;
            if (shape.IsFull || (shape.Kind == StationShapeKind.Triangle && shape.Triangle != StationTriangleKind.Plan)) {
                return new[] { basePlan };
            }
            return ShapeFootprints(basePlan, shape);
        }

        public static double[][] Contours(StationCellRecord c) =>
            c == null ? Array.Empty<double[]>() : Contours(c.Plan, c.Patches, c.Tags);

        public static double[][] Contours(StationCellPlanDraft c) =>
            c == null ? Array.Empty<double[]>() : Contours(c.Plan, c.Patches, c.Tags);

        public static PlanPoint[][] CellWorldPolygons(int x, int y, double[] plan, double[][] patches, IReadOnlyList<string> tags) {
            var paths = Contours(plan, patches, tags);
            var outPolys = new PlanPoint[paths.Length][];
            for (int i = 0; i < paths.Length; i++) {
                outPolys[i] = StationBlockPlans.AbsolutePolygon(x, y, paths[i]);
            }
            return outPolys;
        }

        public static PlanPoint[][] CellWorldPolygons(StationCellRecord c) =>
            c == null ? Array.Empty<PlanPoint[]>() : CellWorldPolygons(c.X, c.Y, c.Plan, c.Patches, c.Tags);

        public static PlanPoint[][] CellWorldPolygons(StationCellPlanDraft c) =>
            c == null ? Array.Empty<PlanPoint[]>() : CellWorldPolygons(c.X, c.Y, c.Plan, c.Patches, c.Tags);

        public static PlanPoint CellWorldCentroid(StationCellRecord c) {
            if (c == null) return default;
            if (!c.HasPlan && !c.HasPatches) return new PlanPoint(c.X + 0.5, c.Y + 0.5);
            double fbX = c.HasPlan ? c.X + (c.Plan[0] + c.Plan[4]) * 0.5 : c.X + 0.5;
            double fbY = c.HasPlan ? c.Y + (c.Plan[1] + c.Plan[5]) * 0.5 : c.Y + 0.5;
            return StationBlockPlans.PolygonsCentroid(CellWorldPolygons(c), fbX, fbY);
        }

        public static PlanPoint CellWorldCentroid(StationCellPlanDraft c) {
            if (c == null) return default;
            if (!c.HasPlan && !c.HasPatches) return new PlanPoint(c.X + 0.5, c.Y + 0.5);
            double fbX = c.HasPlan ? c.X + (c.Plan[0] + c.Plan[4]) * 0.5 : c.X + 0.5;
            double fbY = c.HasPlan ? c.Y + (c.Plan[1] + c.Plan[5]) * 0.5 : c.Y + 0.5;
            return StationBlockPlans.PolygonsCentroid(CellWorldPolygons(c), fbX, fbY);
        }

        public static bool SameCellFootprint(StationCellRecord a, StationCellRecord b) {
            if (a == null || b == null || a.X != b.X || a.Y != b.Y) return false;
            return StationBlockPlans.SameContours(Contours(a), Contours(b));
        }

        public static bool SameCellFootprint(int ax, int ay, double[] aPlan, double[][] aPatches,
            int bx, int by, double[] bPlan, double[][] bPatches) {
            if (ax != bx || ay != by) return false;
            return StationBlockPlans.SameContours(Contours(aPlan, aPatches, null), Contours(bPlan, bPatches, null));
        }

        public static double TotalPlanArea(IReadOnlyList<StationCellRecord> cells) {
            double total = 0;
            if (cells == null) return 0;
            for (int i = 0; i < cells.Count; i++) {
                var c = cells[i];
                if (c == null || !c.IsSolid) continue;
                var polys = CellWorldPolygons(c);
                for (int p = 0; p < polys.Length; p++) total += StationBlockPlans.PolygonArea(polys[p]);
            }
            return total;
        }

        public static double TotalPlanArea(IReadOnlyList<StationCellPlanDraft> cells) {
            double total = 0;
            if (cells == null) return 0;
            for (int i = 0; i < cells.Count; i++) {
                var c = cells[i];
                if (c == null) continue;
                var polys = CellWorldPolygons(c);
                for (int p = 0; p < polys.Length; p++) total += StationBlockPlans.PolygonArea(polys[p]);
            }
            return total;
        }

        /// <summary>
        /// Exact port of <c>joinBlockPlans</c> in <c>game/src/sim/blockPlans.ts</c>:
        /// trims newly added oriented/world-grid tiles against all existing solid cells in plan space
        /// and attaches leftover uncovered seam fragments from occupied addresses to the closest new tile.
        /// </summary>
        public static void JoinBlockPlans(
            IReadOnlyList<StationCellRecord> previous,
            List<StationCellPlanDraft> added,
            IReadOnlyList<StationCellKey> stroke,
            int axis,
            IReadOnlyDictionary<StationCellKey, StationCellPlanDraft> templates = null,
            IReadOnlyDictionary<StationCellKey, StationCellPlanDraft> previousOverrides = null,
            StationIndex index = null) {
            if (added == null || added.Count == 0 || previous == null || previous.Count == 0 || stroke == null || stroke.Count == 0) return;
            bool anyPreviousPlan = previousOverrides != null && previousOverrides.Count > 0;
            if (!anyPreviousPlan && axis == 0 && templates == null) {
                if (index != null) {
                    anyPreviousPlan = index.PlanIndex != null && index.PlanIndex.HasPlans;
                } else {
                    for (int i = 0; i < previous.Count; i++) {
                        if (previous[i] != null && previous[i].IsSolid && previous[i].HasPlan) { anyPreviousPlan = true; break; }
                    }
                }
                if (!anyPreviousPlan) return;
            }

            var fresh = new Dictionary<StationCellKey, StationCellPlanDraft>(added.Count);
            for (int i = 0; i < added.Count; i++) fresh[added[i].Key] = added[i];
            var wanted = new HashSet<StationCellKey>();
            var zBounds = new Dictionary<int, (int X0, int X1, int Y0, int Y1)>();
            for (int i = 0; i < stroke.Count; i++) {
                var s = stroke[i];
                wanted.Add(s);
                if (!zBounds.TryGetValue(s.Z, out var b)) {
                    zBounds[s.Z] = (s.X - 5, s.X + 5, s.Y - 5, s.Y + 5);
                } else {
                    zBounds[s.Z] = (
                        Math.Min(b.X0, s.X - 5), Math.Max(b.X1, s.X + 5),
                        Math.Min(b.Y0, s.Y - 5), Math.Max(b.Y1, s.Y + 5));
                }
            }

            var occupied = new HashSet<StationCellKey>();
            var cuts = new Dictionary<StationCellKey, List<PlanPoint[]>>();

            void IndexBuckets(PlanPoint[] poly, int z, Action<StationCellKey> visit) {
                StationBlockPlans.PolygonBounds(poly, out double x0, out double y0, out double x1, out double y1);
                int ix0 = (int)Math.Floor(x0 + StationBlockPlans.Eps);
                int iy0 = (int)Math.Floor(y0 + StationBlockPlans.Eps);
                for (int x = ix0; x < x1 - StationBlockPlans.Eps; x++) {
                    for (int y = iy0; y < y1 - StationBlockPlans.Eps; y++) {
                        visit(new StationCellKey(x, y, z));
                    }
                }
            }

            void VisitPreviousCell(StationCellRecord c) {
                if (c == null || !c.IsSolid) return;
                var key = c.Key;
                if (wanted.Contains(key)) occupied.Add(key);
                var shape = c.Tags.Count > 0 ? StationCellRules.ShapeOf(c.Tags) : StationCellShape.Full;
                if (shape.Kind == StationShapeKind.Triangle && shape.Triangle != StationTriangleKind.Plan) return;
                PlanPoint[][] polys;
                if (previousOverrides != null && previousOverrides.TryGetValue(key, out var ov)) {
                    polys = CellWorldPolygons(ov);
                } else {
                    polys = CellWorldPolygons(c);
                }
                for (int p = 0; p < polys.Length; p++) {
                    var poly = polys[p];
                    if (poly.Length < 3) continue;
                    IndexBuckets(poly, c.Z, bk => {
                        if (!cuts.TryGetValue(bk, out var list)) cuts[bk] = list = new List<PlanPoint[]>(2);
                        list.Add(poly);
                    });
                }
            }

            bool useSpatialProbe = false;
            if (index != null) {
                long probeArea = 0;
                foreach (var b in zBounds.Values) {
                    probeArea += (long)(b.X1 - b.X0 + 1) * (b.Y1 - b.Y0 + 1);
                }
                useSpatialProbe = probeArea < previous.Count;
            }

            if (useSpatialProbe) {
                foreach (var kv in zBounds) {
                    int z = kv.Key;
                    var b = kv.Value;
                    for (int x = b.X0; x <= b.X1; x++) {
                        for (int y = b.Y0; y <= b.Y1; y++) {
                            var c = index.GetCell(x, y, z);
                            if (c != null) VisitPreviousCell(c);
                        }
                    }
                }
            } else {
                for (int i = 0; i < previous.Count; i++) {
                    var c = previous[i];
                    if (c == null || !c.IsSolid) continue;
                    if (!zBounds.TryGetValue(c.Z, out var b)) continue;
                    if (c.X < b.X0 || c.X > b.X1 || c.Y < b.Y0 || c.Y > b.Y1) continue;
                    VisitPreviousCell(c);
                }
            }
            if (cuts.Count == 0) return;

            var extras = new List<(PlanPoint[] Poly, int Z)>();
            for (int i = 0; i < stroke.Count; i++) {
                var key = stroke[i];
                fresh.TryGetValue(key, out var cell);
                if (cell == null && !occupied.Remove(key)) continue;
                StationCellPlanDraft tile = cell;
                if (tile == null && templates != null) templates.TryGetValue(key, out tile);
                if (tile == null) tile = StationCellPlanDraft.Oriented(key.X, key.Y, key.Z, axis);

                var sources = CellWorldPolygons(tile);
                var near = new HashSet<PlanPoint[]>();
                for (int s = 0; s < sources.Length; s++) {
                    IndexBuckets(sources[s], key.Z, bk => {
                        if (cuts.TryGetValue(bk, out var list)) {
                            for (int k = 0; k < list.Count; k++) near.Add(list[k]);
                        }
                    });
                }
                var parts = new List<PlanPoint[]>(sources);
                foreach (var cutter in near) {
                    var nextParts = new List<PlanPoint[]>(parts.Count);
                    for (int p = 0; p < parts.Count; p++) {
                        var sub = StationBlockPlans.SubtractConvex(parts[p], cutter);
                        for (int q = 0; q < sub.Count; q++) nextParts.Add(sub[q]);
                    }
                    parts = nextParts;
                    if (parts.Count == 0) break;
                }
                if (cell == null) {
                    for (int p = 0; p < parts.Count; p++) extras.Add((parts[p], key.Z));
                } else {
                    bool changed = parts.Count != sources.Length;
                    if (!changed) {
                        for (int p = 0; p < parts.Count; p++) {
                            if (!ReferenceEquals(parts[p], sources[p])) { changed = true; break; }
                        }
                    }
                    if (changed) {
                        if (cell.Plan == null) cell.Plan = (double[])StationBlockPlans.UnitSquare.Clone();
                        cell.Patches = new double[parts.Count][];
                        for (int p = 0; p < parts.Count; p++) {
                            cell.Patches[p] = StationBlockPlans.RelativeFlat(key.X, key.Y, parts[p]);
                        }
                    }
                }
            }

            for (int eIdx = 0; eIdx < extras.Count; eIdx++) {
                var (poly, z) = extras[eIdx];
                double sx = 0, sy = 0;
                for (int k = 0; k < poly.Length; k++) { sx += poly[k].X; sy += poly[k].Y; }
                double px = sx / poly.Length, py = sy / poly.Length;
                StationCellPlanDraft owner = null;
                double best = double.PositiveInfinity;
                int fx = (int)Math.Floor(px), fy = (int)Math.Floor(py);
                for (int ix = fx - 5; ix <= fx + 5; ix++) {
                    for (int iy = fy - 5; iy <= fy + 5; iy++) {
                        if (!fresh.TryGetValue(new StationCellKey(ix, iy, z), out var c)) continue;
                        var p = c.Plan ?? StationBlockPlans.UnitSquare;
                        double dx = ix + (p[0] + p[4]) * 0.5 - px;
                        double dy = iy + (p[1] + p[5]) * 0.5 - py;
                        double dist = dx * dx + dy * dy;
                        if (dist < best) { best = dist; owner = c; }
                    }
                }
                if (owner == null) {
                    for (int k = 0; k < added.Count; k++) {
                        var c = added[k];
                        if (c.Z != z) continue;
                        var p = c.Plan ?? StationBlockPlans.UnitSquare;
                        double dx = c.X + (p[0] + p[4]) * 0.5 - px;
                        double dy = c.Y + (p[1] + p[5]) * 0.5 - py;
                        double dist = dx * dx + dy * dy;
                        if (dist < best) { best = dist; owner = c; }
                    }
                }
                if (owner == null) continue;
                if (owner.Plan == null) owner.Plan = (double[])StationBlockPlans.UnitSquare.Clone();
                var baseContours = owner.Patches ?? Contours(owner);
                var nextPatches = new double[baseContours.Length + 1][];
                for (int k = 0; k < baseContours.Length; k++) nextPatches[k] = (double[])baseContours[k].Clone();
                nextPatches[baseContours.Length] = StationBlockPlans.RelativeFlat(owner.X, owner.Y, poly);
                owner.Patches = nextPatches;
            }
        }

        /// <summary>Exact port of `fitDeck` in `blockAxis.ts` for fitted straight and curved decks.</summary>
        public static void FitDeck(
            IReadOnlyList<StationCellPlanDraft> cells,
            int axis,
            double length,
            int width,
            Func<double, double, PlanPoint> local,
            Func<double, double, PlanPoint> point,
            bool curved = false) {
            if (cells == null || cells.Count == 0 || width <= 0) return;
            var rows = new List<(StationCellPlanDraft Cell, PlanPoint Uv)>[width];
            for (int r = 0; r < width; r++) rows[r] = new List<(StationCellPlanDraft, PlanPoint)>();
            for (int i = 0; i < cells.Count; i++) {
                var cell = cells[i];
                var uv = local(cell.X + 0.5, cell.Y + 0.5);
                int row = Math.Max(0, Math.Min(width - 1, (int)Math.Floor(uv.Y + 1e-8)));
                rows[row].Add((cell, uv));
            }
            for (int j = 0; j < width; j++) {
                var row = rows[j];
                row.Sort((a, b) => a.Uv.X.CompareTo(b.Uv.X));
                for (int i = 0; i < row.Count; i++) {
                    var cell = row[i].Cell;
                    double a = i > 0 ? (row[i - 1].Uv.X + row[i].Uv.X) * 0.5 : 0.0;
                    double b = i + 1 < row.Count ? (row[i].Uv.X + row[i + 1].Uv.X) * 0.5 : length;
                    cell.Axis = StationBlockAxis.AxisDegrees(axis);
                    var p0 = point(a, j);
                    var p1 = point(b, j);
                    var p2 = point(b, j + 1);
                    var p3 = point(a, j + 1);
                    cell.Plan = new[] {
                        p0.X - cell.X, p0.Y - cell.Y,
                        p1.X - cell.X, p1.Y - cell.Y,
                        p2.X - cell.X, p2.Y - cell.Y,
                        p3.X - cell.X, p3.Y - cell.Y,
                    };
                    cell.PlanUv = new[] { a, (double)j };
                    if (curved) {
                        cell.Axis = StationBlockAxis.AxisDegrees(Math.Atan2(p1.Y - p0.Y, p1.X - p0.X) * StationBlockAxis.RadToDeg);
                        PlanPoint Chord(double s, double t) {
                            double st = Math.Floor(s * 2.0) * 0.5;
                            double f = (s - st) * 2.0;
                            var ca = point(st, t);
                            if (f == 0.0) return ca;
                            var cb = point(st + 0.5, t);
                            return new PlanPoint(ca.X + (cb.X - ca.X) * f, ca.Y + (cb.Y - ca.Y) * f);
                        }
                        var patches = new List<double[]>();
                        for (double start = a; start < b - 1e-9;) {
                            double end = Math.Min(b, (Math.Floor(start * 2.0) + 1.0) * 0.5);
                            var c0 = Chord(start, j);
                            var c1 = Chord(end, j);
                            var c2 = Chord(end, j + 1);
                            var c3 = Chord(start, j + 1);
                            patches.Add(new[] {
                                c0.X - cell.X, c0.Y - cell.Y,
                                c1.X - cell.X, c1.Y - cell.Y,
                                c2.X - cell.X, c2.Y - cell.Y,
                                c3.X - cell.X, c3.Y - cell.Y,
                            });
                            start = end;
                        }
                        cell.Patches = patches.ToArray();
                    }
                }
            }
        }
    }
}

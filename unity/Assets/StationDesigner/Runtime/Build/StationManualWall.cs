using System;
using System.Collections.Generic;
using Metro.Sim;

namespace Metro.Build {
    /// <summary>Result of a `(G)` manual wall stroke, shared by preview and commit.</summary>
    public sealed class StationManualWallResult {
        public StationCellPatch Patch = new StationCellPatch();
        /// <summary>Preview/commit cells to draw (both newly added and trimmed existing tips).</summary>
        public readonly List<StationCellPlanDraft> Tiles = new List<StationCellPlanDraft>();
        /// <summary>Existing cell keys replaced or trimmed by the mitre (hidden during preview).</summary>
        public readonly HashSet<StationCellKey> Hidden = new HashSet<StationCellKey>();
        public int Changed;
    }

    /// <summary>
    /// Exact C# port of <c>game/src/build/model/ManualWall.ts</c>: builds mitred `(G)` full-height
    /// wall corners around the actual centreline intersection and flush stops against through walls,
    /// using the exact same detached geometry for preview and commit.
    /// </summary>
    public static class StationManualWall {
        static double Dot(PlanPoint a, PlanPoint b) => a.X * b.X + a.Y * b.Y;
        static PlanPoint Add(PlanPoint p, PlanPoint d, double t) => new PlanPoint(p.X + t * d.X, p.Y + t * d.Y);
        static PlanPoint Normal(PlanPoint v) => new PlanPoint(-v.Y, v.X);

        static PlanPoint Centre(StationCellPlanDraft c) => c.HasPlan
            ? new PlanPoint(c.X + (c.Plan[0] + c.Plan[4]) * 0.5, c.Y + (c.Plan[1] + c.Plan[5]) * 0.5)
            : new PlanPoint(c.X + 0.5, c.Y + 0.5);

        static bool IsFullWall(StationCellRecord c) {
            if (c == null || !c.IsSolid || c.PlanUv != null) return false;
            if (c.Tags.Count > 0 && !StationCellRules.ShapeOf(c.Tags).IsFull) return false;
            return c.HasTag("wall") || c.HasTag("auto-wall");
        }

        static bool IsFullWall(StationCellPlanDraft c) {
            if (c == null || c.PlanUv != null) return false;
            if (c.Tags != null && c.Tags.Length > 0 && !StationCellRules.ShapeOf(c.Tags).IsFull) return false;
            return c.HasTag("wall") || c.HasTag("auto-wall");
        }

        static StationCellPlanDraft Cut(StationCellPlanDraft c, PlanPoint dir, PlanPoint point, PlanPoint n, bool extend) {
            var mid = Centre(c);
            double planeD = Dot(point, n);
            double Distance(PlanPoint p) => Dot(p, n) - planeD;

            var polys = StationCellPlans.CellWorldPolygons(c);
            if (!extend) {
                bool allInside = true;
                for (int pi = 0; pi < polys.Length && allInside; pi++) {
                    for (int k = 0; k < polys[pi].Length; k++) {
                        if (Distance(polys[pi][k]) > 1e-8) { allInside = false; break; }
                    }
                }
                if (allInside) return c;
            }

            double dirDotN = Dot(dir, n);
            var paths = new List<double[]>();
            for (int pi = 0; pi < polys.Length; pi++) {
                var poly = polys[pi];
                if (extend && !c.HasPatches) {
                    var stretched = new PlanPoint[poly.Length];
                    double midDotDir = Dot(mid, dir);
                    for (int k = 0; k < poly.Length; k++) {
                        var pt = poly[k];
                        if (Dot(pt, dir) - midDotDir > 0.49) {
                            double shift = Math.Max(0.0, -Distance(pt) / dirDotN);
                            stretched[k] = Add(pt, dir, shift);
                        } else {
                            stretched[k] = pt;
                        }
                    }
                    poly = stretched;
                }
                var kept = new List<PlanPoint>(poly.Length + 2);
                var a = poly[poly.Length - 1];
                for (int k = 0; k < poly.Length; k++) {
                    var b = poly[k];
                    double da = Distance(a), db = Distance(b);
                    if (da * db < 0 && Math.Abs(da) > 1e-8 && Math.Abs(db) > 1e-8) {
                        double t = da / (da - db);
                        kept.Add(new PlanPoint(a.X + (b.X - a.X) * t, a.Y + (b.Y - a.Y) * t));
                    }
                    if (db <= 1e-8) kept.Add(b);
                    a = b;
                }
                if (StationBlockPlans.PolygonArea(kept) > 1e-7) {
                    paths.Add(StationBlockPlans.RelativeFlat(c.X, c.Y, kept.ToArray()));
                }
            }
            var copy = c.Clone();
            if (copy.Plan == null) copy.Plan = (double[])StationBlockPlans.UnitSquare.Clone();
            copy.Patches = paths.ToArray();
            return copy;
        }

        sealed class Joint {
            public PlanPoint Point;
            public PlanPoint Plane;
            public double Score;
            public StationCellPlanDraft Tip;
            public PlanPoint Away;
            public int StepU;
            public int StepV;
            public bool HasStep;
        }

        static readonly (int U, int V)[] OrthoAxes = { (1, 0), (0, 1) };
        static readonly (int U, int V)[] Neigh4 = { (1, 0), (-1, 0), (0, 1), (0, -1) };

        static Joint FindJoint(StationCellPlanDraft end, PlanPoint dir, Dictionary<StationCellKey, StationCellPlanDraft> walls) {
            var p = Centre(end);
            Joint best = null;
            for (int i = -3; i <= 3; i++) {
                for (int j = -3; j <= 3; j++) {
                    if (!walls.TryGetValue(new StationCellKey(end.X + i, end.Y + j, end.Z), out var c)) continue;
                    if (c.HasPatches || c.Axis == end.Axis) continue;
                    int a = c.Axis;
                    var q = Centre(c);
                    StationCellPlanDraft Neighbour(int u, int v) {
                        StationBlockAxis.AxisStep(c.X, c.Y, end.Z, a, u, v, out int nx, out int ny);
                        if (walls.TryGetValue(new StationCellKey(nx, ny, end.Z), out var other) && other.Axis == a) return other;
                        return null;
                    }
                    for (int ai = 0; ai < OrthoAxes.Length; ai++) {
                        int u = OrthoAxes[ai].U, v = OrthoAxes[ai].V;
                        var plus = Neighbour(u, v);
                        var minus = Neighbour(-u, -v);
                        var next = plus ?? minus;
                        if (next == null) continue;
                        var w = Add(Centre(next), q, -1.0);
                        var plane = Normal(w);
                        if (Dot(plane, dir) < 0) plane = new PlanPoint(-plane.X, -plane.Y);
                        double approach = Dot(dir, plane);
                        if (approach < 1e-6) continue;
                        double t = Dot(Add(q, p, -1.0), plane) / approach;
                        var intersection = Add(p, dir, t);
                        double along = Dot(Add(intersection, q, -1.0), w);
                        if (plus != null && minus != null) {
                            double distance = t - 0.5 / approach;
                            if (Math.Abs(along) > 0.501 || (distance < -1.4 && Math.Abs(t) > 0.75) || distance > 1.25) continue;
                            if (approach < 0.24 && distance > 0) continue;
                            double score = Math.Abs(distance - 0.5);
                            if (best == null || (best.Tip == null && score < best.Score)) {
                                best = new Joint { Point = Add(p, dir, distance), Plane = plane, Score = score, Away = w };
                            }
                        } else if (c.HasTag("wall") && Neighbour(v, u) == null && Neighbour(-v, -u) == null) {
                            if (Math.Abs(along + 0.5) > 1.5 || Math.Abs(t - 0.5) > 1.25 || Dot(w, dir) < -0.82) continue;
                            double score = Math.Sqrt((along + 0.5) * (along + 0.5) + (t - 0.5) * (t - 0.5));
                            if (best == null || best.Tip == null || score < best.Score) {
                                best = new Joint {
                                    Point = intersection,
                                    Plane = Add(dir, w, 1.0),
                                    Score = score,
                                    Tip = c,
                                    Away = w,
                                    StepU = plus != null ? u : -u,
                                    StepV = plus != null ? v : -v,
                                    HasStep = true,
                                };
                            }
                        }
                    }
                }
            }
            return best;
        }

        /// <summary>
        /// Compute the full-storey wall run coordinates for a set of base coordinates,
        /// mirroring <c>storeyWallRun</c> in <c>Walls.ts</c>.
        /// </summary>
        public static List<StationCellKey> StoreyWallRun(
            IReadOnlyList<StationCellKey> bases, int levelBase, int storeyHeight, IReadOnlyList<StationFloorDef> floors) {
            var outList = new List<StationCellKey>();
            var seen = new HashSet<StationCellKey>();
            if (bases == null) return outList;
            for (int i = 0; i < bases.Count; i++) {
                var b = bases[i];
                int band = StationFloors.Band(b.Z, floors, levelBase, storeyHeight);
                int top = StationFloors.BandTop(b.Z, floors, levelBase, storeyHeight);
                for (int z = b.Z; z < top; z++) {
                    var k = new StationCellKey(b.X, b.Y, z);
                    if (seen.Add(k)) outList.Add(k);
                }
            }
            return outList;
        }

        /// <summary>
        /// Plan a `(G)` manual wall stroke at `axis` (`0..89°`) against `index`, returning
        /// the exact detached patch, preview tiles, and hidden/replaced existing keys.
        /// </summary>
        public static StationManualWallResult Plan(
            StationIndex index,
            StationCellEditWorld world,
            IReadOnlyList<StationCellKey> bases,
            int axis,
            int height = 0) {
            var res = new StationManualWallResult();
            if (index?.Document == null || bases == null || bases.Count == 0) return res;
            int normAxis = StationBlockAxis.AxisDegrees(axis);
            var doc = index.Document;
            var stroke = height > 0
                ? StationCellPlanner.WallRun(bases, height)
                : StoreyWallRun(bases, doc.LevelBase, doc.StoreyHeight, doc.Floors);
            if (stroke.Count == 0) return res;

            bool anyExistingPlan = index.PlanIndex != null && index.PlanIndex.HasPlans;
            var check = StationCellPlanner.CheckBlockCells(world ?? StationCellEditWorld.Build(index), stroke, normAxis);
            if (check.Accepted.Count == 0) return res;

            if (normAxis == 0 && !anyExistingPlan) {
                for (int i = 0; i < check.Accepted.Count; i++) {
                    var k = check.Accepted[i];
                    res.Patch.Add(StationCellWrite.Set(k, false, "wall"));
                    res.Tiles.Add(StationCellPlanDraft.Oriented(k.X, k.Y, k.Z, 0, "wall"));
                }
                res.Changed = check.Accepted.Count;
                return res;
            }

            var walls = new Dictionary<StationCellKey, StationCellPlanDraft>();
            var cells = doc.Cells;
            var zBounds = new Dictionary<int, (int X0, int X1, int Y0, int Y1)>();
            for (int i = 0; i < stroke.Count; i++) {
                var s = stroke[i];
                if (!zBounds.TryGetValue(s.Z, out var b)) {
                    zBounds[s.Z] = (s.X - 10, s.X + 10, s.Y - 10, s.Y + 10);
                } else {
                    zBounds[s.Z] = (
                        Math.Min(b.X0, s.X - 10), Math.Max(b.X1, s.X + 10),
                        Math.Min(b.Y0, s.Y - 10), Math.Max(b.Y1, s.Y + 10));
                }
            }
            long probeArea = 0;
            foreach (var b in zBounds.Values) probeArea += (long)(b.X1 - b.X0 + 1) * (b.Y1 - b.Y0 + 1);
            if (probeArea < cells.Count) {
                foreach (var kv in zBounds) {
                    int z = kv.Key;
                    var b = kv.Value;
                    for (int x = b.X0; x <= b.X1; x++) {
                        for (int y = b.Y0; y <= b.Y1; y++) {
                            var c = index.GetCell(x, y, z);
                            if (IsFullWall(c)) walls[c.Key] = StationCellPlanDraft.FromRecord(c);
                        }
                    }
                }
            } else {
                for (int i = 0; i < cells.Count; i++) {
                    var c = cells[i];
                    if (c == null || !zBounds.TryGetValue(c.Z, out var b)) continue;
                    if (c.X < b.X0 || c.X > b.X1 || c.Y < b.Y0 || c.Y > b.Y1) continue;
                    if (IsFullWall(c)) walls[c.Key] = StationCellPlanDraft.FromRecord(c);
                }
            }

            var fresh = new Dictionary<StationCellKey, StationCellPlanDraft>();
            for (int i = 0; i < check.Accepted.Count; i++) {
                var k = check.Accepted[i];
                fresh[k] = StationCellPlanDraft.Oriented(k.X, k.Y, k.Z, normAxis, "wall");
            }

            var records = new Dictionary<StationCellKey, StationCellPlanDraft>();
            var rows = new Dictionary<int, List<StationCellPlanDraft>>();
            for (int i = 0; i < stroke.Count; i++) {
                var p = stroke[i];
                if (!fresh.TryGetValue(p, out var tile)) tile = StationCellPlanDraft.Oriented(p.X, p.Y, p.Z, normAxis, "wall");
                records[p] = tile;
                if (!rows.TryGetValue(p.Z, out var row)) rows[p.Z] = row = new List<StationCellPlanDraft>();
                row.Add(tile);
            }

            var changed = new Dictionary<StationCellKey, StationCellPlanDraft>();
            foreach (var row in rows.Values) {
                bool hasFresh = false;
                for (int i = 0; i < row.Count; i++) if (fresh.ContainsKey(row[i].Key)) { hasFresh = true; break; }
                if (!hasFresh) continue;

                var runs = new List<List<StationCellPlanDraft>>(2);
                if (row.Count > 1) {
                    runs.Add(row);
                    var rev = new List<StationCellPlanDraft>(row);
                    rev.Reverse();
                    runs.Add(rev);
                } else {
                    var c = row[0];
                    var adjacent = new List<StationCellPlanDraft>(2);
                    for (int ni = 0; ni < Neigh4.Length; ni++) {
                        StationBlockAxis.AxisStep(c.X, c.Y, c.Z, normAxis, Neigh4[ni].U, Neigh4[ni].V, out int nx, out int ny);
                        if (walls.TryGetValue(new StationCellKey(nx, ny, c.Z), out var other) && other.Axis == normAxis) {
                            adjacent.Add(other);
                        }
                    }
                    if (adjacent.Count == 1) runs.Add(new List<StationCellPlanDraft> { c, adjacent[0] });
                }

                for (int ri = 0; ri < runs.Count; ri++) {
                    var run = runs[ri];
                    int firstFree = -1;
                    for (int i = 0; i < run.Count; i++) {
                        if (fresh.ContainsKey(run[i].Key)) { firstFree = i; break; }
                    }
                    if (firstFree < 0) continue;
                    bool gapBefore = false;
                    for (int i = 0; i < firstFree; i++) {
                        if (!walls.ContainsKey(run[i].Key)) { gapBefore = true; break; }
                    }
                    if (gapBefore) continue;

                    var dir = Add(Centre(run[0]), Centre(run[1]), -1.0);
                    var joint = FindJoint(run[0], dir, walls);
                    if (joint == null) continue;

                    for (int i = 0; i < run.Count; i++) {
                        var k = run[i].Key;
                        if (!records.TryGetValue(k, out var tile)) break;
                        var fitted = Cut(tile, dir, joint.Point, joint.Plane, i == 0);
                        if (ReferenceEquals(fitted, tile)) break;
                        records[k] = fitted;
                        if (fresh.ContainsKey(k)) fresh[k] = fitted;
                    }

                    if (joint.Tip != null && joint.HasStep) {
                        var outward = new PlanPoint(-joint.Away.X, -joint.Away.Y);
                        var n = new PlanPoint(-joint.Plane.X, -joint.Plane.Y);
                        for (int stepIdx = 0; stepIdx < 4; stepIdx++) {
                            StationBlockAxis.AxisStep(
                                joint.Tip.X, joint.Tip.Y, joint.Tip.Z, joint.Tip.Axis,
                                stepIdx * joint.StepU, stepIdx * joint.StepV,
                                out int ox, out int oy);
                            var ok = new StationCellKey(ox, oy, joint.Tip.Z);
                            if (!walls.TryGetValue(ok, out var old) || old.HasPatches || old.Axis != joint.Tip.Axis) break;
                            var fitted = Cut(old, outward, joint.Point, n, stepIdx == 0);
                            if (ReferenceEquals(fitted, old)) break;
                            changed[ok] = fitted;
                        }
                    }
                }
            }

            // A mitre may cut away the entire old tip. Reuse its freed address so deleting
            // the adjacent new column cannot also erase this one.
            var promotedKeys = new List<StationCellKey>();
            foreach (var pair in changed) {
                var old = pair.Value;
                if (old.Patches != null && old.Patches.Length == 0 &&
                    records.TryGetValue(pair.Key, out var part) &&
                    (part.Patches == null || part.Patches.Length != 0)) {
                    var promoted = part.Clone();
                    promoted.Tags = new[] { "wall" };
                    fresh[pair.Key] = promoted;
                    promotedKeys.Add(pair.Key);
                }
            }

            var freshList = new List<StationCellPlanDraft>(fresh.Values);
            StationCellPlans.JoinBlockPlans(cells, freshList, stroke, normAxis, records, changed, index);

            bool anySurvivingFresh = false;
            for (int i = 0; i < freshList.Count; i++) {
                if (freshList[i].Patches == null || freshList[i].Patches.Length != 0) {
                    anySurvivingFresh = true;
                    break;
                }
            }
            if (!anySurvivingFresh) return res;

            // Emit modified/removed existing tips first, then fresh cells.
            foreach (var pair in changed) {
                var k = pair.Key;
                if (fresh.ContainsKey(k)) {
                    res.Hidden.Add(k);
                    continue;
                }
                var draft = pair.Value;
                res.Hidden.Add(k);
                if (draft.Patches != null && draft.Patches.Length == 0) {
                    res.Patch.Add(StationCellWrite.Drop(k));
                } else {
                    res.Patch.Add(StationCellWrite.PatchPlan(k, draft.Axis, draft.Plan, draft.PlanUv, draft.Patches, draft.HasPatches));
                    res.Tiles.Add(draft);
                }
            }

            for (int i = 0; i < freshList.Count; i++) {
                var draft = freshList[i];
                if (draft.Patches != null && draft.Patches.Length == 0) continue;
                var w = StationCellWrite.SetOriented(
                    draft.Key, draft.Axis, draft.Plan, draft.PlanUv, draft.Patches, draft.HasPatches, draft.Tags);
                res.Patch.Add(w);
                res.Tiles.Add(draft);
                res.Changed++;
            }
            return res;
        }
    }
}

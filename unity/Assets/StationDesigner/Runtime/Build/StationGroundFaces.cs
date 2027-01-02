using System;
using System.Collections.Generic;
using Metro.Sim;

namespace Metro.Build {
    /// <summary>One derived oriented tile on the <c>top</c> or <c>bottom</c> face of <c>z = 0</c> ground.</summary>
    public sealed class StationGroundFaceTile {
        public readonly string Face;
        public readonly int Axis;
        public readonly int X;
        public readonly int Y;
        public readonly double[] Plan;
        public readonly double[] PlanUv;
        public readonly PlanPoint[][] Polys;
        public readonly double[][] Patches;
        public readonly double X0, Y0, X1, Y1;
        public readonly double Cx, Cy;
        public readonly StationGroundFaceKey Key;

        public StationGroundFaceTile(
            string face, int axis, int x, int y,
            double[] plan, double[] planUv, PlanPoint[][] polys, double[][] patches,
            double x0, double y0, double x1, double y1, double cx, double cy) {
            Face = face;
            Axis = axis;
            X = x;
            Y = y;
            Plan = plan;
            PlanUv = planUv;
            Polys = polys;
            Patches = patches;
            X0 = x0; Y0 = y0; X1 = x1; Y1 = y1;
            Cx = cx; Cy = cy;
            Key = new StationGroundFaceKey(face, axis, x, y);
        }

        public bool IsTop => string.Equals(Face, StationFinishFace.Top, StringComparison.Ordinal);
    }

    /// <summary>Spatial index over derived oriented ground-face tiles for one face (<c>top</c> or <c>bottom</c>).</summary>
    public sealed class StationGroundFaceLayer {
        public const int ChunkSize = 16;

        public readonly string Face;
        public readonly StationGroundFaceTile[] Tiles;
        public readonly Dictionary<StationGroundFaceKey, StationGroundFaceTile> ByKey;
        public readonly Dictionary<(int X, int Y), List<StationGroundFaceTile>> Buckets;
        public readonly HashSet<(int Cx, int Cy)> Chunks;
        public readonly Dictionary<(int Cx, int Cy), List<StationGroundFaceTile>> TilesByChunk;

        public StationGroundFaceLayer(
            string face,
            StationGroundFaceTile[] tiles,
            Dictionary<StationGroundFaceKey, StationGroundFaceTile> byKey,
            Dictionary<(int X, int Y), List<StationGroundFaceTile>> buckets,
            HashSet<(int Cx, int Cy)> chunks,
            Dictionary<(int Cx, int Cy), List<StationGroundFaceTile>> tilesByChunk) {
            Face = face;
            Tiles = tiles;
            ByKey = byKey;
            Buckets = buckets;
            Chunks = chunks;
            TilesByChunk = tilesByChunk;
        }

        public bool HasTileNear(int bx, int by) => Buckets.ContainsKey((bx, by));

        public List<StationGroundFaceTile> TilesInBox(double x0, double y0, double x1, double y1) {
            int bx0 = (int)Math.Floor(x0 - 0.05), bx1 = (int)Math.Floor(x1 + 0.05);
            int by0 = (int)Math.Floor(y0 - 0.05), by1 = (int)Math.Floor(y1 + 0.05);
            var outList = new List<StationGroundFaceTile>();
            HashSet<StationGroundFaceKey> seen = null;
            for (int bx = bx0; bx <= bx1; bx++) {
                for (int by = by0; by <= by1; by++) {
                    if (!Buckets.TryGetValue((bx, by), out var list)) continue;
                    for (int i = 0; i < list.Count; i++) {
                        var t = list[i];
                        if (t.X1 < x0 - 0.05 || t.X0 > x1 + 0.05 || t.Y1 < y0 - 0.05 || t.Y0 > y1 + 0.05) continue;
                        if (seen == null) {
                            if (outList.Count == 0) { outList.Add(t); continue; }
                            if (outList.Count == 1 && outList[0].Key == t.Key) continue;
                            seen = new HashSet<StationGroundFaceKey> { outList[0].Key };
                        }
                        if (!seen.Add(t.Key)) continue;
                        outList.Add(t);
                    }
                }
            }
            return outList;
        }

        public StationGroundFaceTile TileAtWorld(double wx, double wy, double tol = 1e-4) {
            int bx = (int)Math.Floor(wx), by = (int)Math.Floor(wy);
            if (!Buckets.TryGetValue((bx, by), out var list)) return null;
            for (int i = 0; i < list.Count; i++) {
                var tile = list[i];
                if (wx < tile.X0 - tol || wx > tile.X1 + tol || wy < tile.Y0 - tol || wy > tile.Y1 + tol) continue;
                for (int p = 0; p < tile.Polys.Length; p++) {
                    if (StationBlockPlans.PointInPolygon(wx, wy, tile.Polys[p], tol)) return tile;
                }
            }
            return null;
        }
    }

    /// <summary>Derived oriented <c>top</c> and <c>bottom</c> face tilings for the native 0° <c>z = 0</c> ground plane.</summary>
    public sealed class StationGroundFaceField {
        public readonly StationGroundFaceLayer Top;
        public readonly StationGroundFaceLayer Bottom;
        public readonly int BelowMinZ;
        public readonly int AboveMaxZ;
        public readonly int WinX0, WinY0, WinX1, WinY1;

        public bool HasAny => Top != null || Bottom != null;

        public StationGroundFaceField(
            StationGroundFaceLayer top,
            StationGroundFaceLayer bottom,
            int belowMinZ,
            int aboveMaxZ,
            int winX0, int winY0, int winX1, int winY1) {
            Top = top;
            Bottom = bottom;
            BelowMinZ = belowMinZ;
            AboveMaxZ = aboveMaxZ;
            WinX0 = winX0; WinY0 = winY0; WinX1 = winX1; WinY1 = winY1;
        }

        public StationGroundFaceLayer LayerFor(string face) {
            if (string.Equals(face, StationFinishFace.Top, StringComparison.Ordinal)) return Top;
            if (string.Equals(face, StationFinishFace.Bottom, StringComparison.Ordinal)) return Bottom;
            return null;
        }
    }

    /// <summary>
    /// Exact C# port of <c>game/src/sim/groundFaces.ts</c>. Derives independent oriented
    /// <c>bottom</c> (0 m ceiling following rotated grids below) and <c>top</c> (0 m surface
    /// following rotated grids above) tilings while keeping <c>z = 0</c> blocks native 0°.
    /// </summary>
    public static class StationGroundFaces {
        public const int GroundZ = 0;
        const int MaxEnclosureGrid = 1_000_000;

        static int FloorDiv(int value, int divisor) {
            int q = value / divisor;
            int r = value % divisor;
            return r < 0 ? q - 1 : q;
        }

        static long PackUV(int u, int v) => ((long)(u + 4096) << 14) | (uint)(v + 4096);

        public static void NeighborCoord(int axis, int x, int y, int du, int dv, out int nx, out int ny) =>
            StationBlockAxis.AxisStep(x, y, GroundZ, axis, du, dv, out nx, out ny);

        public static string DefaultFinishFor(string face) =>
            StationFinishIds.DefaultMaterial;

        public static string ResolveFinish(StationIndex index, StationGroundFaceTile tile) {
            if (tile == null) return StationFinishIds.DefaultMaterial;
            if (index != null && index.TryGetGroundFaceFinish(tile.Key, out var explicitFin) && !string.IsNullOrEmpty(explicitFin)) {
                return explicitFin;
            }
            if (index != null) {
                var cell = index.GetCell((int)Math.Floor(tile.Cx), (int)Math.Floor(tile.Cy), GroundZ);
                if (cell != null && cell.IsSolid) {
                    var legacy = cell.FinishOf(tile.Face);
                    if (!string.IsNullOrEmpty(legacy)) return legacy;
                }
            }
            return DefaultFinishFor(tile.Face);
        }

        public static string ResolveFinish(StationIndex index, StationGroundFaceKey key) {
            if (!key.IsValid) return DefaultFinishFor(key.Face);
            if (index != null && index.TryGetGroundFaceFinish(key, out var explicitFin) && !string.IsNullOrEmpty(explicitFin)) {
                return explicitFin;
            }
            var tile = index?.GroundFaceField?.LayerFor(key.Face)?.ByKey.TryGetValue(key, out var found) == true ? found : null;
            if (tile != null) return ResolveFinish(index, tile);
            return DefaultFinishFor(key.Face);
        }

        /// <summary>
        /// True when <paramref name="delta"/> cannot change the derived <see cref="StationGroundFaceField"/>
        /// between <paramref name="previous"/> and <paramref name="next"/>, allowing O(1) cache carry-over.
        /// </summary>
        internal static bool CanReuseAcrossDelta(StationIndex previous, StationIndex next, StationIndexDelta delta) {
            if (previous == null || next == null || delta == null) return false;
            if (delta.RemovedCells.Count == 0 && delta.ChangedCells.Count == 0 &&
                delta.RemovedModules.Count == 0 && delta.ChangedModules.Count == 0) {
                return true;
            }

            int belowMinZ = StationFloors.Band(GroundZ - 1, next.Floors, next.LevelBase, next.StoreyHeight);
            int aboveMaxZ = Math.Max(GroundZ + 1,
                StationFloors.Band(GroundZ, next.Floors, next.LevelBase, next.StoreyHeight) +
                StationFloors.BandHeight(GroundZ, next.Floors, next.LevelBase, next.StoreyHeight));

            previous.GetPaddedGroundWindow(StationIndex.DefaultGroundMargin, out int px0, out int py0, out int px1, out int py1);
            next.GetPaddedGroundWindow(StationIndex.DefaultGroundMargin, out int nx0, out int ny0, out int nx1, out int ny1);
            if (px0 != nx0 || py0 != ny0 || px1 != nx1 || py1 != ny1) return false;

            // Any module change touching ground carving, rotated roofs/doors/glass, or rotated vertical circulation invalidates.
            bool ModuleAffectsGroundFaces(StationModuleRecord m) {
                if (m == null) return false;
                string type = m.Type;
                if (string.Equals(type, "track", StringComparison.Ordinal) ||
                    string.Equals(type, "exit", StringComparison.Ordinal) ||
                    string.Equals(type, "stair", StringComparison.Ordinal) ||
                    string.Equals(type, "escalator", StringComparison.Ordinal) ||
                    string.Equals(type, "walkway", StringComparison.Ordinal) ||
                    string.Equals(type, "lift", StringComparison.Ordinal)) {
                    return true;
                }
                if (m.EffectiveAxisDegrees > 0) {
                    if (string.Equals(type, "roof", StringComparison.Ordinal) && m.Z >= GroundZ && m.Z <= aboveMaxZ) return true;
                    if ((string.Equals(type, "door", StringComparison.Ordinal) || string.Equals(type, "glass", StringComparison.Ordinal)) && m.Z == GroundZ) return true;
                }
                return false;
            }
            for (int i = 0; i < delta.RemovedModules.Count; i++) {
                if (ModuleAffectsGroundFaces(previous.GetModule(delta.RemovedModules[i]))) return false;
            }
            for (int i = 0; i < delta.ChangedModules.Count; i++) {
                var cur = delta.ChangedModules[i];
                if (ModuleAffectsGroundFaces(cur) || ModuleAffectsGroundFaces(previous.GetModule(cur.Id))) return false;
            }

            if (delta.RemovedCells.Count + delta.ChangedCells.Count > 128) return false;

            var changedFootprints = new List<StationCellRecord>();
            bool SameGeometry(StationCellRecord a, StationCellRecord b) {
                if (a == null || b == null) return false;
                if (a.IsSolid != b.IsSolid || a.Axis != b.Axis) return false;
                if (!SameDoubleArray(a.Plan, b.Plan)) return false;
                if (!SamePatches(a.Patches, b.Patches)) return false;
                return StationCellRules.ShapeOf(a.Tags).Equals(StationCellRules.ShapeOf(b.Tags));
            }

            for (int i = 0; i < delta.RemovedCells.Count; i++) {
                var key = delta.RemovedCells[i];
                var old = previous.GetCell(key);
                if (old == null) continue;
                if (key.Z == GroundZ) return false;
                if (key.Z < belowMinZ || key.Z > aboveMaxZ) continue;
                if (!old.IsSolid) continue;
                changedFootprints.Add(old);
            }
            for (int i = 0; i < delta.ChangedCells.Count; i++) {
                var cur = delta.ChangedCells[i];
                if (cur == null) continue;
                var old = previous.GetCell(cur.Key);
                if (cur.Z == GroundZ) {
                    if (old != null && old.IsSolid && cur.IsSolid && !old.HasPlan && !cur.HasPlan &&
                        StationCellRules.ShapeOf(old.Tags).IsFull && StationCellRules.ShapeOf(cur.Tags).IsFull) {
                        continue;
                    }
                    return false;
                }
                if (cur.Z < belowMinZ || cur.Z > aboveMaxZ) continue;
                if (old != null && SameGeometry(old, cur)) continue;
                if (old != null && old.IsSolid) changedFootprints.Add(old);
                if (cur.IsSolid) changedFootprints.Add(cur);
            }

            if (changedFootprints.Count == 0) return true;

            // Only reuse when every changed cell in [belowMinZ, aboveMaxZ] is an unpatched rotated cell
            // that is already shadowed at the exact same (x, y, axis, plan) by another solid cell in the
            // same half-space AND has no other-axis cell overlapping its 2D bounding box in that half-space.
            var planIdx = next.PlanIndex;
            for (int i = 0; i < changedFootprints.Count; i++) {
                var c = changedFootprints[i];
                if (c.Axis == 0 || !c.HasPlan || c.HasPatches) return false;
                bool isBelow = c.Z < GroundZ;
                int zLo = isBelow ? belowMinZ : GroundZ + 1;
                int zHi = isBelow ? GroundZ - 1 : aboveMaxZ;
                bool hasTwin = false;
                for (int z = zLo; z <= zHi; z++) {
                    if (z == c.Z) continue;
                    var existing = next.GetCell(c.X, c.Y, z);
                    if (existing != null && existing.IsSolid && !existing.HasPatches &&
                        existing.Axis == c.Axis && SameDoubleArray(existing.Plan, c.Plan)) {
                        hasTwin = true;
                        break;
                    }
                }
                if (!hasTwin) return false;
                var poly = StationBlockPlans.AbsolutePolygon(c.X, c.Y, c.Plan);
                StationBlockPlans.PolygonBounds(poly, out double x0, out double y0, out double x1, out double y1);
                int bx0 = (int)Math.Floor(x0 - 0.1), bx1 = (int)Math.Floor(x1 + 0.1);
                int by0 = (int)Math.Floor(y0 - 0.1), by1 = (int)Math.Floor(y1 + 0.1);
                for (int z = zLo; z <= zHi; z++) {
                    if (planIdx != null) {
                        var nearPlans = planIdx.EntriesInBox(x0 - 0.1, y0 - 0.1, x1 + 0.1, y1 + 0.1, z);
                        for (int k = 0; k < nearPlans.Count; k++) {
                            if (nearPlans[k].Cell.Axis != c.Axis) return false;
                        }
                    }
                    for (int bx = bx0; bx <= bx1; bx++) {
                        for (int by = by0; by <= by1; by++) {
                            var o = next.GetCell(bx, by, z);
                            if (o != null && o.IsSolid && o.Axis == 0) return false;
                        }
                    }
                }
            }
            return true;
        }

        static bool SameDoubleArray(double[] a, double[] b) {
            if (ReferenceEquals(a, b)) return true;
            if (a == null || b == null || a.Length != b.Length) return false;
            for (int i = 0; i < a.Length; i++) if (Math.Abs(a[i] - b[i]) > 1e-6) return false;
            return true;
        }

        static bool SamePatches(double[][] a, double[][] b) {
            if (ReferenceEquals(a, b)) return true;
            if (a == null || b == null || a.Length != b.Length) return false;
            for (int i = 0; i < a.Length; i++) if (!SameDoubleArray(a[i], b[i])) return false;
            return true;
        }

        public static StationGroundFaceField Build(StationIndex index) {
            if (index?.Document == null) return null;

            int belowMinZ = StationFloors.Band(GroundZ - 1, index.Floors, index.LevelBase, index.StoreyHeight);
            int aboveMaxZ = Math.Max(
                GroundZ + 1,
                StationFloors.Band(GroundZ, index.Floors, index.LevelBase, index.StoreyHeight) +
                StationFloors.BandHeight(GroundZ, index.Floors, index.LevelBase, index.StoreyHeight));

            var planIdx = index.PlanIndex;
            bool hasRotatedBelow = false;
            bool hasRotatedAbove = false;
            if (planIdx != null) {
                for (int z = belowMinZ; z <= GroundZ - 1; z++) {
                    if (planIdx.HasPlanOnLevel(z)) { hasRotatedBelow = true; break; }
                }
                for (int z = GroundZ + 1; z <= aboveMaxZ; z++) {
                    if (planIdx.HasPlanOnLevel(z)) { hasRotatedAbove = true; break; }
                }
            }

            var modules = index.Document.Modules;
            bool hasRotatedRoof = false;
            if (!hasRotatedAbove) {
                var roofs = index.ModulesOfType("roof");
                for (int i = 0; i < roofs.Count; i++) {
                    var m = roofs[i];
                    if (m != null && m.Z >= GroundZ && m.Z <= aboveMaxZ && m.EffectiveAxisDegrees > 0) {
                        hasRotatedRoof = true;
                        break;
                    }
                }
            }

            if (!hasRotatedBelow && !hasRotatedAbove && !hasRotatedRoof) return null;

            index.GetPaddedGroundWindow(StationIndex.DefaultGroundMargin, out int wx0, out int wy0, out int wx1, out int wy1);

            // Plain 0° ground plane coverage G_0 at z = 0.
            var nonPlainZero = new HashSet<(int X, int Y)>();
            var gradeCutterPolys = CollectAngledGradeTrackCuts(index.ModulesOfType("track"));

            var slopePatches = StationCellRules.SlopePatchesResolver?.Invoke(modules);
            if (slopePatches != null) {
                foreach (var kv in slopePatches) {
                    if (kv.Key.Z == GroundZ) nonPlainZero.Add((kv.Key.X, kv.Key.Y));
                }
            }

            var rampOpenings = StationCellRules.RampOpeningsAtLevelResolver?.Invoke(modules, GroundZ);
            if (rampOpenings != null) {
                foreach (var k in rampOpenings) nonPlainZero.Add((k.X, k.Y));
            } else {
                for (int i = 0; i < modules.Count; i++) {
                    var m = modules[i];
                    if (m == null) continue;
                    if (string.Equals(m.Type, "escalator", StringComparison.Ordinal) ||
                        string.Equals(m.Type, "walkway", StringComparison.Ordinal)) {
                        foreach (var pt in StationFootprints.EscalatorLandings(m)) {
                            if ((int)Math.Round(pt.Z) == GroundZ) nonPlainZero.Add(((int)Math.Floor(pt.X), (int)Math.Floor(pt.Y)));
                        }
                    }
                }
            }

            var tracks = index.ModulesOfType("track");
            for (int i = 0; i < tracks.Count; i++) {
                var m = tracks[i];
                if (m == null || !StationFootprints.TrackCutsGround(m, GroundZ)) continue;
                foreach (var pt in StationTunnelRules.Footprint(m)) {
                    nonPlainZero.Add(((int)Math.Round(pt.X), (int)Math.Round(pt.Y)));
                }
            }

            var exits = index.ModulesOfType("exit");
            for (int i = 0; i < exits.Count; i++) {
                var m = exits[i];
                if (m == null || m.Z != GroundZ || !StationExitSnapping.IsHeadHouse(m)) continue;
                foreach (var pt in StationFootprints.ExitOpeningCells(modules, m, GroundZ)) {
                    nonPlainZero.Add(((int)Math.Round(pt.X), (int)Math.Round(pt.Y)));
                }
            }

            var lifts = index.ModulesOfType("lift");
            for (int i = 0; i < lifts.Count; i++) {
                var m = lifts[i];
                if (m == null || !m.From.HasValue || !m.To.HasValue) continue;
                int lo = Math.Min((int)Math.Round(m.From.Value.Z), (int)Math.Round(m.To.Value.Z));
                int hi = Math.Max((int)Math.Round(m.From.Value.Z), (int)Math.Round(m.To.Value.Z));
                if (GroundZ > lo && GroundZ <= hi) {
                    foreach (var pt in StationFootprints.LiftFootprint(m)) {
                        nonPlainZero.Add(((int)Math.Round(pt.X), (int)Math.Round(pt.Y)));
                    }
                }
            }

            var stairs = index.ModulesOfType("stair");
            for (int i = 0; i < stairs.Count; i++) {
                var m = stairs[i];
                if (m == null) continue;
                foreach (var pt in StationRampRules.StairTurnCells(m)) {
                    if ((int)Math.Round(pt.Z) == GroundZ) nonPlainZero.Add(((int)Math.Round(pt.X), (int)Math.Round(pt.Y)));
                }
            }

            // Bucket cells in [belowMinZ, aboveMaxZ] once.
            var cellsByZ = new Dictionary<int, List<StationCellRecord>>();
            var cellPages = index.Document.CellPages;
            for (int p = 0; p < cellPages.PageCount; p++) {
                var page = cellPages.RawPage(p);
                for (int j = 0; j < page.Length; j++) {
                    var c = page[j];
                    if (c.Z == GroundZ) {
                        if (!c.IsSolid) {
                            nonPlainZero.Add((c.X, c.Y));
                            continue;
                        }
                        if (c.HasPlan) {
                            nonPlainZero.Add((c.X, c.Y));
                            var cPolys = StationCellPlans.CellWorldPolygons(c);
                            for (int k = 0; k < cPolys.Length; k++) gradeCutterPolys.Add(cPolys[k]);
                            continue;
                        }
                        if (c.Tags.Count > 0 && !StationCellRules.ShapeOf(c.Tags).IsFull) {
                            nonPlainZero.Add((c.X, c.Y));
                        }
                        continue;
                    }
                    if (!c.IsSolid || c.Z < belowMinZ || c.Z > aboveMaxZ) continue;
                    if (!cellsByZ.TryGetValue(c.Z, out var list)) cellsByZ[c.Z] = list = new List<StationCellRecord>();
                    list.Add(c);
                }
            }

            var gradeCutterBuckets = new Dictionary<(int X, int Y), List<PlanPoint[]>>();
            for (int i = 0; i < gradeCutterPolys.Count; i++) {
                var poly = gradeCutterPolys[i];
                StationBlockPlans.PolygonBounds(poly, out double cx0, out double cy0, out double cx1, out double cy1);
                int bx0 = (int)Math.Floor(cx0 - 0.05), bx1 = (int)Math.Floor(cx1 + 0.05);
                int by0 = (int)Math.Floor(cy0 - 0.05), by1 = (int)Math.Floor(cy1 + 0.05);
                for (int bx = bx0; bx <= bx1; bx++) {
                    for (int by = by0; by <= by1; by++) {
                        if (!gradeCutterBuckets.TryGetValue((bx, by), out var list)) gradeCutterBuckets[(bx, by)] = list = new List<PlanPoint[]>(2);
                        list.Add(poly);
                    }
                }
            }

            List<PlanPoint[]> ClipToPlainGround(List<PlanPoint[]> rawPolys) {
                double x0 = double.PositiveInfinity, y0 = double.PositiveInfinity;
                double x1 = double.NegativeInfinity, y1 = double.NegativeInfinity;
                for (int i = 0; i < rawPolys.Count; i++) {
                    StationBlockPlans.PolygonBounds(rawPolys[i], out double px0, out double py0, out double px1, out double py1);
                    if (px0 < x0) x0 = px0; if (py0 < y0) y0 = py0;
                    if (px1 > x1) x1 = px1; if (py1 > y1) y1 = py1;
                }
                int bx0 = (int)Math.Floor(x0), bx1 = (int)Math.Floor(x1);
                int by0 = (int)Math.Floor(y0), by1 = (int)Math.Floor(y1);
                bool allPlainInside = bx0 >= wx0 && bx1 <= wx1 && by0 >= wy0 && by1 <= wy1;
                List<PlanPoint[]> holeCutters = null;
                if (allPlainInside) {
                    for (int bx = bx0; bx <= bx1 && allPlainInside; bx++) {
                        for (int by = by0; by <= by1; by++) {
                            if (nonPlainZero.Contains((bx, by)) || gradeCutterBuckets.ContainsKey((bx, by))) {
                                allPlainInside = false;
                                break;
                            }
                        }
                    }
                }
                if (allPlainInside) return rawPolys;

                // Intersect with groundWindow [wx0, wx1+1] × [wy0, wy1+1] via SubtractConvex?
                // Even faster: clip against non-plain squares and grade cutters, plus outer window bounds!
                var cur = rawPolys;
                if (x0 < wx0 || x1 > wx1 + 1 || y0 < wy0 || y1 > wy1 + 1) {
                    var clippedWin = new List<PlanPoint[]>(cur.Count);
                    var winRect = new[] {
                        new PlanPoint(wx0, wy0), new PlanPoint(wx1 + 1, wy0),
                        new PlanPoint(wx1 + 1, wy1 + 1), new PlanPoint(wx0, wy1 + 1),
                    };
                    for (int i = 0; i < cur.Count; i++) {
                        StationBlockPlans.SubtractConvex(cur[i], winRect, clippedWin);
                    }
                    if (clippedWin.Count == 0) return clippedWin;
                    cur = clippedWin;
                }

                int cx0 = Math.Max(wx0, (int)Math.Floor(x0 - 0.05));
                int cx1 = Math.Min(wx1, (int)Math.Floor(x1 + 0.05));
                int cy0 = Math.Max(wy0, (int)Math.Floor(y0 - 0.05));
                int cy1 = Math.Min(wy1, (int)Math.Floor(y1 + 0.05));
                HashSet<PlanPoint[]> seenCutters = null;
                for (int bx = cx0; bx <= cx1; bx++) {
                    for (int by = cy0; by <= cy1; by++) {
                        if (nonPlainZero.Contains((bx, by))) {
                            holeCutters ??= new List<PlanPoint[]>(4);
                            holeCutters.Add(new[] {
                                new PlanPoint(bx, by), new PlanPoint(bx + 1, by),
                                new PlanPoint(bx + 1, by + 1), new PlanPoint(bx, by + 1),
                            });
                        }
                        if (gradeCutterBuckets.TryGetValue((bx, by), out var list)) {
                            holeCutters ??= new List<PlanPoint[]>(4);
                            seenCutters ??= new HashSet<PlanPoint[]>();
                            for (int k = 0; k < list.Count; k++) {
                                if (seenCutters.Add(list[k])) holeCutters.Add(list[k]);
                            }
                        }
                    }
                }
                if (holeCutters == null || holeCutters.Count == 0) return cur;
                return StationBlockPlans.SubtractPolygons(cur, holeCutters);
            }

            StationGroundFaceLayer BuildLayer(string face) {
                bool isBottom = string.Equals(face, StationFinishFace.Bottom, StringComparison.Ordinal);
                int zMin = isBottom ? belowMinZ : GroundZ + 1;
                int zMax = isBottom ? GroundZ - 1 : aboveMaxZ;
                CollectRotatedModuleFootprints(modules, face, zMin, zMax, out var modDirect, out var modBarrier);

                // Per-axis 2D buckets for pairwise disjointness across axes (including axis 0).
                var claimBuckets = new Dictionary<(int X, int Y), List<(int Axis, PlanPoint[] Poly)>>();
                void RecordClaim(int axis, IReadOnlyList<PlanPoint[]> polys) {
                    for (int i = 0; i < polys.Count; i++) {
                        var poly = polys[i];
                        StationBlockPlans.PolygonBounds(poly, out double cx0, out double cy0, out double cx1, out double cy1);
                        int bx0 = (int)Math.Floor(cx0 - 0.05), bx1 = (int)Math.Floor(cx1 + 0.05);
                        int by0 = (int)Math.Floor(cy0 - 0.05), by1 = (int)Math.Floor(cy1 + 0.05);
                        for (int bx = bx0; bx <= bx1; bx++) {
                            for (int by = by0; by <= by1; by++) {
                                if (!claimBuckets.TryGetValue((bx, by), out var list)) claimBuckets[(bx, by)] = list = new List<(int, PlanPoint[])>(4);
                                list.Add((axis, poly));
                            }
                        }
                    }
                }

                List<PlanPoint[]> SubtractOtherAxes(int axis, List<PlanPoint[]> polys) {
                    double x0 = double.PositiveInfinity, y0 = double.PositiveInfinity;
                    double x1 = double.NegativeInfinity, y1 = double.NegativeInfinity;
                    for (int i = 0; i < polys.Count; i++) {
                        StationBlockPlans.PolygonBounds(polys[i], out double px0, out double py0, out double px1, out double py1);
                        if (px0 < x0) x0 = px0; if (py0 < y0) y0 = py0;
                        if (px1 > x1) x1 = px1; if (py1 > y1) y1 = py1;
                    }
                    int bx0 = (int)Math.Floor(x0 - 0.05), bx1 = (int)Math.Floor(x1 + 0.05);
                    int by0 = (int)Math.Floor(y0 - 0.05), by1 = (int)Math.Floor(y1 + 0.05);
                    List<PlanPoint[]> cutters = null;
                    HashSet<PlanPoint[]> seenCut = null;
                    for (int bx = bx0; bx <= bx1; bx++) {
                        for (int by = by0; by <= by1; by++) {
                            if (!claimBuckets.TryGetValue((bx, by), out var list)) continue;
                            for (int k = 0; k < list.Count; k++) {
                                var item = list[k];
                                if (item.Axis == axis) continue;
                                cutters ??= new List<PlanPoint[]>(4);
                                seenCut ??= new HashSet<PlanPoint[]>();
                                if (seenCut.Add(item.Poly)) cutters.Add(item.Poly);
                            }
                        }
                    }
                    if (cutters == null || cutters.Count == 0) return polys;
                    return StationBlockPlans.SubtractPolygons(polys, cutters);
                }

                var acceptedKeys = new HashSet<StationGroundFaceKey>();
                var acceptedTiles = new List<StationGroundFaceTile>();
                var axisOccupiedUV = new Dictionary<int, (HashSet<long> Set, int U0, int U1, int V0, int V1)>();

                void MarkUV(int axis, int x, int y) {
                    var uv = StationBlockAxis.AxisAddress(axis, x, y, GroundZ, inverse: true);
                    long k = PackUV(uv.X, uv.Y);
                    if (!axisOccupiedUV.TryGetValue(axis, out var rec)) {
                        var set = new HashSet<long> { k };
                        axisOccupiedUV[axis] = (set, uv.X, uv.X, uv.Y, uv.Y);
                    } else {
                        rec.Set.Add(k);
                        int u0 = uv.X < rec.U0 ? uv.X : rec.U0;
                        int u1 = uv.X > rec.U1 ? uv.X : rec.U1;
                        int v0 = uv.Y < rec.V0 ? uv.Y : rec.V0;
                        int v1 = uv.Y > rec.V1 ? uv.Y : rec.V1;
                        axisOccupiedUV[axis] = (rec.Set, u0, u1, v0, v1);
                    }
                }

                void TryAcceptTile(int axis, int x, int y, double[] plan, List<PlanPoint[]> rawPolys, double[] planUv) {
                    var key = new StationGroundFaceKey(face, axis, x, y);
                    if (acceptedKeys.Contains(key)) return;
                    var clipped = ClipToPlainGround(rawPolys);
                    if (clipped.Count == 0) return;
                    var disjoint = SubtractOtherAxes(axis, clipped);
                    if (disjoint.Count == 0) return;
                    acceptedKeys.Add(key);
                    RecordClaim(axis, disjoint);

                    var polyArr = disjoint.ToArray();
                    double[][] patches = IsSameQuadAsPlan(x, y, plan, polyArr) ? null : ToRelativePatches(x, y, polyArr);
                    TilePolysBoundsCentroid(polyArr, out double tx0, out double ty0, out double tx1, out double ty1, out double cx, out double cy);
                    acceptedTiles.Add(new StationGroundFaceTile(
                        face, axis, x, y, plan, planUv, polyArr, patches, tx0, ty0, tx1, ty1, cx, cy));
                }

                // Walk z closest to z = 0 first.
                int zStart = isBottom ? GroundZ - 1 : GroundZ + 1;
                int zEnd = isBottom ? belowMinZ : aboveMaxZ;
                int zStep = isBottom ? -1 : 1;
                for (int z = zStart; isBottom ? z >= zEnd : z <= zEnd; z += zStep) {
                    if (!cellsByZ.TryGetValue(z, out var list) || list.Count == 0) continue;
                    Dictionary<int, List<StationCellRecord>> rotatedByAxis = null;
                    for (int i = 0; i < list.Count; i++) {
                        var c = list[i];
                        if (c.Axis == 0) {
                            RecordClaim(0, StationCellPlans.CellWorldPolygons(c));
                        } else if (c.HasPlan) {
                            MarkUV(c.Axis, c.X, c.Y);
                            rotatedByAxis ??= new Dictionary<int, List<StationCellRecord>>();
                            if (!rotatedByAxis.TryGetValue(c.Axis, out var rList)) rotatedByAxis[c.Axis] = rList = new List<StationCellRecord>();
                            rList.Add(c);
                        }
                    }
                    if (rotatedByAxis == null || rotatedByAxis.Count == 0) continue;
                    var axes = new List<int>(rotatedByAxis.Keys);
                    axes.Sort();
                    for (int ai = 0; ai < axes.Count; ai++) {
                        int axis = axes[ai];
                        var rList = rotatedByAxis[axis];
                        for (int i = 0; i < rList.Count; i++) {
                            var c = rList[i];
                            if (!c.HasPlan) continue;
                            var raw = new List<PlanPoint[]>();
                            if (c.HasPatches) {
                                for (int k = 0; k < c.Patches.Length; k++) {
                                    var p = StationBlockPlans.AbsolutePolygon(c.X, c.Y, c.Patches[k]);
                                    if (p.Length >= 3) raw.Add(p);
                                }
                            } else {
                                var p = StationBlockPlans.AbsolutePolygon(c.X, c.Y, c.Plan);
                                if (p.Length >= 3) raw.Add(p);
                            }
                            if (raw.Count > 0) TryAcceptTile(axis, c.X, c.Y, c.Plan, raw, c.PlanUv);
                        }
                    }
                }

                // Direct rotated module footprints & enclosure barriers.
                foreach (var kv in modDirect) {
                    int axis = kv.Key;
                    var coords = kv.Value;
                    for (int i = 0; i < coords.Count; i++) {
                        int x = coords[i].X, y = coords[i].Y;
                        MarkUV(axis, x, y);
                        var plan = StationBlockAxis.OrientedCellPlan(x, y, GroundZ, axis);
                        if (plan != null) {
                            var raw = new List<PlanPoint[]>(1) { StationBlockPlans.AbsolutePolygon(x, y, plan) };
                            TryAcceptTile(axis, x, y, plan, raw, null);
                        }
                    }
                }
                foreach (var kv in modBarrier) {
                    int axis = kv.Key;
                    var coords = kv.Value;
                    for (int i = 0; i < coords.Count; i++) MarkUV(axis, coords[i].X, coords[i].Y);
                }

                // 2D interior enclosure fill per rotated axis.
                if (axisOccupiedUV.Count > 0) {
                    var encAxes = new List<int>(axisOccupiedUV.Keys);
                    encAxes.Sort();
                    for (int ai = 0; ai < encAxes.Count; ai++) {
                        int axis = encAxes[ai];
                        var rec = axisOccupiedUV[axis];
                        var enclosed = FindEnclosedLocalTiles(rec.Set, rec.U0, rec.U1, rec.V0, rec.V1);
                        for (int i = 0; i < enclosed.Count; i++) {
                            var addr = StationBlockAxis.AxisAddress(axis, enclosed[i].U, enclosed[i].V, GroundZ, inverse: false);
                            var plan = StationBlockAxis.OrientedCellPlan(addr.X, addr.Y, GroundZ, axis);
                            if (plan != null) {
                                var raw = new List<PlanPoint[]>(1) { StationBlockPlans.AbsolutePolygon(addr.X, addr.Y, plan) };
                                TryAcceptTile(axis, addr.X, addr.Y, plan, raw, null);
                            }
                        }
                    }
                }

                return BuildLayerIndex(face, acceptedTiles);
            }

            var bottom = hasRotatedBelow ? BuildLayer(StationFinishFace.Bottom) : null;
            var top = (hasRotatedAbove || hasRotatedRoof) ? BuildLayer(StationFinishFace.Top) : null;
            if (bottom == null && top == null) return null;
            return new StationGroundFaceField(top, bottom, belowMinZ, aboveMaxZ, wx0, wy0, wx1, wy1);
        }

        static List<PlanPoint[]> CollectAngledGradeTrackCuts(IReadOnlyList<StationModuleRecord> tracks) {
            var cuts = new List<PlanPoint[]>();
            if (tracks == null) return cuts;
            for (int i = 0; i < tracks.Count; i++) {
                var m = tracks[i];
                if (m == null || m.Z != GroundZ) continue;
                var div = m.Facts != null ? m.Facts.Diversion : default;
                if (StationBlockAxis.IsInteger(m.EffectiveRotation) && !div.HasValue) continue;
                int d = Math.Max(1, m.Depth);
                double cy = (d - 1) * 0.5;
                if (!div.HasValue) {
                    PlanPoint Corner(double u, double v) {
                        StationBlockAxis.RailPoint(m.X, m.Y, m.EffectiveRotation, m.RailOffsetX, m.RailOffsetY, u, v, out double px, out double py);
                        return new PlanPoint(px + 0.5, py + 0.5);
                    }
                    cuts.Add(new[] {
                        Corner(-0.5, -0.5), Corner(m.Width - 0.5, -0.5),
                        Corner(m.Width - 0.5, d - 0.5), Corner(-0.5, d - 0.5),
                    });
                } else {
                    int steps = Math.Max(2, (int)Math.Ceiling(m.Width * 2.0));
                    PlanPoint Pt(int step, double side) {
                        double lx = (m.Width * (double)step) / steps - 0.5;
                        StationBlockAxis.TurnoutAt(m.Width, div, lx, out double shift, out double slope);
                        double off = (side * d) * 0.5 / Math.Sqrt(1.0 + slope * slope);
                        StationBlockAxis.RailPoint(m.X, m.Y, m.EffectiveRotation, m.RailOffsetX, m.RailOffsetY,
                            lx - off * slope, cy + shift + off, out double px, out double py);
                        return new PlanPoint(px + 0.5, py + 0.5);
                    }
                    for (int s = 0; s < steps; s++) {
                        cuts.Add(new[] { Pt(s, -1), Pt(s + 1, -1), Pt(s + 1, 1), Pt(s, 1) });
                    }
                }
            }
            return cuts;
        }

        static void CollectRotatedModuleFootprints(
            IReadOnlyList<StationModuleRecord> modules,
            string face,
            int zMin,
            int zMax,
            out Dictionary<int, List<(int X, int Y)>> directByAxis,
            out Dictionary<int, List<(int X, int Y)>> barrierByAxis) {
            directByAxis = new Dictionary<int, List<(int, int)>>();
            barrierByAxis = new Dictionary<int, List<(int, int)>>();
            bool isTop = string.Equals(face, StationFinishFace.Top, StringComparison.Ordinal);

            void Push(Dictionary<int, List<(int X, int Y)>> map, int axis, int x, int y) {
                if (!map.TryGetValue(axis, out var list)) map[axis] = list = new List<(int, int)>();
                list.Add((x, y));
            }

            for (int i = 0; i < modules.Count; i++) {
                var m = modules[i];
                if (m == null) continue;
                int axis = m.EffectiveAxisDegrees;
                if (axis <= 0) continue;

                if (isTop) {
                    if (string.Equals(m.Type, "roof", StringComparison.Ordinal) && m.Z >= GroundZ && m.Z <= zMax) {
                        int w = Math.Max(1, m.Width);
                        int d = Math.Max(1, m.Depth);
                        int rot = StationBlockAxis.NormRot(m.Rotation);
                        for (int lx = 0; lx < w; lx++) {
                            for (int ly = 0; ly < d; ly++) {
                                StationBlockAxis.RotateLocal(rot, lx, ly, out double rx, out double ry);
                                StationBlockAxis.OrientedModuleCell(m.X, m.Y, axis, m.X + (int)Math.Round(rx), m.Y + (int)Math.Round(ry), GroundZ, out int ox, out int oy);
                                Push(directByAxis, axis, ox, oy);
                            }
                        }
                        continue;
                    }
                    bool isDoor = string.Equals(m.Type, "door", StringComparison.Ordinal) && m.Z == GroundZ;
                    bool isCurtain = string.Equals(m.Type, "glass", StringComparison.Ordinal) && m.Z == GroundZ &&
                        StationFootprints.GlassStandsOnFloor(m);
                    if (isDoor || isCurtain) {
                        int w = Math.Max(1, m.Width);
                        int rot = StationBlockAxis.NormRot(m.Rotation);
                        for (int lx = 0; lx < w; lx++) {
                            StationBlockAxis.RotateLocal(rot, lx, 0, out double rx, out double ry);
                            StationBlockAxis.OrientedModuleCell(m.X, m.Y, axis, m.X + (int)Math.Round(rx), m.Y + (int)Math.Round(ry), GroundZ, out int ox, out int oy);
                            Push(barrierByAxis, axis, ox, oy);
                        }
                    }
                    continue;
                }

                // bottom: rotated vertical circulation in [zMin, zMax]
                if ((string.Equals(m.Type, "escalator", StringComparison.Ordinal) ||
                     string.Equals(m.Type, "walkway", StringComparison.Ordinal) ||
                     string.Equals(m.Type, "stair", StringComparison.Ordinal)) &&
                    m.From.HasValue && m.To.HasValue) {
                    int fromZ = (int)Math.Floor(Math.Min(m.From.Value.Z, m.To.Value.Z));
                    int toZ = (int)Math.Ceiling(Math.Max(m.From.Value.Z, m.To.Value.Z));
                    if (toZ < zMin || fromZ > zMax) continue;
                    int lx0 = (int)Math.Floor(Math.Min(m.From.Value.X, m.To.Value.X));
                    int lx1 = (int)Math.Ceiling(Math.Max(m.From.Value.X, m.To.Value.X));
                    int ly0 = (int)Math.Floor(Math.Min(m.From.Value.Y, m.To.Value.Y));
                    int ly1 = (int)Math.Ceiling(Math.Max(m.From.Value.Y, m.To.Value.Y));
                    int width = Math.Max(1, (int)Math.Round(m.Config.Number("width", 1)));
                    int pad = Math.Max(1, (int)Math.Ceiling(width * 0.5));
                    if ((lx1 - lx0 + 2 * pad + 1) * (ly1 - ly0 + 2 * pad + 1) <= 512) {
                        for (int lx = lx0 - pad; lx <= lx1 + pad; lx++) {
                            for (int ly = ly0 - pad; ly <= ly1 + pad; ly++) {
                                StationBlockAxis.OrientedModuleCell(m.X, m.Y, axis, lx, ly, GroundZ, out int ox, out int oy);
                                Push(directByAxis, axis, ox, oy);
                            }
                        }
                    }
                    continue;
                }
                if (string.Equals(m.Type, "lift", StringComparison.Ordinal) && m.From.HasValue && m.To.HasValue) {
                    int fromZ = (int)Math.Floor(Math.Min(m.From.Value.Z, m.To.Value.Z));
                    int toZ = (int)Math.Ceiling(Math.Max(m.From.Value.Z, m.To.Value.Z));
                    if (toZ < zMin || fromZ > zMax) continue;
                    foreach (var pt in StationFootprints.LiftFootprint(m)) {
                        Push(directByAxis, axis, (int)Math.Round(pt.X), (int)Math.Round(pt.Y));
                    }
                }
            }
        }

        static List<(int U, int V)> FindEnclosedLocalTiles(HashSet<long> occupiedUV, int u0, int u1, int v0, int v1) {
            var enclosed = new List<(int U, int V)>();
            int spanU = u1 - u0 + 1;
            int spanV = v1 - v0 + 1;
            if (spanU < 3 || spanV < 3) return enclosed;
            int W = spanU + 2;
            int H = spanV + 2;
            if ((long)W * H > MaxEnclosureGrid) return enclosed;
            var grid = new byte[W * H];
            int offU = u0 - 1;
            int offV = v0 - 1;
            foreach (long key in occupiedUV) {
                int u = (int)(key >> 14) - 4096;
                int v = (int)(key & 0x3FFF) - 4096;
                int gu = u - offU;
                int gv = v - offV;
                if (gu >= 0 && gu < W && gv >= 0 && gv < H) grid[gv * W + gu] = 1;
            }
            var queue = new int[W * H];
            int head = 0, tail = 0;
            grid[0] = 2;
            queue[tail++] = 0;
            while (head < tail) {
                int idx = queue[head++];
                int gu = idx % W;
                int gv = idx / W;
                if (gu + 1 < W && grid[idx + 1] == 0) { grid[idx + 1] = 2; queue[tail++] = idx + 1; }
                if (gu > 0 && grid[idx - 1] == 0) { grid[idx - 1] = 2; queue[tail++] = idx - 1; }
                if (gv + 1 < H && grid[idx + W] == 0) { grid[idx + W] = 2; queue[tail++] = idx + W; }
                if (gv > 0 && grid[idx - W] == 0) { grid[idx - W] = 2; queue[tail++] = idx - W; }
            }
            for (int gv = 1; gv < H - 1; gv++) {
                int row = gv * W;
                for (int gu = 1; gu < W - 1; gu++) {
                    if (grid[row + gu] == 0) enclosed.Add((gu + offU, gv + offV));
                }
            }
            return enclosed;
        }

        static bool IsSameQuadAsPlan(int x, int y, double[] plan, PlanPoint[][] polys) {
            if (polys.Length != 1 || polys[0].Length != 4) return false;
            var poly = polys[0];
            for (int i = 0; i < 4; i++) {
                if (Math.Abs((poly[i].X - x) - plan[i * 2]) > 1e-5 ||
                    Math.Abs((poly[i].Y - y) - plan[i * 2 + 1]) > 1e-5) {
                    return false;
                }
            }
            return true;
        }

        static double[][] ToRelativePatches(int x, int y, PlanPoint[][] polys) {
            var patches = new double[polys.Length][];
            for (int i = 0; i < polys.Length; i++) {
                patches[i] = StationBlockPlans.RelativeFlat(x, y, polys[i]);
            }
            return patches;
        }

        static void TilePolysBoundsCentroid(
            PlanPoint[][] polys,
            out double x0, out double y0, out double x1, out double y1,
            out double cx, out double cy) {
            x0 = double.PositiveInfinity; y0 = double.PositiveInfinity;
            x1 = double.NegativeInfinity; y1 = double.NegativeInfinity;
            double totalArea = 0, sumX = 0, sumY = 0;
            for (int p = 0; p < polys.Length; p++) {
                var poly = polys[p];
                StationBlockPlans.PolygonBounds(poly, out double px0, out double py0, out double px1, out double py1);
                if (px0 < x0) x0 = px0; if (py0 < y0) y0 = py0;
                if (px1 > x1) x1 = px1; if (py1 > y1) y1 = py1;
                if (poly.Length >= 3) {
                    double ox = poly[0].X, oy = poly[0].Y;
                    for (int i = 2; i < poly.Length; i++) {
                        double ax = poly[i - 1].X - ox, ay = poly[i - 1].Y - oy;
                        double bx = poly[i].X - ox, by = poly[i].Y - oy;
                        double a = (ax * by - ay * bx) * 0.5;
                        if (a <= 0) continue;
                        totalArea += a;
                        sumX += a * (ox + (ax + bx) / 3.0);
                        sumY += a * (oy + (ay + by) / 3.0);
                    }
                }
            }
            if (totalArea > 1e-8) { cx = sumX / totalArea; cy = sumY / totalArea; }
            else { cx = (x0 + x1) * 0.5; cy = (y0 + y1) * 0.5; }
        }

        static StationGroundFaceLayer BuildLayerIndex(string face, List<StationGroundFaceTile> tiles) {
            if (tiles.Count == 0) return null;
            var arr = tiles.ToArray();
            var byKey = new Dictionary<StationGroundFaceKey, StationGroundFaceTile>(arr.Length);
            var buckets = new Dictionary<(int X, int Y), List<StationGroundFaceTile>>(arr.Length * 2);
            var chunks = new HashSet<(int Cx, int Cy)>();
            var tilesByChunk = new Dictionary<(int Cx, int Cy), List<StationGroundFaceTile>>();
            const int cs = StationGroundFaceLayer.ChunkSize;

            for (int i = 0; i < arr.Length; i++) {
                var t = arr[i];
                byKey[t.Key] = t;
                int bx0 = (int)Math.Floor(t.X0 - 0.05), bx1 = (int)Math.Floor(t.X1 + 0.05);
                int by0 = (int)Math.Floor(t.Y0 - 0.05), by1 = (int)Math.Floor(t.Y1 + 0.05);
                for (int bx = bx0; bx <= bx1; bx++) {
                    for (int by = by0; by <= by1; by++) {
                        if (!buckets.TryGetValue((bx, by), out var list)) buckets[(bx, by)] = list = new List<StationGroundFaceTile>(4);
                        list.Add(t);
                    }
                }
                int cx0 = FloorDiv((int)Math.Floor(t.X0), cs) * cs;
                int cx1 = FloorDiv((int)Math.Floor(t.X1), cs) * cs;
                int cy0 = FloorDiv((int)Math.Floor(t.Y0), cs) * cs;
                int cy1 = FloorDiv((int)Math.Floor(t.Y1), cs) * cs;
                for (int cx = cx0; cx <= cx1; cx += cs) {
                    for (int cy = cy0; cy <= cy1; cy += cs) {
                        chunks.Add((cx, cy));
                    }
                }
                var ownChunk = (FloorDiv((int)Math.Floor(t.Cx), cs) * cs, FloorDiv((int)Math.Floor(t.Cy), cs) * cs);
                chunks.Add(ownChunk);
                if (!tilesByChunk.TryGetValue(ownChunk, out var cList)) tilesByChunk[ownChunk] = cList = new List<StationGroundFaceTile>();
                cList.Add(t);
            }

            return new StationGroundFaceLayer(face, arr, byKey, buckets, chunks, tilesByChunk);
        }
    }
}

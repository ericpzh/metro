using System;
using System.Collections.Generic;
using Metro.Sim;

namespace Metro.Build {
    /// <summary>
    /// The corridor a stair, 扶梯, 自动步道 or lift shaft carves through solid ground
    /// (`sim/openings.ts` `carveRampOpenings`). A run is a swept line, so a block is reached when
    /// the run's lane span crosses the block's near edge and the block sits above the walking
    /// line but within the run's headroom. The lowest block left directly above an opened column
    /// is tagged `opening-ceiling`: it is the shaft's ceiling, not a plate hanging in space.
    ///
    /// Only the **straight** segment shape is ported — the shape the reference's own one-flight
    /// envelope accepts — so this file answers for walkways, 扶梯, lift shafts and single-flight
    /// stairs. A multi-flight stair's parked landings and switchback slides are not here yet.
    /// </summary>
    public static class StationRampCarve {
        public const string OpeningCeiling = "opening-ceiling";
        /// <summary>Vertical headroom a stair run carves above its walking line, metres.</summary>
        public const double Headroom = 1.3;
        /// <summary>An 扶梯 clears a taller corridor — a person and the balustrade.</summary>
        public const double EscalatorHeadroom = 2.2;
        const double Eps = 0.02;
        const double ReachEps = 1e-6;

        /// <summary>One swept run: its walking line, lane widths and slide.</summary>
        public sealed class Run {
            public double FromX, FromY, FromZ;
            public double ToX, ToY, ToZ;
            public double BodyHalf, RailHalf, CoreHalf;
            public double Headroom = StationRampCarve.Headroom;
            public double SlideX, SlideY;
            public int Axis, AnchorX, AnchorY;
            public double OffsetX, OffsetY;
        }

        /// <summary>Port of <c>rampLaneHalf</c>: half-width in cells of the lanes a run fills.</summary>
        public static double LaneHalf(StationModuleRecord module) {
            if (module == null) return 0.5;
            if (module.Type == "stair") {
                double width = StationRampRules.StairTreadWidth(module);
                return StationRampRules.StairOnBlockGrid(width)
                    ? StationRampRules.StairRunBlocks(width) / 2.0
                    : 0.5;
            }
            if (module.Type == "escalator") return StationRampRules.Width(module) / 2.0;
            return 0.5;
        }

        /// <summary>
        /// `rampSegments` for carving: an escalator or straight stair. A level walkway lies on its
        /// floor and never carves blocks above it; a lift shaft is vertical and has no swept corridor.
        /// </summary>
        public static Run ForModule(StationModuleRecord module) {
            if (module == null || !module.From.HasValue || !module.To.HasValue) return null;
            if (module.Type != "escalator" && module.Type != "stair") return null;
            if (module.Type == "stair" && module.Config.Has("block")) return null;
            double fx = module.From.Value.X, fy = module.From.Value.Y, fz = module.From.Value.Z;
            double tx = module.To.Value.X, ty = module.To.Value.Y, tz = module.To.Value.Z;
            double slideX = 0, slideY = 0;
            if (module.Type == "escalator") {
                int lanes = StationRampRules.Width(module);
                if (lanes > 1) {
                    bool lowerFirst = fz != tz ? fz < tz : (fx != tx ? fx < tx : fy < ty);
                    double lx = lowerFirst ? fx : tx, ly = lowerFirst ? fy : ty;
                    double ux = lowerFirst ? tx : fx, uy = lowerFirst ? ty : fy;
                    double len = Math.Sqrt((ux - lx) * (ux - lx) + (uy - ly) * (uy - ly));
                    if (len > 1e-6) {
                        double shift = (lanes - 1) * 0.5 / len;
                        double sdx = (uy - ly) * shift;
                        double sdy = -(ux - lx) * shift;
                        fx += sdx; fy += sdy;
                        tx += sdx; ty += sdy;
                    }
                }
            } else if (module.Type == "stair") {
                var slides = StationStairSlides.Slides(module);
                if (slides.Count > 0) { slideX = slides[0].Dx; slideY = slides[0].Dy; }
            }
            var run = new Run {
                FromX = fx, FromY = fy, FromZ = fz,
                ToX = tx, ToY = ty, ToZ = tz,
                BodyHalf = StationRampRules.BodyHalf(module),
                RailHalf = StationRampRules.CorridorHalf(module),
                CoreHalf = LaneHalf(module),
                Headroom = module.Type == "escalator" ? EscalatorHeadroom : Headroom,
                SlideX = slideX,
                SlideY = slideY,
                Axis = module.Axis,
                AnchorX = module.X,
                AnchorY = module.Y,
                OffsetX = module.HasRailOffset ? module.RailOffsetX : 0.0,
                OffsetY = module.HasRailOffset ? module.RailOffsetY : 0.0,
            };
            return run;
        }

        /// <summary>
        /// `rampSegments`: every corridor this piece carves. An escalator is one run; a stair is
        /// one run **per saved flight**, each slid across from its landings by
        /// `StationStairSlides` — a run on the block grid is centred half a lane off the landing
        /// cell, and a switchback's return slides back until the two balustrades meet.
        /// </summary>
        public static List<Run> RunsFor(StationModuleRecord module) {
            var runs = new List<Run>();
            if (module == null) return runs;
            if (module.Type != "stair") {
                var single = ForModule(module);
                if (single != null) runs.Add(single);
                return runs;
            }
            if (module.Config.Has("block")) return runs;
            var flights = StationRampRules.FlightsOf(module);
            var slides = StationStairSlides.Slides(module);
            double coreHalf = LaneHalf(module);
            for (int i = 0; i < flights.Count; i++) {
                var slide = i < slides.Count ? slides[i] : (Dx: 0.0, Dy: 0.0);
                runs.Add(new Run {
                    FromX = flights[i].From.X, FromY = flights[i].From.Y, FromZ = flights[i].From.Z,
                    ToX = flights[i].To.X, ToY = flights[i].To.Y, ToZ = flights[i].To.Z,
                    BodyHalf = StationRampRules.BodyHalf(module),
                    RailHalf = StationRampRules.CorridorHalf(module),
                    CoreHalf = coreHalf,
                    Headroom = Headroom,
                    SlideX = slide.Dx,
                    SlideY = slide.Dy,
                    Axis = module.Axis,
                    AnchorX = module.X,
                    AnchorY = module.Y,
                    OffsetX = module.HasRailOffset ? module.RailOffsetX : 0.0,
                    OffsetY = module.HasRailOffset ? module.RailOffsetY : 0.0,
                });
            }
            return runs;
        }

        /// <summary>
        /// `within`: does the swept line at <paramref name="half"/> reach this cell? A core keeps
        /// the cells its lane span fills, including one its line merely divides; a block is
        /// reached only above the walking line and strictly below the landing.
        /// </summary>
        public static bool Within(StationCellRecord c, Run r, double half) {
            if (c == null || r == null) return false;
            double ax = r.FromX + 0.5, ay = r.FromY + 0.5, az = r.FromZ + 1;
            double dx = r.ToX + 0.5 - ax, dy = r.ToY + 0.5 - ay;
            double len2 = dx * dx + dy * dy;
            if (len2 < 1e-6) return false;
            double px, py;
            if (r.Axis != 0 || c.HasPlan) {
                var wc = StationCellPlans.CellWorldCentroid(c);
                if (r.Axis != 0) {
                    StationBlockAxis.InverseOrientedModulePoint(r.AnchorX, r.AnchorY, r.Axis, r.OffsetX, r.OffsetY, wc.X, wc.Y, out double lx, out double ly);
                    px = lx - r.SlideX;
                    py = ly - r.SlideY;
                } else {
                    px = wc.X - r.SlideX;
                    py = wc.Y - r.SlideY;
                }
            } else {
                px = c.X + 0.5 - r.SlideX;
                py = c.Y + 0.5 - r.SlideY;
            }
            double t = ((px - ax) * dx + (py - ay) * dy) / len2;
            if (t < 0 || t > 1) return false;
            double lateral = Math.Abs((px - ax) * dy - (py - ay) * dx) / Math.Sqrt(len2);
            double gap = Math.Max(0, lateral - 0.5);
            if (gap >= half - ReachEps) return false;
            double h = az + (r.ToZ + 1 - az) * t;
            return c.Z + 1 > h + Eps && c.Z < h + r.Headroom;
        }

        /// <summary>One vertical lift shaft volume whose interior <c>(lo, hi)</c> displaces solid blocks.</summary>
        readonly struct LiftVolume {
            public readonly int X, Y, Size, Lo, Hi, Axis;
            public LiftVolume(int x, int y, int size, int lo, int hi, int axis = 0) {
                X = x; Y = y; Size = size; Lo = lo; Hi = hi; Axis = axis;
            }
        }

        /// <summary>
        /// `<c>carveRampOpenings</c>`: drop every reached cell (a wall beside a stair/escalator or
        /// any ramp/lift landing is never carved, while blocks and walls strictly inside a lift
        /// shaft's <c>(lo, hi)</c> volume are displaced whole) and tag each opened column's new
        /// ceiling. Passing <paramref name="excludeModuleId"/> ignores an old copy of a moved or
        /// extended module, and <paramref name="preRemoved"/> skips cells already being dropped in
        /// the same transaction (such as abandoned legacy stair turn landings) so they are neither
        /// double-dropped nor tagged as opening ceilings.
        /// </summary>
        public static List<StationCellWrite> Carve(StationIndex index, IEnumerable<StationModuleRecord> extra = null,
            string excludeModuleId = null, ISet<StationCellKey> preRemoved = null, bool onlyExtraRuns = false) {
            var writes = new List<StationCellWrite>();
            if (index == null) return writes;
            var runs = new List<Run>();
            var lifts = new List<LiftVolume>();
            var protect = new HashSet<StationCellKey>();
            void CollectModule(StationModuleRecord module, bool collectRuns) {
                if (module == null) return;
                if (collectRuns) runs.AddRange(RunsFor(module));
                if (module.Type == "stair" && !module.Config.Bool("block")) {
                    foreach (var l in StationRampRules.StairLandings(module)) {
                        StationBlockAxis.OrientedModuleCell(module.X, module.Y, module.Axis, l.X, l.Y, l.Z, out int ox, out int oy);
                        protect.Add(new StationCellKey(ox, oy, l.Z));
                    }
                } else if (module.Type == "escalator" || module.Type == "walkway") {
                    foreach (var l in StationRampRules.EscalatorLandings(module)) {
                        StationBlockAxis.OrientedModuleCell(module.X, module.Y, module.Axis, l.X, l.Y, l.Z, out int ox, out int oy);
                        protect.Add(new StationCellKey(ox, oy, l.Z));
                    }
                } else if (module.Type == "lift") {
                    int size = StationFootprints.LiftSize(module);
                    int lo = (int)Math.Round(Math.Min(module.From?.Z ?? module.Z, module.To?.Z ?? module.Z));
                    int hi = (int)Math.Round(Math.Max(module.From?.Z ?? module.Z, module.To?.Z ?? module.Z));
                    for (int lx = 0; lx < size; lx++) {
                        for (int ly = 0; ly < size; ly++) {
                            StationBlockAxis.AxisStep(module.X, module.Y, lo, module.Axis, lx, ly, out int ox, out int oy);
                            protect.Add(new StationCellKey(ox, oy, lo));
                        }
                    }
                    if (collectRuns && hi > lo + 1) {
                        lifts.Add(new LiftVolume(module.X, module.Y, size, lo, hi, module.Axis));
                    }
                }
            }
            void CollectType(string type, bool collectRuns) {
                var list = index.ModulesOfType(type);
                for (int i = 0; i < list.Count; i++) {
                    var module = list[i];
                    if (module == null) continue;
                    if (!string.IsNullOrEmpty(excludeModuleId) && string.Equals(module.Id, excludeModuleId, StringComparison.Ordinal)) continue;
                    CollectModule(module, collectRuns);
                }
            }
            CollectType("stair", !onlyExtraRuns);
            CollectType("escalator", !onlyExtraRuns);
            CollectType("walkway", false);
            CollectType("lift", !onlyExtraRuns);
            if (extra != null) {
                foreach (var module in extra) CollectModule(module, true);
            }
            if (runs.Count == 0 && lifts.Count == 0) return writes;
            var kill = new HashSet<StationCellKey>();
            var opened = new Dictionary<(int X, int Y), int>();
            for (int rIdx = 0; rIdx < runs.Count; rIdx++) {
                var run = runs[rIdx];
                double ax = run.FromX + 0.5, ay = run.FromY + 0.5, az = run.FromZ + 1;
                double dx = run.ToX + 0.5 - ax, dy = run.ToY + 0.5 - ay;
                double len2 = dx * dx + dy * dy;
                if (len2 < 1e-6) continue;
                double invLen = 1.0 / Math.Sqrt(len2);
                double invLen2 = 1.0 / len2;
                double dzRun = (run.ToZ + 1) - az;
                double half = run.CoreHalf;
                double reach = half + 1.0;
                int x0 = (int)Math.Floor(Math.Min(run.FromX, run.ToX) + run.SlideX - reach);
                int x1 = (int)Math.Ceiling(Math.Max(run.FromX, run.ToX) + run.SlideX + reach);
                int y0 = (int)Math.Floor(Math.Min(run.FromY, run.ToY) + run.SlideY - reach);
                int y1 = (int)Math.Ceiling(Math.Max(run.FromY, run.ToY) + run.SlideY + reach);
                int z0 = (int)Math.Floor(Math.Min(run.FromZ, run.ToZ) + 1.0 + Eps) - 1;
                int z1 = (int)Math.Ceiling(Math.Max(run.FromZ, run.ToZ) + 1.0 + run.Headroom) + 1;
                for (int x = x0; x <= x1; x++) {
                    double px = x + 0.5 - run.SlideX;
                    double rx = px - ax;
                    for (int y = y0; y <= y1; y++) {
                        double py = y + 0.5 - run.SlideY;
                        double ry = py - ay;
                        double t = (rx * dx + ry * dy) * invLen2;
                        if (t < 0 || t > 1) continue;
                        double lateral = Math.Abs(rx * dy - ry * dx) * invLen;
                        double gap = lateral > 0.5 ? lateral - 0.5 : 0.0;
                        if (gap >= half - ReachEps) continue;
                        double h = az + dzRun * t;
                        int czMin = Math.Max(z0, (int)Math.Floor(h + Eps) - 1);
                        int czMax = Math.Min(z1, (int)Math.Ceiling(h + run.Headroom));
                        for (int z = czMin; z <= czMax; z++) {
                            if (z + 1 <= h + Eps || z >= h + run.Headroom) continue;
                            int kx = x, ky = y;
                            if (run.Axis != 0) StationBlockAxis.OrientedModuleCell(run.AnchorX, run.AnchorY, run.Axis, x, y, z, out kx, out ky);
                            var key = new StationCellKey(kx, ky, z);
                            if (kill.Contains(key)) continue;
                            if (preRemoved != null && preRemoved.Contains(key)) continue;
                            if (protect.Contains(key)) continue;
                            var cell = index.GetCell(key);
                            if (cell == null || !cell.IsSolid) continue;
                            if (StationCellRules.IsWallBlock(cell.Tags)) continue;
                            kill.Add(key);
                            var col = (kx, ky);
                            if (!opened.TryGetValue(col, out var top) || z > top) opened[col] = z;
                        }
                    }
                }
            }
            for (int lIdx = 0; lIdx < lifts.Count; lIdx++) {
                var lift = lifts[lIdx];
                for (int z = lift.Lo + 1; z < lift.Hi; z++) {
                    for (int lx = 0; lx < lift.Size; lx++) {
                        for (int ly = 0; ly < lift.Size; ly++) {
                            StationBlockAxis.AxisStep(lift.X, lift.Y, z, lift.Axis, lx, ly, out int kx, out int ky);
                            var key = new StationCellKey(kx, ky, z);
                            if (kill.Contains(key)) continue;
                            if (preRemoved != null && preRemoved.Contains(key)) continue;
                            if (protect.Contains(key)) continue;
                            var cell = index.GetCell(key);
                            if (cell == null || !cell.IsSolid) continue;
                            kill.Add(key);
                            var col = (kx, ky);
                            if (!opened.TryGetValue(col, out var top) || z > top) opened[col] = z;
                        }
                    }
                }
            }
            if (kill.Count == 0) return writes;
            foreach (var key in kill) writes.Add(StationCellWrite.Drop(key));
            // The lowest solid left above each opening is the shaft's ceiling.
            int maxZ = index.Bounds.MaxZ;
            foreach (var pair in opened) {
                int cx = pair.Key.X, cy = pair.Key.Y;
                for (int z = pair.Value + 1; z <= maxZ; z++) {
                    var key = new StationCellKey(cx, cy, z);
                    if (kill.Contains(key)) continue;
                    if (preRemoved != null && preRemoved.Contains(key)) continue;
                    var cell = index.GetCell(key);
                    if (cell == null || !cell.IsSolid) continue;
                    bool tagged = false;
                    foreach (var tag in cell.Tags) if (string.Equals(tag, OpeningCeiling, StringComparison.Ordinal)) { tagged = true; break; }
                    if (!tagged) writes.Add(StationCellWrite.AddTags(key, new[] { OpeningCeiling }));
                    break;
                }
            }
            return writes;
        }

        /// <summary>
        /// Collects every integer cell still needed by remaining modules (mirrors <c>Equipment.ts:cellsInUse</c>):
        /// every remaining module's footprint plus every remaining turning stair's turn-landing cells,
        /// and optionally the moved stair's own new outer footprint (excluding its virtual turn landing).
        /// </summary>
        public static HashSet<StationCellKey> CellsInUse(StationIndex index, string excludeModuleId,
            StationModuleRecord replacement = null) {
            var keep = new HashSet<StationCellKey>();
            if (index?.Document == null) return keep;
            static void AddIntegerPoint(HashSet<StationCellKey> set, StationPoint p) {
                if (Math.Abs(p.Z - Math.Round(p.Z)) >= 1e-6) return;
                set.Add(new StationCellKey((int)Math.Round(p.X), (int)Math.Round(p.Y), (int)Math.Round(p.Z)));
            }
            foreach (var m in index.Document.Modules) {
                if (m == null) continue;
                if (!string.IsNullOrEmpty(excludeModuleId) && string.Equals(m.Id, excludeModuleId, StringComparison.Ordinal)) continue;
                if (StationFootprints.TryFootprint(m, out var fp, out _)) {
                    for (int i = 0; i < fp.Length; i++) AddIntegerPoint(keep, fp[i]);
                }
                if (string.Equals(m.Type, "stair", StringComparison.Ordinal) && !m.Config.Bool("block")) {
                    var turns = StationRampRules.StairTurnCells(m);
                    for (int i = 0; i < turns.Count; i++) AddIntegerPoint(keep, turns[i]);
                }
            }
            if (replacement != null && StationFootprints.TryFootprint(replacement, out var repFp, out _)) {
                for (int i = 0; i < repFp.Length; i++) AddIntegerPoint(keep, repFp[i]);
            }
            return keep;
        }

        /// <summary>
        /// Identifies authored cells at the old turn landing of a saved turning stair that are no
        /// longer needed by any remaining module (or by the moved stair's own new outer landings).
        /// Mirrors <c>Equipment.ts:stairLandingCells</c> + <c>removeModule</c> / <c>moveEquipment</c>.
        /// </summary>
        public static List<StationCellKey> PlanLegacyLandingCleanup(StationIndex index, StationModuleRecord oldStair,
            StationModuleRecord replacement = null) {
            var drops = new List<StationCellKey>();
            if (index == null || oldStair == null) return drops;
            if (!string.Equals(oldStair.Type, "stair", StringComparison.Ordinal) || oldStair.Config.Bool("block")) {
                return drops;
            }
            var turnCells = StationRampRules.StairTurnCells(oldStair);
            if (turnCells.Count == 0) return drops;
            var candidates = new List<StationCellKey>(turnCells.Count);
            var seen = new HashSet<StationCellKey>();
            for (int i = 0; i < turnCells.Count; i++) {
                var p = turnCells[i];
                if (Math.Abs(p.Z - Math.Round(p.Z)) >= 1e-6) continue;
                var key = new StationCellKey((int)Math.Round(p.X), (int)Math.Round(p.Y), (int)Math.Round(p.Z));
                if (!seen.Add(key)) continue;
                var existing = index.GetCell(key);
                if (existing == null || !existing.IsSolid) continue;
                candidates.Add(key);
            }
            if (candidates.Count == 0) return drops;
            var keep = CellsInUse(index, oldStair.Id, replacement);
            for (int i = 0; i < candidates.Count; i++) {
                if (!keep.Contains(candidates[i])) drops.Add(candidates[i]);
            }
            return drops;
        }

        /// <summary>
        /// Plans a single-transaction ramp move patch: cleans up abandoned legacy stair turn landings,
        /// materializes any destination exit-floor landings, carves the destination corridor against
        /// the post-cleanup cell set, and replaces the moved module in one atomic commit.
        /// </summary>
        public static StationCellPatch PlanRampMove(StationIndex index, StationModuleRecord original,
            StationEditDraft candidate) {
            var patch = new StationCellPatch();
            if (index == null || original == null || candidate == null) return patch;
            var candidateRecord = StationModulePlacement.ToRecord(candidate);
            patch.ModuleReplaces.Add(candidate);
            var preRemoved = new HashSet<StationCellKey>();
            foreach (var key in PlanLegacyLandingCleanup(index, original, candidateRecord)) {
                preRemoved.Add(key);
                patch.Writes.Add(StationCellWrite.Drop(key));
            }
            foreach (var write in MaterializeExitFloorLandings(index, candidateRecord)) {
                if (preRemoved.Contains(write.Key)) continue;
                patch.Writes.Add(write);
            }
            foreach (var write in Carve(index, new[] { candidateRecord }, excludeModuleId: original.Id, preRemoved: preRemoved, onlyExtraRuns: true)) {
                patch.Writes.Add(write);
            }
            return patch;
        }

        /// <summary>
        /// Materialize explicit solid floor cells for any integer landing of <paramref name="candidate"/>
        /// that rests on an exit head-house's virtual floor (no authored solid cell yet).
        /// </summary>
        public static List<StationCellWrite> MaterializeExitFloorLandings(StationIndex index, StationModuleRecord candidate) {
            var writes = new List<StationCellWrite>();
            if (index == null || candidate == null) return writes;
            List<StationCellKey> landings = null;
            if (candidate.Type == "stair" && !candidate.Config.Bool("block")) {
                landings = StationRampRules.StairLandings(candidate);
            } else if (candidate.Type == "escalator" || candidate.Type == "walkway") {
                landings = StationRampRules.EscalatorLandings(candidate);
            }
            if (landings == null || landings.Count == 0) return writes;
            var seen = new HashSet<StationCellKey>();
            for (int i = 0; i < landings.Count; i++) {
                var key = landings[i];
                if (!seen.Add(key)) continue;
                var existing = index.GetCell(key.X, key.Y, key.Z);
                if (existing != null && existing.IsSolid) continue;
                if (!StationFootprints.IsExitFloorAt(index, key.X, key.Y, key.Z)) continue;
                var solidWrite = StationCellWrite.Set(key, isVoid: false);
                solidWrite.Zone = "outside";
                writes.Add(solidWrite);
            }
            return writes;
        }
    }
}

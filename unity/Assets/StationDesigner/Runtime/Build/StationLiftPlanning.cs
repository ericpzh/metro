using System;
using System.Collections.Generic;
using System.Globalization;

namespace Metro.Build {
    /// <summary>Which outer extension interval of a multi-storey elevator shaft was targeted for removal.</summary>
    public enum StationLiftTrimEnd {
        None = 0,
        Bottom = 1,
        Top = 2,
    }

    /// <summary>
    /// The elevator shaft's growth (`build/model/Lifts.ts` `extendLift` / `removeLiftExtension`):
    /// the piece keeps its id, column and size, and only its reach and stacked rises change, so
    /// a hover-extension reads as the same elevator getting taller. The rise per step is the
    /// tool's armed interval (37 m, 5 by default), and a shaft may mix intervals  a 5 m piece
    /// with a 3 m one stacked on top has stops 5 m and 8 m apart (`liftRises`).
    ///
    /// The growth is refused when another piece already stands in the volume it would take;
    /// there is deliberately **no floor check**, so a shaft can run past a level with no slab.
    /// </summary>
    public static class StationLiftRules {
        public const int DefaultInterval = 5;

        /// <summary>`liftInColumn`: the shaft standing in a plan cell  either footprint size.</summary>
        public static StationModuleRecord LiftInColumn(StationIndex index, int x, int y) {
            if (index == null) return null;
            foreach (var module in index.ModulesOfType("lift")) {
                if (module == null) continue;
                int size = StationFootprints.LiftSize(module);
                if (x >= module.X && x < module.X + size && y >= module.Y && y < module.Y + size) return module;
            }
            return null;
        }

        /// <summary>
        /// `liftInColumn` with elevation guard: the shaft standing in `(x, y)` whose vertical span
        /// `[lo, hi]` covers <paramref name="z"/>.
        /// </summary>
        public static StationModuleRecord LiftInColumn(StationIndex index, int x, int y, int z) {
            if (index == null) return null;
            foreach (var module in index.ModulesOfType("lift")) {
                if (module == null) continue;
                int size = StationFootprints.LiftSize(module);
                if (x < module.X || x >= module.X + size || y < module.Y || y >= module.Y + size) continue;
                int lo = (int)Math.Round(Math.Min(module.From?.Z ?? module.Z, module.To?.Z ?? module.Z));
                int hi = (int)Math.Round(Math.Max(module.From?.Z ?? module.Z, module.To?.Z ?? module.Z));
                if (z >= lo && z <= hi) return module;
            }
            return null;
        }

        /// <summary>
        /// Resolve an existing lift shaft to extend from a cursor cell `(x, y, z)` at the armed
        /// <paramref name="interval"/>. Matches shafts whose `[lo, hi]` span covers `z` first
        /// (upper half extends up, lower half extends down), then falls back to a shaft directly
        /// above `z` within one armed interval (`z >= lo - step && z < lo`), so hovering the lower
        /// storey's floor or empty work plane directly under a shaft (including when storey slicing
        /// hides the upper shaft from view) picks up the cursor and extends the shaft downward.
        /// </summary>
        public static StationModuleRecord LiftInColumnForExtension(StationIndex index, int x, int y, int z,
            int interval, out bool upperHalf) {
            upperHalf = true;
            if (index == null) return null;
            int step = interval > 0 ? interval : DefaultInterval;
            StationModuleRecord belowCandidate = null;
            int bestLo = int.MaxValue;
            foreach (var module in index.ModulesOfType("lift")) {
                if (module == null) continue;
                int size = StationFootprints.LiftSize(module);
                if (x < module.X || x >= module.X + size || y < module.Y || y >= module.Y + size) continue;
                int lo = (int)Math.Round(Math.Min(module.From?.Z ?? module.Z, module.To?.Z ?? module.Z));
                int hi = (int)Math.Round(Math.Max(module.From?.Z ?? module.Z, module.To?.Z ?? module.Z));
                if (z >= lo && z <= hi) {
                    upperHalf = PointsUp(index, module, z);
                    return module;
                }
                if (z >= lo - step && z < lo && lo < bestLo) {
                    bestLo = lo;
                    belowCandidate = module;
                }
            }
            if (belowCandidate != null) {
                upperHalf = false;
                return belowCandidate;
            }
            return null;
        }

        /// <summary>Keep the aim split at street height when the shaft can only grow downward.</summary>
        public static bool PointsUp(StationIndex index, StationModuleRecord lift, double z) {
            int bayHeight = StationExitSnapping.LiftBayHeight(lift);
            if (bayHeight > 0 && StationExitSnapping.ExitForLift(index, lift) != null)
                return z >= bayHeight / 2.0;
            return z >= ((lift.From?.Z ?? lift.Z) + (lift.To?.Z ?? lift.Z)) / 2.0;
        }

        /// <summary>The numbers in a JSON array of positive ints (`[5,5]`), in order.</summary>
        static List<int> ParseRises(string text) {
            var rises = new List<int>();
            if (string.IsNullOrEmpty(text)) return rises;
            int at = 0;
            while (at < text.Length) {
                while (at < text.Length && !char.IsDigit(text[at])) at++;
                int start = at;
                while (at < text.Length && char.IsDigit(text[at])) at++;
                if (at <= start) break;
                if (int.TryParse(text.Substring(start, at - start), NumberStyles.Integer,
                        CultureInfo.InvariantCulture, out var value) && value > 0) rises.Add(value);
            }
            return rises;
        }

        /// <summary>`liftRises`: every stacked segment, bottom → top, from the saved list.</summary>
        public static List<int> Rises(StationModuleRecord m) {
            var rises = new List<int>();
            if (m == null || !m.From.HasValue || !m.To.HasValue) return rises;
            int span = Math.Abs((int)Math.Round(m.To.Value.Z) - (int)Math.Round(m.From.Value.Z));
            rises = ParseRises(m.Config.Text("rises"));
            int total = 0;
            foreach (var rise in rises) total += rise;
            if (rises.Count > 0 && total == span) return rises;
            rises.Clear();
            int left = span;
            while (left > 0) {
                int step = Math.Min(DefaultInterval, left);
                rises.Add(step);
                left -= step;
            }
            return rises;
        }

        /// <summary>`liftExtendedUp`: raise the shaft one interval and stack it on top.</summary>
        public static StationEditDraft ExtendUp(StationEditDraft draft, int interval) {
            int step = interval > 0 ? interval : DefaultInterval;
            var rises = RisesOf(draft);
            rises.Add(step);
            draft.To = new StationPoint(draft.To.Value.X, draft.To.Value.Y, draft.To.Value.Z + step);
            WriteRises(draft, rises);
            return draft;
        }

        /// <summary>`liftExtendedDown`: lower the shaft's base one interval and stack it below.</summary>
        public static StationEditDraft ExtendDown(StationEditDraft draft, int interval) {
            int step = interval > 0 ? interval : DefaultInterval;
            var rises = RisesOf(draft);
            rises.Insert(0, step);
            draft.From = new StationPoint(draft.From.Value.X, draft.From.Value.Y, draft.From.Value.Z - step);
            WriteRises(draft, rises);
            return draft;
        }

        /// <summary>
        /// `removeLiftExtension`: take one outer interval off, bottom or top, keeping the rest of
        /// the shaft. A single-interval shaft has no outer extension to remove.
        /// </summary>
        public static bool TryTrim(StationEditDraft draft, bool bottom) =>
            TryTrim(draft, bottom, out _);

        /// <summary>
        /// `removeLiftExtension`: take one outer interval off, bottom or top, reporting the removed
        /// landing floor level so its per-floor door override (<c>cfg.doors</c>) is discarded too.
        /// </summary>
        public static bool TryTrim(StationEditDraft draft, bool bottom, out int removedDoorLevel) {
            removedDoorLevel = 0;
            var rises = RisesOf(draft);
            if (rises.Count < 2) return false;
            if (bottom) {
                removedDoorLevel = (int)Math.Round(draft.From.Value.Z);
                draft.From = new StationPoint(draft.From.Value.X, draft.From.Value.Y, draft.From.Value.Z + rises[0]);
                rises.RemoveAt(0);
            } else {
                int last = rises[rises.Count - 1];
                removedDoorLevel = (int)Math.Round(draft.To.Value.Z) - last;
                draft.To = new StationPoint(draft.To.Value.X, draft.To.Value.Y, draft.To.Value.Z - last);
                rises.RemoveAt(rises.Count - 1);
            }
            WriteRises(draft, rises);
            return true;
        }

        /// <summary>
        /// Port of <c>DeleteTool.ts:liftExtensionAtPoint</c>: returns <see cref="StationLiftTrimEnd.Bottom"/>
        /// or <see cref="StationLiftTrimEnd.Top"/> only when <paramref name="docZ"/> (in rendered document
        /// coordinates, where a shaft spans <c>[lo + 0.99, hi + 0.99]</c>) lies on an outer extension
        /// interval that is not the shaft's original base storey (<c>lift.Z</c>). Pointing at the base
        /// storey, an interior interval, or a single-interval shaft returns <see cref="StationLiftTrimEnd.None"/>
        /// so the whole shaft is removed.
        /// </summary>
        public static StationLiftTrimEnd ExtensionAtPoint(StationModuleRecord lift, double docZ) {
            if (lift == null || !lift.From.HasValue || !lift.To.HasValue) return StationLiftTrimEnd.None;
            if (double.IsNaN(docZ) || double.IsInfinity(docZ)) return StationLiftTrimEnd.None;
            var rises = Rises(lift);
            if (rises.Count < 2) return StationLiftTrimEnd.None;
            int lo = (int)Math.Round(Math.Min(lift.From.Value.Z, lift.To.Value.Z));
            int hi = (int)Math.Round(Math.Max(lift.From.Value.Z, lift.To.Value.Z));
            var starts = new int[rises.Count];
            int cursor = lo;
            for (int i = 0; i < rises.Count; i++) {
                starts[i] = cursor;
                cursor += rises[i];
            }
            int baseIndex = -1;
            for (int i = 0; i < rises.Count; i++) {
                if (lift.Z >= starts[i] - 1e-6 && lift.Z < starts[i] + rises[i] - 1e-6) {
                    baseIndex = i;
                    break;
                }
            }
            if (baseIndex < 0) return StationLiftTrimEnd.None;
            // Rendered lift meshes sit at `from.z + 1 - LIFT_FLOOR_SINK` (`from.z + 0.99`), so
            // subtracting 0.99 maps the physical shaft onto its logical floor-level intervals `[lo, hi]`.
            double hitZ = docZ - 0.99;
            int hitIndex = -1;
            for (int i = 0; i < rises.Count; i++) {
                if (hitZ >= starts[i] - 1e-4 && hitZ < starts[i] + rises[i] - 1e-4) {
                    hitIndex = i;
                    break;
                }
            }
            if (hitIndex < 0 && hitZ >= lo - 0.06 && hitZ <= lo + 1e-4) hitIndex = 0;
            if (hitIndex < 0 && hitZ >= hi - 1e-4 && hitZ <= hi + 0.06) hitIndex = rises.Count - 1;
            if (hitIndex < 0) return StationLiftTrimEnd.None;
            if (hitIndex == 0 && baseIndex != 0) return StationLiftTrimEnd.Bottom;
            if (hitIndex == rises.Count - 1 && baseIndex != rises.Count - 1) return StationLiftTrimEnd.Top;
            return StationLiftTrimEnd.None;
        }

        /// <summary>
        /// Port of <c>DeleteTool.ts:liftExtensionPreview</c>: builds a single-interval lift draft covering
        /// only the outer extension interval that deletion will trim, so the delete highlight covers only
        /// that segment instead of the entire shaft.
        /// </summary>
        public static StationEditDraft ExtensionPreviewDraft(StationModuleRecord lift, StationLiftTrimEnd end) {
            if (lift == null || end == StationLiftTrimEnd.None || !lift.From.HasValue || !lift.To.HasValue) return null;
            var rises = Rises(lift);
            if (rises.Count < 2) return null;
            int lo = (int)Math.Round(Math.Min(lift.From.Value.Z, lift.To.Value.Z));
            int hi = (int)Math.Round(Math.Max(lift.From.Value.Z, lift.To.Value.Z));
            var draft = StationModulePlacement.DraftOf(lift);
            draft.Config.Remove("doors");
            if (end == StationLiftTrimEnd.Bottom) {
                int rise = rises[0];
                draft.Z = lo;
                draft.From = new StationPoint(lift.X, lift.Y, lo);
                draft.To = new StationPoint(lift.X, lift.Y, lo + rise);
                WriteRises(draft, new List<int> { rise });
            } else {
                int rise = rises[rises.Count - 1];
                draft.Z = hi - rise;
                draft.From = new StationPoint(lift.X, lift.Y, hi - rise);
                draft.To = new StationPoint(lift.X, lift.Y, hi);
                WriteRises(draft, new List<int> { rise });
            }
            return draft;
        }

        /// <summary>
        /// The pieces a grown shaft would share space with  the source's `placementColliders`
        /// call before an extension (`placeLift`). The shaft itself is skipped, and a hung
        /// fitting under the new volume is not in the way (the shaft is below it).
        /// </summary>
        public static List<string> Blockers(StationIndex index, StationEditDraft grown, int oldLo, int oldHi, bool up) {
            _ = oldLo;
            _ = oldHi;
            _ = up;
            var blockers = new List<string>();
            if (index == null || grown == null) return blockers;
            var record = StationModulePlacement.ToRecord(grown);
            if (!StationFootprints.TryClearance(record, out var box, out _)) return blockers;
            // Solid blocks strictly inside the grown shaft's `(lo, hi)` interior are automatically
            // displaced on commit by `StationRampCarve.Carve` (matching escalators/stairs), so only
            // conflicting modules refuse the growth.
            foreach (var module in index.Document.Modules) {
                if (module == null || string.Equals(module.Id, grown.Id, StringComparison.Ordinal)) continue;
                if (StationExitSnapping.TryLiftBay(module, record, out _)) continue;
                if (string.Equals(module.Type, "sidewalk", StringComparison.Ordinal) ||
                    string.Equals(module.Type, "lawn", StringComparison.Ordinal)) continue;
                if (!module.From.HasValue && !module.To.HasValue && module.Width <= 1 && module.Depth <= 1 &&
                    CanCoarseRejectPointModule(module.Type) &&
                    (module.X + 4 < box.X0 || module.X - 4 > box.X1 || module.Y + 4 < box.Y0 || module.Y - 4 > box.Y1)) {
                    continue;
                }
                if (!StationFootprints.TryClearance(module, out var other, out _)) continue;
                if (other.IsEmpty) continue;
                if (StationFootprints.OverlapsModuleBody(module, other, box)) blockers.Add(module.Id);
            }
            return blockers;
        }

        static bool CanCoarseRejectPointModule(string type) {
            switch (type) {
                case "track":
                case "platform-edge":
                case "road":
                case "exit":
                case "roof":
                case "hanger":
                case "billboard":
                case "glass":
                case "calligraphy":
                case "shop":
                case "booth":
                case "retail":
                case "court":
                case "building":
                case "lift":
                    return false;
                default:
                    return true;
            }
        }

        /// <summary>
        /// Build one extension plan for preview and commit so the hover ghost and the press share
        /// the exact same grown shaft, refusal verdict and blocking module IDs.
        /// </summary>
        public static StationPlacementPlan PlanExtension(StationIndex index, StationModuleRecord shaft, bool up, int interval) {
            if (index == null || shaft == null) return null;
            var draft = StationModulePlacement.DraftOf(shaft);
            int lo = (int)Math.Round(Math.Min(shaft.From?.Z ?? shaft.Z, shaft.To?.Z ?? shaft.Z));
            int hi = (int)Math.Round(Math.Max(shaft.From?.Z ?? shaft.Z, shaft.To?.Z ?? shaft.Z));
            if (up) ExtendUp(draft, interval);
            else ExtendDown(draft, interval);
            if (up && StationExitSnapping.ExitForLift(index, shaft) != null) {
                return new StationPlacementPlan { Candidate = draft, Reason = "exit-lift-extends-down-only" };
            }
            var blockers = Blockers(index, draft, lo, hi, up);
            var plan = new StationPlacementPlan {
                Candidate = draft,
                Reason = blockers.Count > 0 ? "occupied" : "",
            };
            foreach (var blocker in blockers) {
                if (!string.IsNullOrEmpty(blocker) && !blocker.StartsWith("block ", StringComparison.Ordinal)) {
                    plan.ColliderIds.Add(blocker);
                }
            }
            return plan;
        }

        static List<int> RisesOf(StationEditDraft draft) {
            var rises = new List<int>();
            if (draft == null) { rises.Add(DefaultInterval); return rises; }
            rises = ParseRises(draft.Text("rises"));
            if (draft.From.HasValue && draft.To.HasValue) {
                int span = Math.Abs((int)Math.Round(draft.To.Value.Z) - (int)Math.Round(draft.From.Value.Z));
                int total = 0;
                foreach (var rise in rises) total += rise;
                if (rises.Count > 0 && total == span) return rises;
                rises.Clear();
                int left = span;
                while (left > 0) {
                    int step = Math.Min(DefaultInterval, left);
                    rises.Add(step);
                    left -= step;
                }
                if (rises.Count > 0) return rises;
            }
            if (rises.Count == 0) rises.Add(DefaultInterval);
            return rises;
        }

        static void WriteRises(StationEditDraft draft, List<int> rises) {
            var parts = new List<string>(rises.Count);
            foreach (var rise in rises) parts.Add(rise.ToString(CultureInfo.InvariantCulture));
            draft.SetJson("rises", "[" + string.Join(",", parts) + "]");
        }
    }
}

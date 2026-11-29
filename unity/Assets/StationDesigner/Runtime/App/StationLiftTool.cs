using System;
using System.Collections.Generic;
using Metro.Build;
using Metro.Persistence;
using Metro.View;
using UnityEngine;

namespace Metro.App {
    /// <summary>
    /// The 电梯 tool's shaft growth (`placeLift` / `extendLift` / `removeLiftExtension`). A press
    /// in a shaft's own column grows it one armed interval — up when the pointer is in the
    /// shaft's upper half, down when it is below — keeping its id, column and size. The
    /// secondary press trims one outer interval from the nearer end. A press in a column with no
    /// shaft falls through to the ordinary placement path, which drops a fresh one.
    ///
    /// The growth is refused when another piece already stands in the volume it would take;
    /// there is deliberately no floor check, so a shaft can run past a level with no slab.
    /// </summary>
    public static class StationLiftTool {
        static StationPlacementPlan plan;
        static bool extension;

        /// <summary>The last aimed extension (null when the pointer was not over a shaft).</summary>
        public static StationPlacementPlan Plan => plan;
        /// <summary>True when the last aim found a shaft to grow.</summary>
        public static bool HasExtension => extension;

        /// <summary>True while the 设备 palette holds the 电梯 tile.</summary>
        public static bool IsArmed() =>
            string.Equals(StationToolSelection.Active, "module", StringComparison.Ordinal) &&
            string.Equals(StationToolSelection.Setting("moduleType"), "lift", StringComparison.Ordinal);

        public static void Reset() {
            plan = null;
            extension = false;
        }

        public static void Cancel() => Reset();

        public static void Miss() => Reset();

        public static void Publish() {
            StationEditSession.Plan = plan;
            StationEditSession.Cells = null;
        }

        /// <summary>The armed interval in metres (`liftInterval`), 5 by default.</summary>
        public static int ArmedInterval() {
            int interval = StationToolSelection.SettingInt("liftInterval", 5);
            return interval is >= 3 and <= 7 ? interval : 5;
        }

        /// <summary>
        /// Aim an elevator extension at one scene hit: returns true when the pointer targets an
        /// existing shaft (either directly on its rendered shaft prism or on a cell/plane inside
        /// its column and vertical span), so the caller renders the grown shaft preview instead of
        /// attempting a fresh placement on top of it.
        /// </summary>
        public static bool Aim(StationGameHost host, StationSceneHit hit, StationPointerEvent pointer) =>
            Aim(host, null, default, default, false, hit, pointer);

        /// <summary>
        /// Ray-aware overload of <see cref="Aim(StationGameHost, StationSceneHit, StationPointerEvent)"/>
        /// used by live pointer routing so underside rays aimed at a shaft's hollow bottom ring or
        /// at an empty lower work-plane cell beneath a shaft resolve the exact exterior entry face.
        /// </summary>
        public static bool Aim(StationGameHost host, StationWorldView world, Ray ray,
            in StationPickContext pickContext, StationSceneHit hit, StationPointerEvent pointer) =>
            Aim(host, world, ray, pickContext, true, hit, pointer);

        static bool Aim(StationGameHost host, StationWorldView world, Ray ray,
            in StationPickContext pickContext, bool hasRay, StationSceneHit hit, StationPointerEvent pointer) {
            _ = pointer;
            int interval = ArmedInterval();
            if (!TryResolveTarget(host?.Index, world, ray, pickContext, hasRay, hit, interval,
                    out var shaft, out var upperHalf)) {
                Reset();
                return false;
            }
            plan = StationLiftRules.PlanExtension(host.Index, shaft, upperHalf, interval);
            extension = plan != null;
            return extension;
        }

        /// <summary>
        /// Handle one press in a shaft column. Returns false when the column holds no shaft, so
        /// the ordinary placement path can drop a fresh elevator there.
        /// </summary>
        public static bool Begin(StationGameHost host, StationSceneHit hit, StationPointerEvent pointer,
            int button, out string code, out string reason) =>
            Begin(host, null, default, default, false, hit, pointer, button, out code, out reason);

        /// <summary>
        /// Ray-aware overload of <see cref="Begin(StationGameHost, StationSceneHit, StationPointerEvent, int, out string, out string)"/>
        /// sharing the exact same shaft-prism and lower-work-plane resolution as <see cref="Aim(StationGameHost, StationWorldView, Ray, in StationPickContext, StationSceneHit, StationPointerEvent)"/>.
        /// </summary>
        public static bool Begin(StationGameHost host, StationWorldView world, Ray ray,
            in StationPickContext pickContext, StationSceneHit hit, StationPointerEvent pointer,
            int button, out string code, out string reason) =>
            Begin(host, world, ray, pickContext, true, hit, pointer, button, out code, out reason);

        /// <summary>
        /// Trim one outer extension interval from <paramref name="shaft"/> through the bounded
        /// retained local edit path, dropping any door override on the removed landing level.
        /// Shared by Delete-tool extension removal, right-click delete, and the lift tool's own
        /// secondary-button trim.
        /// </summary>
        public static bool TryCommitTrim(StationGameHost host, StationModuleRecord shaft, bool bottom,
            string commandId, out string code, out string reason) {
            code = null;
            reason = null;
            if (host == null || shaft == null) { reason = "not-found"; return false; }
            var draft = StationModulePlacement.DraftOf(shaft);
            if (!StationLiftRules.TryTrim(draft, bottom, out int removedDoorLevel)) {
                reason = "lift-single-interval";
                return false;
            }
            var beforeRead = host.Coordinator?.CommittedRead;
            var local = beforeRead != null
                ? Metro.Persistence.StationLiftEdits.TryApplyLocal(beforeRead, draft, host.CurrentSourceId, out code,
                    removeDoorLevel: removedDoorLevel)
                : null;
            if (local != null) {
                if (!StationEditSession.TryApplyLocalRead(host, local, beforeRead, "trim lift", commandId, out _, out code)) {
                    reason = code;
                    return false;
                }
                return true;
            }
            var next = Metro.Persistence.StationLiftEdits.Apply(host.SaveDocument(), draft, out code,
                removeDoorLevel: removedDoorLevel);
            if (next == null) { reason = code; return false; }
            if (!StationEditSession.TryApplyPatch(host, next, "trim lift", commandId, out _, out code)) {
                reason = code;
                return false;
            }
            return true;
        }

        static bool Begin(StationGameHost host, StationWorldView world, Ray ray,
            in StationPickContext pickContext, bool hasRay, StationSceneHit hit, StationPointerEvent pointer,
            int button, out string code, out string reason) {
            code = null;
            reason = null;
            int interval = ArmedInterval();
            if (!TryResolveTarget(host?.Index, world, ray, pickContext, hasRay, hit, interval,
                    out var shaft, out var upperHalf)) {
                Reset();
                return false;
            }
            if (button == 2) {
                if (TryCommitTrim(host, shaft, bottom: !upperHalf, null, out code, out reason)) Reset();
                return true;
            }
            var aimed = StationLiftRules.PlanExtension(host.Index, shaft, upperHalf, interval);
            plan = aimed;
            extension = aimed != null;
            if (aimed == null || !aimed.Ok) {
                reason = aimed?.Reason ?? "occupied";
                return true;
            }
            var draft = aimed.Candidate;
            StationCellPatch carvePatch = null;
            // Automatically displace solid blocks/walls strictly inside the grown shaft's
            // `(lo, hi)` interior in the same atomic local commit (matching escalators/stairs).
            // Exclude the old shaft id so a downward extension does not keep protecting the
            // old base slab that is now an intermediate floor inside the shaft.
            var carveWrites = StationRampCarve.Carve(
                host.Index,
                new[] { StationModulePlacement.ToRecord(draft) },
                excludeModuleId: draft.Id,
                onlyExtraRuns: true);
            if (carveWrites.Count > 0) {
                carvePatch = new StationCellPatch();
                for (int i = 0; i < carveWrites.Count; i++) carvePatch.Writes.Add(carveWrites[i]);
            }
            var beforeRead = host.Coordinator?.CommittedRead;
            var local = beforeRead != null
                ? Metro.Persistence.StationLiftEdits.TryApplyLocal(beforeRead, draft, host.CurrentSourceId, out code, carvePatch)
                : null;
            if (local != null) {
                if (!StationEditSession.TryApplyLocalRead(host, local, beforeRead, "extend lift", null, out _, out code)) {
                    reason = code;
                    return true;
                }
                Reset();
                return true;
            }
            var next = Metro.Persistence.StationLiftEdits.Apply(host.SaveDocument(), draft, out code, carvePatch);
            if (next == null) { reason = code; return true; }
            if (!StationEditSession.TryApplyPatch(host, next, "extend lift", null, out _, out code)) {
                reason = code;
                return true;
            }
            Reset();
            return true;
        }

        static bool TryResolveTarget(StationIndex index, StationWorldView world, Ray ray,
            in StationPickContext pickContext, bool hasRay, StationSceneHit hit, int interval,
            out StationModuleRecord shaft, out bool upperHalf) {
            shaft = null;
            upperHalf = true;
            if (index == null || hit == null) return false;
            if (hasRay) {
                var prismShaft = StationScenePicker.PickLiftShaftInBounds(world, index, ray, pickContext, hit,
                    out var entryDoc);
                if (prismShaft != null) {
                    shaft = index.GetModule(prismShaft.Id) ?? prismShaft;
                    int lo = (int)Math.Round(Math.Min(shaft.From?.Z ?? shaft.Z, shaft.To?.Z ?? shaft.Z));
                    int hi = (int)Math.Round(Math.Max(shaft.From?.Z ?? shaft.Z, shaft.To?.Z ?? shaft.Z));
                    // The exterior entry point on the closed shaft prism (`[lo + 0.95, hi + 1]`)
                    // guarantees that aiming at the hollow bottom cap from underneath always falls
                    // in the lower half instead of hitting an upper interior triangle.
                    upperHalf = (entryDoc.Z - 1.0) >= (lo + hi) / 2.0;
                    return true;
                }
            }
            if (hit.HasModule && hit.ModuleWins && hit.Module != null) {
                if (string.Equals(hit.Module.Type, "lift", StringComparison.Ordinal)) {
                    shaft = index.GetModule(hit.Module.Id) ?? hit.Module;
                    int lo = (int)Math.Round(Math.Min(shaft.From?.Z ?? shaft.Z, shaft.To?.Z ?? shaft.Z));
                    int hi = (int)Math.Round(Math.Max(shaft.From?.Z ?? shaft.Z, shaft.To?.Z ?? shaft.Z));
                    // A rendered shaft spans document z = [lo + 1, hi + 1]; compare against its
                    // physical vertical midpoint (`(lo + hi) / 2 + 1`), keeping the midpoint in
                    // the upper half just like `EquipmentTool.liftHover`.
                    upperHalf = (hit.ModulePoint.Z - 1.0) >= (lo + hi) / 2.0;
                    return true;
                }
                var editCell = hit.EditCell;
                if (editCell.HasCell) {
                    shaft = StationLiftRules.LiftInColumnForExtension(index, editCell.X, editCell.Y, editCell.Z, interval, out upperHalf);
                    if (shaft != null) return true;
                }
            }
            if (hit.HasCell) {
                shaft = StationLiftRules.LiftInColumnForExtension(index, hit.Cell.X, hit.Cell.Y, hit.Cell.Z, interval, out upperHalf);
                if (shaft != null) return true;
            }
            if (hit.HasWorkPlane) {
                shaft = StationLiftRules.LiftInColumnForExtension(index, hit.WorkPlane.X, hit.WorkPlane.Y, hit.WorkPlane.Z, interval, out upperHalf);
                if (shaft != null) return true;
            } else if (hasRay && pickContext.EvaluateWorkPlane && ray.direction.sqrMagnitude > 1e-12f) {
                // When looking up from an empty lower storey, a ray aimed at the lower grid cell
                // directly beneath a shaft can continue upward and hit a distant upper-storey
                // slab or track, suppressing `hit.WorkPlane`. If the active work plane is strictly
                // closer than any scene hit and sits directly below a shaft, pick up the downward
                // extension there.
                var unitRay = new Ray(ray.origin, ray.direction.normalized);
                float planeY = StationCoordinates.Floor(hit.Level);
                var plane = new Plane(Vector3.up, new Vector3(0f, planeY, 0f));
                if (plane.Raycast(unitRay, out var planeDist) &&
                    planeDist >= pickContext.MinDistance && planeDist <= pickContext.MaxDistance && planeDist < 5000f &&
                    (!hit.HasCell || planeDist <= hit.CellDistance + 1e-4f) &&
                    (!hit.HasModule || planeDist <= hit.ModuleDistance + 1e-4f)) {
                    var worldPoint = unitRay.origin + unitRay.direction * planeDist;
                    var docPoint = StationCoordinates.WorldToDocument(worldPoint);
                    if (pickContext.Visibility == null || pickContext.Visibility.IsPointKept(docPoint)) {
                        int wx = Mathf.FloorToInt(docPoint.x);
                        int wy = Mathf.FloorToInt(docPoint.y);
                        var candidate = StationLiftRules.LiftInColumnForExtension(index, wx, wy, hit.Level, interval, out var candidateUpper);
                        if (candidate != null && !candidateUpper) {
                            int lo = (int)Math.Round(Math.Min(candidate.From?.Z ?? candidate.Z, candidate.To?.Z ?? candidate.Z));
                            if (lo > hit.Level) {
                                shaft = candidate;
                                upperHalf = false;
                                return true;
                            }
                        }
                    }
                }
            }
            return false;
        }
    }
}

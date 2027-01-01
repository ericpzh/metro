using System;
using System.Collections.Generic;
using Metro.Build;
using UnityEngine;

namespace Metro.App {
    /// <summary>
    /// Rectangular forest area brush (<c>tree-forest</c>) matching Web <c>ForestTool.ts</c>:
    /// left-drag fills a rectangle with varied tree species and density-controlled variable spacing
    /// (<c>sparse</c> / <c>medium</c> / <c>dense</c>) in one undo frame; right-drag removes existing
    /// trees inside the rectangle in one undo frame.
    /// </summary>
    public static class StationForestTool {
        public const float DragPixels = 4f;

        sealed class Gesture {
            public int Button;
            public bool Remove;
            public StationCellKey Anchor;
            public StationCellKey Target;
            public StationForestDensity Density;
            public int Seed;
            public int Axis;
            public float PressX, PressY;

            public bool Dragging(StationPointerEvent pointer) {
                float dx = pointer.X - PressX, dy = pointer.Y - PressY;
                return Mathf.Sqrt(dx * dx + dy * dy) > DragPixels;
            }
        }

        static Gesture gesture;
        static readonly List<StationPlacementPlan> accepted = new List<StationPlacementPlan>();
        static readonly List<StationPlacementPlan> refused = new List<StationPlacementPlan>();
        static StationCellKey aim;
        static bool hasAim;
        static int seedCounter = (Environment.TickCount & 0x7fffffff) | 1;
        static int hoverSeed = unchecked((int)0x51a7b3c9);

        static bool hasAimCache;
        static bool aimCacheHasGesture;
        static StationCellKey aimCacheAnchor;
        static StationCellKey aimCacheTarget;
        static StationForestDensity aimCacheDensity;
        static int aimCacheSeed;
        static bool aimCacheRemove;
        static int aimCacheAxis;
        static int aimCacheRevision;

        public static IReadOnlyList<StationPlacementPlan> Accepted => accepted;
        public static IReadOnlyList<StationPlacementPlan> Refused => refused;
        public static bool HasGesture => gesture != null;
        public static bool IsRemoving => gesture != null && gesture.Remove;

        public static bool IsArmed() =>
            string.Equals(StationToolSelection.Active, "module", StringComparison.Ordinal) &&
            StationForestBrush.IsForestPalette(StationToolSelection.Setting("moduleType"));

        public static StationForestDensity ArmedDensity() =>
            StationForestBrush.ParseDensity(StationToolSelection.Setting("forestDensity"));

        static int NextSeed() {
            unchecked {
                seedCounter = (seedCounter * 1664525 + 1013904223) & 0x7fffffff;
                if (seedCounter == 0) seedCounter = 1;
                return seedCounter;
            }
        }

        static void ClearAimCache() => hasAimCache = false;

        public static void Reset() {
            gesture = null;
            accepted.Clear();
            refused.Clear();
            hasAim = false;
            ClearAimCache();
        }

        public static void Cancel() => Reset();

        public static void Miss() {
            hasAim = false;
            ClearAimCache();
            accepted.Clear();
            refused.Clear();
            if (gesture == null) StationEditSession.Plan = null;
        }

        public static void Publish() {
            StationEditSession.Plan = accepted.Count > 0 ? accepted[0] : (refused.Count > 0 ? refused[0] : null);
            StationEditSession.Cells = null;
        }

        static StationCellKey ApplyAxisTile(StationSceneHit hit, StationCellKey raw, int axis) {
            if (axis == 0 || hit == null) return raw;
            var pt = hit.Point;
            var tiled = Metro.Sim.StationBlockAxis.AxisTile(axis, pt.X, pt.Y, raw.Z);
            return new StationCellKey(tiled.X, tiled.Y, tiled.Z);
        }

        static bool TryAimCell(StationSceneHit hit, Ray ray, out StationCellKey cell,
            bool remove = false, StationCellKey? removeAnchor = null, int axisOverride = -1) {
            cell = default;
            int axis = axisOverride >= 0 ? axisOverride : StationToolSelection.BuildAxis;
            if (hit != null) {
                if (remove && hit.HasModule && hit.ModuleWins && hit.Module != null &&
                    string.Equals(hit.Module.Type, "tree", StringComparison.Ordinal)) {
                    cell = new StationCellKey(hit.Module.X, hit.Module.Y, hit.Module.Z);
                    return true;
                }
                if (hit.HasCell) {
                    cell = ApplyAxisTile(hit, hit.CellKey, axis);
                    return true;
                }
                if (remove && removeAnchor.HasValue && hit.EditCell.HasCell) {
                    cell = ApplyAxisTile(hit, new StationCellKey(hit.EditCell.X, hit.EditCell.Y, removeAnchor.Value.Z), axis);
                    return true;
                }
            }
            if (remove && removeAnchor.HasValue &&
                StationCellTool.TryRayHorizontalCell(ray, removeAnchor.Value.Z + 1f, removeAnchor.Value.Z, out cell, axis)) {
                return true;
            }
            return false;
        }

        public static bool Begin(StationGameHost host, StationSceneHit hit, StationPointerEvent pointer,
            Ray ray, int button, out string reason) {
            reason = null;
            if (host?.Index == null) { reason = "no-session"; return false; }
            bool remove = button == 2;
            int gestureAxis = remove && hit != null && hit.HasModule && hit.ModuleWins && hit.Module != null &&
                string.Equals(hit.Module.Type, "tree", StringComparison.Ordinal)
                ? hit.Module.EffectiveAxisDegrees
                : StationToolSelection.BuildAxis;
            if (!TryAimCell(hit, ray, out var cell, remove, null, gestureAxis)) { reason = "no-cell"; return false; }
            int seed = remove ? 0 : NextSeed();
            if (seed != 0) hoverSeed = seed;
            gesture = new Gesture {
                Button = button,
                Remove = remove,
                Anchor = cell,
                Target = cell,
                Density = ArmedDensity(),
                Seed = seed,
                Axis = gestureAxis,
                PressX = pointer.X,
                PressY = pointer.Y,
            };
            aim = cell;
            hasAim = true;
            ClearAimCache();
            Plan(host, pointer);
            return true;
        }

        public static void AimAt(StationGameHost host, StationSceneHit hit, Ray ray, StationPointerEvent pointer) {
            if (host?.Index == null) return;
            if (gesture != null) {
                int activeAxis = gesture.Remove ? gesture.Axis : StationToolSelection.BuildAxis;
                gesture.Axis = activeAxis;
                if (TryAimCell(hit, ray, out var cell, gesture.Remove, gesture.Anchor, activeAxis)) {
                    gesture.Target = gesture.Dragging(pointer)
                        ? new StationCellKey(cell.X, cell.Y, gesture.Anchor.Z)
                        : gesture.Anchor;
                }
                gesture.Density = ArmedDensity();
                Plan(host, pointer);
                return;
            }
            if (!IsArmed()) {
                Miss();
                return;
            }
            if (!TryAimCell(hit, ray, out var hoverCell)) {
                Miss();
                return;
            }
            aim = hoverCell;
            hasAim = true;
            Plan(host, pointer);
        }

        public static bool Finish(StationGameHost host, StationSceneHit hit, StationPointerEvent pointer,
            Ray ray, out string code, out string reason) {
            code = null;
            reason = null;
            var current = gesture;
            gesture = null;
            ClearAimCache();
            if (current == null) { reason = "no-gesture"; return false; }
            if (host?.Index == null) { reason = "no-session"; return false; }
            int activeAxis = current.Remove ? current.Axis : StationToolSelection.BuildAxis;
            current.Axis = activeAxis;
            if (TryAimCell(hit, ray, out var cell, current.Remove, current.Anchor, activeAxis)) {
                current.Target = current.Dragging(pointer)
                    ? new StationCellKey(cell.X, cell.Y, current.Anchor.Z)
                    : current.Anchor;
            }
            current.Density = ArmedDensity();
            var laFinish = activeAxis != 0 ? Metro.Sim.StationBlockAxis.AxisAddress(activeAxis, current.Anchor.X, current.Anchor.Y, current.Anchor.Z, inverse: true)
                                           : new Metro.Sim.AxisGridTile(current.Anchor.X, current.Anchor.Y, current.Anchor.Z);
            var lbFinish = activeAxis != 0 ? Metro.Sim.StationBlockAxis.AxisAddress(activeAxis, current.Target.X, current.Target.Y, current.Target.Z, inverse: true)
                                           : new Metro.Sim.AxisGridTile(current.Target.X, current.Target.Y, current.Target.Z);
            long area = (long)(Math.Abs(lbFinish.X - laFinish.X) + 1) *
                        (Math.Abs(lbFinish.Y - laFinish.Y) + 1);
            if (!current.Remove && area > StationCellPlanner.MaxDragCells) {
                reason = "over-limit";
                PlanGesture(host, current);
                return false;
            }
            PlanGesture(host, current);
            var patch = new StationCellPatch();
            if (current.Remove) {
                var taken = new HashSet<string>(StringComparer.Ordinal);
                foreach (var plan in accepted) {
                    if (plan?.Candidate == null) continue;
                    if (!taken.Add(plan.Candidate.Id)) continue;
                    patch.RemoveModuleIds.Add(plan.Candidate.Id);
                    patch.Changed++;
                }
                if (patch.RemoveModuleIds.Count == 0) {
                    reason = "no-trees-to-remove";
                    return false;
                }
            } else {
                if (accepted.Count == 0) {
                    reason = refused.Count > 0 && !string.IsNullOrEmpty(refused[0].Reason)
                        ? refused[0].Reason
                        : "no-forest-to-place";
                    return false;
                }
                foreach (var plan in accepted) {
                    if (plan?.Candidate == null) continue;
                    patch.AddModule(plan.Candidate);
                }
            }
            if (!StationEditSession.TryApplyCells(host, patch,
                    current.Remove ? "remove trees" : "place forest", null, out _, out code)) {
                reason = code;
                return false;
            }
            if (!current.Remove) hoverSeed = NextSeed();
            Reset();
            return true;
        }

        static void Plan(StationGameHost host, StationPointerEvent pointer) {
            int rev = host.CurrentRevision;
            if (gesture != null) {
                if (hasAimCache && aimCacheHasGesture &&
                    aimCacheAnchor == gesture.Anchor && aimCacheTarget == gesture.Target &&
                    aimCacheDensity == gesture.Density && aimCacheSeed == gesture.Seed &&
                    aimCacheRemove == gesture.Remove && aimCacheAxis == gesture.Axis && aimCacheRevision == rev) {
                    return;
                }
                PlanGesture(host, gesture);
                hasAimCache = true;
                aimCacheHasGesture = true;
                aimCacheAnchor = gesture.Anchor;
                aimCacheTarget = gesture.Target;
                aimCacheDensity = gesture.Density;
                aimCacheSeed = gesture.Seed;
                aimCacheRemove = gesture.Remove;
                aimCacheAxis = gesture.Axis;
                aimCacheRevision = rev;
                return;
            }
            if (!hasAim) {
                accepted.Clear();
                refused.Clear();
                return;
            }
            var density = ArmedDensity();
            int hoverAxis = StationToolSelection.BuildAxis;
            if (hasAimCache && !aimCacheHasGesture &&
                aimCacheTarget == aim && aimCacheDensity == density &&
                aimCacheSeed == hoverSeed && !aimCacheRemove && aimCacheAxis == hoverAxis && aimCacheRevision == rev) {
                return;
            }
            var hover = new Gesture {
                Anchor = aim,
                Target = aim,
                Density = density,
                Seed = hoverSeed,
                Axis = hoverAxis,
                Remove = false,
            };
            PlanGesture(host, hover);
            hasAimCache = true;
            aimCacheHasGesture = false;
            aimCacheAnchor = aim;
            aimCacheTarget = aim;
            aimCacheDensity = density;
            aimCacheSeed = hoverSeed;
            aimCacheRemove = false;
            aimCacheAxis = hoverAxis;
            aimCacheRevision = rev;
        }

        static void PlanGesture(StationGameHost host, Gesture current) {
            accepted.Clear();
            refused.Clear();
            if (host?.Index == null) return;
            int axis = current.Axis;
            var la = axis != 0 ? Metro.Sim.StationBlockAxis.AxisAddress(axis, current.Anchor.X, current.Anchor.Y, current.Anchor.Z, inverse: true)
                               : new Metro.Sim.AxisGridTile(current.Anchor.X, current.Anchor.Y, current.Anchor.Z);
            var lb = axis != 0 ? Metro.Sim.StationBlockAxis.AxisAddress(axis, current.Target.X, current.Target.Y, current.Target.Z, inverse: true)
                               : new Metro.Sim.AxisGridTile(current.Target.X, current.Target.Y, current.Target.Z);
            if (current.Remove) {
                int z = current.Anchor.Z;
                int minX = Math.Min(la.X, lb.X);
                int maxX = Math.Max(la.X, lb.X);
                int minY = Math.Min(la.Y, lb.Y);
                int maxY = Math.Max(la.Y, lb.Y);
                foreach (var mod in host.Index.Document.Modules) {
                    if (mod == null || !string.Equals(mod.Type, "tree", StringComparison.Ordinal)) continue;
                    if (mod.Z != z || mod.EffectiveAxisDegrees != axis) continue;
                    int mx = mod.X, my = mod.Y;
                    if (axis != 0) {
                        var mLocal = Metro.Sim.StationBlockAxis.AxisAddress(axis, mx, my, z, inverse: true);
                        mx = mLocal.X; my = mLocal.Y;
                    }
                    if (mx < minX || mx > maxX || my < minY || my > maxY) continue;
                    var removal = new StationPlacementPlan { Candidate = StationModulePlacement.DraftOf(mod) };
                    removal.CellX = mod.X;
                    removal.CellY = mod.Y;
                    removal.CellZ = mod.Z;
                    accepted.Add(removal);
                }
                return;
            }

            long area = (long)(Math.Abs(lb.X - la.X) + 1) *
                        (Math.Abs(lb.Y - la.Y) + 1);
            if (area > StationCellPlanner.MaxDragCells) return;

            var planned = StationForestBrush.Plan(
                new StationCellKey(la.X, la.Y, current.Anchor.Z),
                new StationCellKey(lb.X, lb.Y, current.Anchor.Z),
                current.Density, current.Seed);
            var taken = new HashSet<string>(StringComparer.Ordinal);
            int nextNum = host.Index.Document.ModuleCount + 1;

            for (int i = 0; i < planned.Count; i++) {
                var item = planned[i];
                int wx = item.X, wy = item.Y, wz = item.Z;
                if (axis != 0) {
                    var wt = Metro.Sim.StationBlockAxis.AxisAddress(axis, item.X, item.Y, item.Z, inverse: false);
                    wx = wt.X; wy = wt.Y; wz = wt.Z;
                }
                var request = new StationPlacementRequest {
                    ToolType = item.PaletteId,
                    Rotation = item.Rotation,
                    Axis = axis,
                    Hit = new StationPlacementHit(wx, wy, wz, wx, wy, wz, false,
                        new StationPoint(wx + 0.5, wy + 0.5, wz + 1), wz + 1, new StationPoint(0, 0, 1)),
                };
                var resolved = StationModulePlacement.Resolve(host.Index, request);
                if (resolved?.Candidate == null) continue;
                while (host.Index.GetModule("tree-" + nextNum) != null || !taken.Add("tree-" + nextNum)) nextNum++;
                resolved.Candidate.Id = "tree-" + nextNum++;
                if (resolved.Ok) accepted.Add(resolved);
                else refused.Add(resolved);
            }

            // When at least one tree can be planted in the dragged area, show only the valid trees
            // cleanly (matching Web ForestTool.ts); keep refused candidates only when nothing fits.
            if (accepted.Count > 0) refused.Clear();
        }
    }
}

using System;
using System.Collections.Generic;
using Metro.Build;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace Metro.App {
    /// <summary>
    /// One tile gesture's aimed patch: the cells it paves (or unpaves), the cells it refuses and
    /// why. What the tint draws and what the release commits are the same plan
    /// (<see cref="StationSurfacePlanner"/>), so a tinted tile can never turn into a refusal.
    /// </summary>
    public sealed class StationSurfacePreview {
        /// <summary>The cells whose finish the release changes.</summary>
        public readonly List<StationCellKey> Cells = new List<StationCellKey>();
        /// <summary>The covered cells the tile rules refuse.</summary>
        public readonly List<StationCellKey> Refused = new List<StationCellKey>();
        /// <summary>The covered cells that already read that way.</summary>
        public readonly List<StationCellKey> Skipped = new List<StationCellKey>();
        /// <summary>Placed surface module ids the erase gesture would remove.</summary>
        public readonly List<string> RemoveModuleIds = new List<string>();
        /// <summary>Accepted surface drafts (including any clipped `patches` from multi-angle joins).</summary>
        public readonly List<StationEditDraft> Adds = new List<StationEditDraft>();
        public StationCellKey Anchor;
        /// <summary>`sidewalk` or `lawn`.</summary>
        public string Type = "";
        /// <summary>Sidewalk variant (`""` for classic or lawn).</summary>
        public string Variant = "";
        /// <summary>True when a sidewalk tile is flush/material-like (4 mm, no lift).</summary>
        public bool Flat;
        public bool Erase;
        /// <summary>The first refusal's code (`floor`, `occupied`, `opening`, `track`, …).</summary>
        public string Notice = "";
        /// <summary>The footprint badge, in metres (1 cell = 1 m), populated during an active drag.</summary>
        public int Length, Width;

        public bool HasPlan => Cells.Count > 0 || Refused.Count > 0 || Notice.Length > 0 || (Length > 0 && Width > 0);

        public JObject ToJson() {
            if (!HasPlan) return null;
            var json = new JObject {
                ["type"] = Type ?? "",
                ["erase"] = Erase,
                ["anchor"] = new JArray(Anchor.X, Anchor.Y, Anchor.Z),
                ["notice"] = Notice ?? "",
            };
            if (!string.IsNullOrEmpty(Variant)) json["variant"] = Variant;
            if (Flat) json["flat"] = true;
            if (Length > 0 && Width > 0) {
                json["measure"] = new JObject { ["length"] = Length, ["width"] = Width };
            }
            json["cells"] = CellsJson(Cells);
            json["refused"] = CellsJson(Refused);
            return json;
        }

        static JArray CellsJson(List<StationCellKey> cells) {
            var array = new JArray();
            foreach (var cell in cells) array.Add(new JArray(cell.X, cell.Y, cell.Z));
            return array;
        }
    }

    /// <summary>
    /// The 人行道 / 草坪 tile brushes (plan 27 §5): a press anchors, a deliberate drag paves the
    /// rectangle it covers, and the secondary button takes the same finish up again. One finish
    /// per tile — laying 草坪 over 人行道 **replaces** it — and a tile needs real floor under it
    /// with a free course above, exactly the outdoor branch of the reference's placement rules.
    ///
    /// The brush is the 设备 palette's own `moduleType` (`sidewalk` / `lawn`), so a tile tile
    /// arms it the same way a bench does; no second vocabulary.
    /// </summary>
    public static class StationSurfaceTool {
        static StationSurfaceGesture gesture;
        static StationSurfacePreview preview = new StationSurfacePreview();
        static bool hasAimCache;
        static bool aimCacheHasGesture;
        static StationCellKey aimCacheAnchor;
        static StationCellKey aimCacheTarget;
        static int aimCacheRevision;
        static string aimCacheType = "";
        static bool aimCacheFlat;
        static bool aimCacheErase;
        static int aimCacheRotation;
        static int aimCacheLineSpacing;
        static int aimCacheAxis;

        public static StationSurfacePreview Preview => preview;
        public static bool HasGesture => gesture != null;
        public static bool IsErasing => gesture != null && gesture.Erase;

        static void ClearAimCache() => hasAimCache = false;

        sealed class StationSurfaceGesture {
            public StationCellKey Anchor;
            public int Button;
            public string Type = "";
            public bool Flat;
            public bool Erase;
            public int Rotation;
            public int LineSpacing;
            public int Axis;
            public float PressX, PressY;
            public double PressTimeMs;
            public int Revision;
        }

        /// <summary>The armed finish palette id from the 设备 palette, or "" when the palette holds a piece.</summary>
        public static string ArmedType() {
            var type = StationToolSelection.Setting("moduleType");
            return StationSurfaceRules.IsSurfacePalette(type) ? type : "";
        }

        /// <summary>True when a sidewalk brush is currently set to flush/material-like mode.</summary>
        public static bool ArmedFlat() => StationToolSelection.SettingBool("sidewalkFlat", false);

        /// <summary>Clamped 间隔 (0..6 empty blocks) armed on the surface brush.</summary>
        public static int ArmedLineSpacing() => StationModuleRuns.ClampSpacing(StationToolSelection.SettingInt("lineSpacing", 0));

        static List<StationCellKey> DragCells(StationSurfaceGesture active, StationCellKey target) {
            if (active.Anchor == target) return new List<StationCellKey> { active.Anchor };
            int axis = active.Erase ? active.Axis : StationToolSelection.BuildAxis;
            if (!active.Erase && active.LineSpacing > 0) {
                var end = new StationCellKey(target.X, target.Y, active.Anchor.Z);
                return StationModuleRuns.LineAnchors(active.Anchor, end, 1 + active.LineSpacing, axis);
            }
            return StationCellPlanner.RectCells(active.Anchor, target, active.Anchor.Z, false, axis);
        }

        /// <summary>True while the committed tool is the 设备 palette with a tile finish armed.</summary>
        public static bool IsArmed() =>
            string.Equals(StationToolSelection.Active, "module", StringComparison.Ordinal) && ArmedType().Length > 0;

        public static void Reset() {
            gesture = null;
            ClearAimCache();
            preview = new StationSurfacePreview();
            StationEditSession.Surface = null;
        }

        static StationCellKey ApplyAxisTile(StationSceneHit hit, StationCellKey raw, int axis) {
            if (axis == 0 || hit == null) return raw;
            var pt = hit.Point;
            var tiled = Metro.Sim.StationBlockAxis.AxisTile(axis, pt.X, pt.Y, raw.Z);
            return new StationCellKey(tiled.X, tiled.Y, tiled.Z);
        }

        static bool TrySurfaceCell(StationSceneHit hit, out StationCellKey cell,
            StationSurfaceGesture active = null, Ray ray = default, int axisOverride = -1) {
            cell = default;
            int axis = axisOverride >= 0
                ? axisOverride
                : (active != null ? (active.Erase ? active.Axis : StationToolSelection.BuildAxis) : StationToolSelection.BuildAxis);
            if (hit != null) {
                if (hit.HasModule && hit.ModuleWins && hit.Module != null &&
                    StationSurfaceRules.IsSurface(hit.Module.Type)) {
                    cell = active != null && active.Erase
                        ? new StationCellKey(hit.Module.X, hit.Module.Y, hit.Module.Z)
                        : (axis != 0 ? ApplyAxisTile(hit, new StationCellKey(hit.Module.X, hit.Module.Y, hit.Module.Z), axis)
                                     : new StationCellKey(hit.Module.X, hit.Module.Y, hit.Module.Z));
                    return true;
                }
                if (hit.HasCell && (active != null || StationFootprints.FacesCellTop(hit.Cell))) {
                    cell = ApplyAxisTile(hit, hit.CellKey, axis);
                    return true;
                }
                if (active != null && active.Erase && hit.EditCell.HasCell) {
                    cell = ApplyAxisTile(hit, new StationCellKey(hit.EditCell.X, hit.EditCell.Y, active.Anchor.Z), axis);
                    return true;
                }
            }
            if (active != null && active.Erase &&
                StationCellTool.TryRayHorizontalCell(ray, active.Anchor.Z + 1f, active.Anchor.Z, out cell, axis)) {
                return true;
            }
            return false;
        }

        /// <summary>Arm a tile gesture from one press, or say why the press paves nothing.</summary>
        public static bool Begin(StationGameHost host, StationSceneHit hit, StationPointerEvent pointer,
            int button, out string reason, string surfaceTypeOverride = null) {
            reason = null;
            var world = StationCellTool.World(host);
            if (world == null) { reason = "no-session"; return false; }
            bool erase = button == 2;
            int gestureAxis = StationToolSelection.BuildAxis;
            if (erase && hit != null && hit.HasModule && hit.ModuleWins && hit.Module != null &&
                StationSurfaceRules.IsSurface(hit.Module.Type)) {
                gestureAxis = hit.Module.EffectiveAxisDegrees;
            }
            if (!TrySurfaceCell(hit, out var cell, axisOverride: erase ? 0 : gestureAxis)) { reason = "no-cell"; return false; }
            var type = !string.IsNullOrEmpty(surfaceTypeOverride) && StationSurfaceRules.IsSurfacePalette(surfaceTypeOverride)
                ? surfaceTypeOverride
                : ArmedType();
            if (type.Length == 0) { reason = "no-tile"; return false; }
            var surfaceType = StationSurfaceRules.SurfaceTypeOf(type);
            var variant = string.Equals(surfaceType, "sidewalk", StringComparison.Ordinal)
                ? StationSurfaceRules.SidewalkVariantOf(type)
                : StationSurfaceRules.LawnVariantOf(type);
            bool flat = ArmedFlat();
            if (erase) {
                // The tile brush's secondary press only takes **its own** finish up: a 人行道
                // brush does not lift the 草坪 beside it, and plain floor has nothing to lift
                // (`TileEquipmentTool`'s `picked?.type !== brush` refusal).
                var held = (hit != null && hit.HasModule && hit.ModuleWins && hit.Module != null &&
                    StationSurfaceRules.IsSurface(hit.Module.Type))
                    ? hit.Module
                    : StationSurfacePlanner.ModuleAt(host.Index, cell.X, cell.Y, cell.Z, gestureAxis)
                        ?? StationSurfacePlanner.ModuleAt(host.Index, cell.X, cell.Y, cell.Z);
                if (held == null || !string.Equals(held.Type, surfaceType, StringComparison.Ordinal)) {
                    preview = new StationSurfacePreview { Anchor = cell, Type = surfaceType, Variant = variant, Flat = flat, Erase = true, Notice = "no-surface" };
                    StationEditSession.Surface = preview;
                    reason = "no-surface";
                    return false;
                }
                cell = new StationCellKey(held.X, held.Y, held.Z);
                gestureAxis = held.EffectiveAxisDegrees;
            }
            StationEditSession.Cells = null;
            gesture = new StationSurfaceGesture {
                Anchor = cell,
                Button = button,
                Type = type,
                Flat = flat,
                Erase = erase,
                Rotation = StationToolSelection.SettingInt("rotation", 0),
                LineSpacing = erase ? 0 : ArmedLineSpacing(),
                Axis = gestureAxis,
                PressX = pointer.X,
                PressY = pointer.Y,
                PressTimeMs = pointer.TimeMs,
                Revision = host.CurrentRevision,
            };
            Aim(host, hit, pointer, true);
            return true;
        }

        /// <summary>Re-aim the brush at one fresh hit (a move, or a re-aimed cached pointer).</summary>
        public static void Aim(StationGameHost host, StationSceneHit hit, StationPointerEvent pointer,
            bool fresh = false, Ray ray = default) {
            var world = StationCellTool.World(host);
            if (world == null) return;
            if (gesture == null) {
                var type = ArmedType();
                if (type.Length == 0 || !TrySurfaceCell(hit, out var hoverCell)) {
                    ClearAimCache();
                    preview = new StationSurfacePreview();
                    return;
                }
                bool flat = ArmedFlat();
                int hoverAxis = StationToolSelection.BuildAxis;
                int rev = host.CurrentRevision;
                if (!fresh && hasAimCache && !aimCacheHasGesture && aimCacheTarget == hoverCell &&
                    aimCacheRevision == rev && aimCacheFlat == flat && !aimCacheErase && aimCacheAxis == hoverAxis &&
                    string.Equals(aimCacheType, type, StringComparison.Ordinal)) {
                    StationEditSession.Surface = preview;
                    return;
                }
                var plan = StationSurfacePlanner.Plan(host.Index, world, new[] { hoverCell }, type, 0, false, null, flat, hoverAxis);
                preview = PreviewOf(plan, hoverCell);
                StationEditSession.Surface = preview;
                hasAimCache = true;
                aimCacheHasGesture = false;
                aimCacheAnchor = hoverCell;
                aimCacheTarget = hoverCell;
                aimCacheRevision = rev;
                aimCacheType = type;
                aimCacheFlat = flat;
                aimCacheErase = false;
                aimCacheRotation = 0;
                aimCacheLineSpacing = 0;
                aimCacheAxis = hoverAxis;
                return;
            }
            int activeAxis = gesture.Erase ? gesture.Axis : StationToolSelection.BuildAxis;
            if (!TrySurfaceCell(hit, out var aimCell, gesture, ray, activeAxis)) return;
            int gestureRev = host.CurrentRevision;
            if (!fresh && hasAimCache && aimCacheHasGesture && aimCacheAnchor == gesture.Anchor &&
                aimCacheTarget == aimCell && aimCacheRevision == gestureRev &&
                aimCacheFlat == gesture.Flat && aimCacheErase == gesture.Erase &&
                aimCacheRotation == gesture.Rotation && aimCacheLineSpacing == gesture.LineSpacing &&
                aimCacheAxis == activeAxis &&
                string.Equals(aimCacheType, gesture.Type, StringComparison.Ordinal)) {
                StationEditSession.Surface = preview;
                return;
            }
            var cells = DragCells(gesture, aimCell);
            var dragged = StationSurfacePlanner.Plan(host.Index, world, cells, gesture.Type, gesture.Rotation, gesture.Erase, null, gesture.Flat, activeAxis);
            SurfaceMeasure(gesture, aimCell, activeAxis, out int length, out int width);
            preview = PreviewOf(dragged, gesture.Anchor, length, width);
            StationEditSession.Surface = preview;
            hasAimCache = true;
            aimCacheHasGesture = true;
            aimCacheAnchor = gesture.Anchor;
            aimCacheTarget = aimCell;
            aimCacheRevision = gestureRev;
            aimCacheType = gesture.Type;
            aimCacheFlat = gesture.Flat;
            aimCacheErase = gesture.Erase;
            aimCacheRotation = gesture.Rotation;
            aimCacheLineSpacing = gesture.LineSpacing;
            aimCacheAxis = activeAxis;
        }

        /// <summary>
        /// Commit the gesture: one cell patch through <c>StationEditSession.TryApplyCells</c>, so
        /// the revision, the undo frame and the redo clear are the same as every other edit.
        /// </summary>
        public static bool Finish(StationGameHost host, StationSceneHit hit, StationPointerEvent pointer,
            out string code, out string reason, Ray ray = default) {
            code = null;
            reason = null;
            var current = gesture;
            gesture = null;
            ClearAimCache();
            if (current == null) { reason = "no-gesture"; return false; }
            var world = StationCellTool.World(host);
            if (world == null) { reason = "no-session"; return false; }
            if (current.Revision != host.CurrentRevision) {
                preview = new StationSurfacePreview();
                StationEditSession.Surface = null;
                reason = "stale-revision";
                return false;
            }
            int activeAxis = current.Erase ? current.Axis : StationToolSelection.BuildAxis;
            var target = TrySurfaceCell(hit, out var releaseCell, current, ray, activeAxis) ? releaseCell : current.Anchor;
            var cells = DragCells(current, target);
            var plan = StationSurfacePlanner.Plan(host.Index, world, cells, current.Type, current.Rotation, current.Erase, null, current.Flat, activeAxis);
            if (!plan.HasWork) {
                reason = plan.Reason.Length > 0 ? plan.Reason : current.Erase ? "no-surface" : "nothing-to-do";
                preview = new StationSurfacePreview();
                StationEditSession.Surface = null;
                return false;
            }
            var label = current.Erase ? "remove paving" : "pave";
            if (!StationEditSession.TryApplyCells(host, plan.ToPatch(), label, null, out _, out code)) {
                reason = code;
                return false;
            }
            StationCellTool.ForgetWorld();
            preview = new StationSurfacePreview();
            StationEditSession.Surface = null;
            return true;
        }

        public static void Cancel() {
            gesture = null;
            ClearAimCache();
            preview = new StationSurfacePreview();
            StationEditSession.Surface = null;
        }

        public static void Leave() {
            if (gesture != null) return;
            ClearAimCache();
            preview = new StationSurfacePreview();
            StationEditSession.Surface = null;
        }

        /// <summary>Publish the aimed patch into the session snapshot.</summary>
        public static void Publish() => StationEditSession.Surface = preview.HasPlan ? preview : null;

        /// <summary>The tile's own tint: paving reads by sidewalk style, lawn green, a refusal red.</summary>
        public static int ColourFor(string type, bool erase) => ColourFor(type, "", erase);

        /// <summary>The tile's own tint for a specific surface kind and variant.</summary>
        public static int ColourFor(string type, string variant, bool erase) {
            if (erase) return 0xff7a7a;
            if (string.Equals(type, "lawn", StringComparison.Ordinal)) {
                return StationSurfaceRules.NormalizeLawnVariant(variant) switch {
                    "striped" => 0x5c963d,
                    "clover" => 0x3e7438,
                    "meadow" => 0x749f46,
                    "dry" => 0x999249,
                    "stepping-stone" => 0x8ea36d,
                    "grass-paver" => 0x8fa07c,
                    _ => 0x6b9343,
                };
            }
            return StationSurfaceRules.NormalizeSidewalkVariant(variant) switch {
                "granite" => 0xc8d0d6,
                "slate" => 0x6c7580,
                "warm-stone" => 0xd4c29c,
                "red-brick" => 0xc4725a,
                "rose-granite" => 0xcfa8a2,
                "basketweave" => 0xc0b8a8,
                "cobble" => 0xa09990,
                "checker" => 0xa8b0b8,
                "stripe" => 0x9ea7b0,
                _ => 0x9fb0c0,
            };
        }

        static void SurfaceMeasure(StationSurfaceGesture active, StationCellKey target, int axis, out int length, out int width) {
            var a = axis != 0 ? Metro.Sim.StationBlockAxis.AxisAddress(axis, active.Anchor.X, active.Anchor.Y, active.Anchor.Z, inverse: true)
                              : new Metro.Sim.AxisGridTile(active.Anchor.X, active.Anchor.Y, active.Anchor.Z);
            var b = axis != 0 ? Metro.Sim.StationBlockAxis.AxisAddress(axis, target.X, target.Y, target.Z, inverse: true)
                              : new Metro.Sim.AxisGridTile(target.X, target.Y, target.Z);
            if (!active.Erase && active.LineSpacing > 0) {
                int lineAxis = StationModuleRuns.LineAxis(new StationCellKey(a.X, a.Y, a.Z), new StationCellKey(b.X, b.Y, b.Z));
                length = lineAxis == 0 ? Math.Abs(b.X - a.X) + 1 : 1;
                width = lineAxis == 1 ? Math.Abs(b.Y - a.Y) + 1 : 1;
                return;
            }
            length = Math.Abs(b.X - a.X) + 1;
            width = Math.Abs(b.Y - a.Y) + 1;
        }

        static StationSurfacePreview PreviewOf(StationSurfacePlan plan, StationCellKey anchor, int length = 0, int width = 0) {
            var preview = new StationSurfacePreview {
                Anchor = anchor,
                Type = plan.Type,
                Variant = plan.Variant ?? "",
                Flat = plan.Flat,
                Erase = plan.Erase,
                Notice = plan.Reason ?? "",
                Length = length,
                Width = width,
            };
            preview.Cells.AddRange(plan.Accepted);
            preview.Refused.AddRange(plan.Refused);
            preview.Skipped.AddRange(plan.Skipped);
            preview.RemoveModuleIds.AddRange(plan.RemoveModuleIds);
            preview.Adds.AddRange(plan.Adds);
            return preview;
        }
    }
}

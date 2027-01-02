using System;
using System.Collections.Generic;
using Metro.Sim;

namespace Metro.Build {
    /// <summary>
    /// One placement run's verdict: the panels the release will lay and the cells it refuses.
    /// It is what a 围栏 / 盲道 / floor-mark drag previews and what its release commits, so the
    /// ghost and the commit cannot disagree (plan 27 §5).
    /// </summary>
    public sealed class StationModuleRunPlan {
        /// <summary>The candidates the release will place, in run order.</summary>
        public readonly List<StationEditDraft> Accepted = new List<StationEditDraft>();
        /// <summary>The cells a run candidate occupies, parallel to <see cref="Accepted"/>.</summary>
        public readonly List<StationCellKey> AcceptedCells = new List<StationCellKey>();
        /// <summary>The cells the run refuses, for the red boxes.</summary>
        public readonly List<StationCellKey> Blocked = new List<StationCellKey>();
        /// <summary>Placed pieces standing in the way, boxed in red beside the refusal.</summary>
        public readonly List<string> ColliderIds = new List<string>();
        /// <summary>The first refusal's code, for a notice line.</summary>
        public string Reason = "";
        /// <summary>`add` for a fresh run, `remove` for the erase direction.</summary>
        public string Kind = "add";
        /// <summary>Modules the run would remove (an erase drag lifts same-type panels).</summary>
        public readonly List<string> RemoveIds = new List<string>();
        /// <summary>Effective quarter-turn applied to candidates in this run.</summary>
        public int EffectiveRotation;
        /// <summary>Effective anchor pitch in whole cells (`span + lineSpacing`).</summary>
        public int Step = 1;

        public bool HasWork => Accepted.Count > 0 || RemoveIds.Count > 0;
        public bool Ok => Accepted.Count > 0 && Blocked.Count == 0;
    }

    /// <summary>
    /// The catalogue's **run** tools (plan 27 §5, plan 37 §5.4): a dragged line of one family
    /// rather than one piece per press, consuming the rail's <c>lineSpacing</c> (0..6 empty blocks
    /// between pieces) with the Web <c>linePlacement.ts</c> pitch and axis rules.
    ///
    /// Preview, release, and matching erase all share <see cref="RunSlots"/> so a nonzero gap
    /// yields the exact same anchor cells across all three gestures and commits as one undoable
    /// operation.
    /// </summary>
    public static class StationModuleRuns {
        /// <summary>Maximum allowed empty-block gap (`sim/lineSpacing.ts`: 0..6).</summary>
        public const int MaxLineSpacing = 6;
        /// <summary>`sim/tvs.ts:TV_MODEL_WIDTH`: drawn width of a ceiling TV in metres.</summary>
        public const double TvModelWidth = 1.56;

        /// <summary>The families whose canvas gesture lays a dragged run.</summary>
        static readonly HashSet<string> LineFamilies = new HashSet<string>(StringComparer.Ordinal) {
            "fence", "tactile", "floor-mark",
        };

        /// <summary>Palette IDs excluded from `lineSpacing` (`catalog.ts:LINE_PLACEMENT_EXCLUDED`).</summary>
        static readonly HashSet<string> SpacingExcluded = new HashSet<string>(StringComparer.Ordinal) {
            "road", "bridge", "track", "lift", "psd-end-cover",
        };

        /// <summary>Types excluded from generic right-drag line delete (`sim/lineDeletion.ts`).</summary>
        static readonly HashSet<string> LineDeleteExcluded = new HashSet<string>(StringComparer.Ordinal) {
            "shop", "booth", "retail", "track", "platform-edge", "exit", "stair",
            "escalator", "walkway", "lift", "roof", "road", "parking-lot", "parked-vehicle",
            "tactile", "sidewalk", "lawn",
        };

        /// <summary>Clamp a raw <c>lineSpacing</c> setting onto the 0..6 ladder (`sim/lineSpacing.ts`).</summary>
        public static int ClampSpacing(int value) => value < 0 ? 0 : value > MaxLineSpacing ? MaxLineSpacing : value;

        /// <summary>True when this module type is laid as a dragged run.</summary>
        public static bool IsLineType(string type) => !string.IsNullOrEmpty(type) && LineFamilies.Contains(type);

        /// <summary>
        /// True when the armed palette id is a legacy continuous run family (`fence`, `tactile`,
        /// `floor-mark`, `court-divider`). For the full set of draggable palettes (matching Web
        /// `supportsLinePlacement`), see <see cref="SupportsDragPlacement"/>.
        /// </summary>
        public static bool IsLinePalette(string paletteId) {
            if (string.IsNullOrEmpty(paletteId)) return false;
            if (string.Equals(paletteId, "court-divider", StringComparison.Ordinal)) return true;
            return StationModuleFamilies.TryParse(paletteId, "", 0, out var family) && IsLineType(family.Type);
        }

        /// <summary>
        /// True when a palette id supports press-and-drag line placement and right-drag line
        /// removal in the equipment tool (every creatable <see cref="SupportsLineSpacing"/> palette
        /// plus continuous <see cref="IsLinePalette"/> runs such as tactile paths).
        /// </summary>
        public static bool SupportsDragPlacement(string paletteId) {
            if (string.IsNullOrEmpty(paletteId)) return false;
            if (StationSurfaceRules.IsSurfacePalette(paletteId)) return false;
            if (!SupportsLineSpacing(paletteId) && !IsLinePalette(paletteId)) return false;
            return StationModuleFamilies.TryParse(paletteId, "", 0, out _);
        }

        /// <summary>
        /// True when a palette id owns right-drag line removal in the equipment tool: every
        /// <see cref="SupportsDragPlacement"/> palette plus snapped loose pieces (`sign-bracket`,
        /// `psd-end-cover`) whose placed modules are line-deletable.
        /// </summary>
        public static bool SupportsRightDragDelete(string paletteId) =>
            SupportsDragPlacement(paletteId) ||
            string.Equals(paletteId, "sign-bracket", StringComparison.Ordinal) ||
            string.Equals(paletteId, "psd-end-cover", StringComparison.Ordinal);

        /// <summary>
        /// True for run families whose right-drag erase removes only matching type/variant records
        /// (`fence*`, `noise-barrier*`, `tactile*`, `court-divider`). All other draggable equipment
        /// palettes use generic loose-equipment line removal (<see cref="IsLineDeletable"/>).
        /// </summary>
        public static bool IsVariantMatchedRun(string paletteId) {
            if (string.IsNullOrEmpty(paletteId)) return false;
            if (string.Equals(paletteId, "court-divider", StringComparison.Ordinal)) return true;
            return paletteId == "fence" || paletteId.StartsWith("fence-", StringComparison.Ordinal) ||
                   paletteId == "noise-barrier" || paletteId.StartsWith("noise-barrier-", StringComparison.Ordinal) ||
                   paletteId == "tactile" || paletteId.StartsWith("tactile-", StringComparison.Ordinal);
        }

        /// <summary>
        /// Port of <c>sim/lineDeletion.ts:isLineDeletable</c>: loose equipment and decor pieces
        /// that a right-drag line delete may lift in one undoable commit.
        /// </summary>
        public static bool IsLineDeletable(StationModuleRecord module) =>
            module != null && !string.IsNullOrEmpty(module.Type) && !LineDeleteExcluded.Contains(module.Type);

        /// <summary>
        /// True when a palette id accepts the <c>lineSpacing</c> setting (`catalog.ts:supportsLinePlacement`).
        /// Tactile paths, ramps, lifts, roofs, exits, roads, and tracks stay unspaced (step 1 or
        /// their own gesture); outdoor surface tiles (`sidewalk`, `lawn`) accept <c>lineSpacing</c>
        /// through <c>StationSurfaceTool</c> (1D spaced line when &gt; 0, full rectangle at 0).
        /// </summary>
        public static bool SupportsLineSpacing(string paletteId) {
            if (paletteId == "sign-bracket") return false;
            if (StationForestBrush.IsForestPalette(paletteId)) return false;
            if (string.IsNullOrEmpty(paletteId)) return false;
            if (string.Equals(paletteId, "court-divider", StringComparison.Ordinal)) return true;
            if (paletteId == "fence" || paletteId.StartsWith("fence-", StringComparison.Ordinal) ||
                paletteId == "noise-barrier" || paletteId.StartsWith("noise-barrier-", StringComparison.Ordinal)) return true;
            if (SpacingExcluded.Contains(paletteId)) return false;
            if (paletteId == "stair" || paletteId.StartsWith("stair-", StringComparison.Ordinal)) return false;
            if (paletteId == "escalator" || paletteId == "walkway") return false;
            if (paletteId == "exit" || (paletteId.StartsWith("exit-", StringComparison.Ordinal) && !paletteId.StartsWith("exit-light", StringComparison.Ordinal))) return false;
            if (paletteId == "roof" || paletteId.StartsWith("roof-", StringComparison.Ordinal)) return false;
            if (paletteId == "tactile" || paletteId.StartsWith("tactile-", StringComparison.Ordinal)) return false;
            return true;
        }

        /// <summary>Dominant drag axis: 0 = X (east–west, ties go X), 1 = Y (north–south).</summary>
        public static int LineAxis(StationCellKey a, StationCellKey b) =>
            Math.Abs(b.X - a.X) >= Math.Abs(b.Y - a.Y) ? 0 : 1;

        /// <summary>
        /// Whole-cell footprint span of a draft along <paramref name="axis"/> (`linePlacement.ts:lineSpan`).
        /// </summary>
        public static int LineSpan(StationEditDraft draft, int axis) {
            if (draft == null) return 1;
            int min = int.MaxValue;
            int max = int.MinValue;
            void Add(int v) {
                if (v < min) min = v;
                if (v > max) max = v;
            }
            var cells = StationFootprints.Footprint(StationModulePlacement.ToRecord(draft));
            for (int i = 0; i < cells.Length; i++) Add(axis == 0 ? (int)Math.Round(cells[i].X) : (int)Math.Round(cells[i].Y));
            double extraWidth = string.Equals(draft.Type, "tv", StringComparison.Ordinal) ? TvModelWidth : 0;
            if (extraWidth > 1) {
                StationFootprints.RotateLocal(draft.Rotation, 1, 0, out var dx, out var dy);
                double along = axis == 0 ? dx : dy;
                if (Math.Abs(along) > 1e-6) {
                    int origin = axis == 0 ? draft.X : draft.Y;
                    Add(origin);
                    Add(origin + (int)Math.Ceiling(extraWidth - 1e-6) - 1);
                }
            }
            return min == int.MaxValue ? 1 : Math.Max(1, max - min + 1);
        }

        /// <summary>
        /// Palette ids whose model defines an explicit viewing, flow, door, or driving axis:
        /// signs, screens, clocks, detectors, turnstiles, and restroom stalls define it along
        /// local ±y (`rot = 0 / 2` points north–south / Y, `rot = 1 / 3` points east–west / X),
        /// while parked vehicles (`parked-*`) define their driving/length axis along local ±x
        /// and their width axis along local ±y.
        /// On drag these auto-align by default — parallel to the drag for signs, screens,
        /// clocks, and detectors, and side-by-side (driving/flow/door axis perpendicular to
        /// the drag) for turnstiles (`gate`, `gate-new`), restroom stalls/toilets
        /// (`cubicle`, `cubicle-toilet`), and parked vehicles (`parked-*`). Pressing R during
        /// the drag sets <see cref="StationPlacementRequest.ManualRotation"/> and rotates freely
        /// through all four 90° orientations (`linePlacement.ts:hasDefinedAxisDirection`).
        /// </summary>
        static readonly HashSet<string> AxisDirectionPalettes = new HashSet<string>(StringComparer.Ordinal) {
            "tv",
            "tv-double",
            "clock",
            "clock-digital",
            "clock-countdown",
            "monitor",
            "monitor-ceiling",
            "sign",
            "sign-ceiling",
            "gate",
            "gate-new",
            "metal-detector",
            "cubicle",
            "cubicle-toilet",
        };

        /// <summary>
        /// Subset of <see cref="AxisDirectionPalettes"/> whose local ±y flow/door arrow stands
        /// perpendicular to a dragged row (a bank of fare gates or a row of toilet
        /// cubicles/toilets stands side-by-side across the passage/door direction).
        /// Parked vehicles align side-by-side via the default local ±y parity because their
        /// driving axis is local ±x.
        /// </summary>
        static readonly HashSet<string> PerpendicularAxisDirectionPalettes = new HashSet<string>(StringComparer.Ordinal) {
            "gate",
            "gate-new",
            "cubicle",
            "cubicle-toilet",
        };

        /// <summary>True when a dragged palette piece has a defined directional axis.</summary>
        public static bool HasDefinedAxisDirection(string paletteId) =>
            !string.IsNullOrEmpty(paletteId) &&
            (AxisDirectionPalettes.Contains(paletteId) || ParkedVehicleSpec.TryGet(paletteId, out _, out _, out _));

        /// <summary>True when a directional palette piece aligns its local ±y axis perpendicular to the drag.</summary>
        public static bool IsPerpendicularAxisDirection(string paletteId) =>
            !string.IsNullOrEmpty(paletteId) && PerpendicularAxisDirectionPalettes.Contains(paletteId);

        /// <summary>
        /// Align a piece's local ±y axis direction with <paramref name="axis"/> (or perpendicular
        /// to <paramref name="axis"/> for turnstiles and restroom stalls/toilets in <see cref="PerpendicularAxisDirectionPalettes"/>):
        /// parallel uses odd (`1` / `3`) on X (`axis = 0`) and even (`0` / `2`) on Y (`axis = 1`);
        /// perpendicular uses even (`0` / `2`) on X and odd (`1` / `3`) on Y, preserving half-turn.
        /// </summary>
        public static int LineAxisAlignedRotation(int baseRot, int axis, string paletteId = null) {
            int rot = StationFootprints.NormRot(baseRot);
            bool perpendicular = IsPerpendicularAxisDirection(paletteId);
            int wantParity = perpendicular ? (axis == 0 ? 0 : 1) : (axis == 0 ? 1 : 0);
            if (rot % 2 == wantParity) return rot;
            return (rot + (rot % 2 == 0 ? 1 : 3)) % 4;
        }

        /// <summary>
        /// Turn a non-square piece so its long axis runs with the drag while preserving the player's
        /// half-turn (`linePlacement.ts:lineRunRotation`). Square pieces keep <paramref name="baseRot"/>.
        /// </summary>
        public static int LineRunRotation(int baseRot, int axis, int spanX, int spanY) {
            if (spanX == spanY) return StationFootprints.NormRot(baseRot);
            int longAxis = spanX > spanY ? 0 : 1;
            int rot = StationFootprints.NormRot(baseRot);
            if (longAxis == axis) return rot;
            return (rot + (rot % 2 == 0 ? 1 : 3)) % 4;
        }

        /// <summary>Anchor pitch in whole cells: footprint along <paramref name="axis"/> plus clamped gap.</summary>
        public static int LineStep(StationEditDraft probe, int axis, int spacing) =>
            Math.Max(1, LineSpan(probe, axis) + ClampSpacing(spacing));

        /// <summary>How many anchors a run lays from <paramref name="anchor"/> toward <paramref name="target"/>.</summary>
        public static int LineAnchorCount(StationCellKey anchor, StationCellKey target, int step) {
            int pitch = Math.Max(1, step);
            int axis = LineAxis(anchor, target);
            int delta = axis == 0 ? target.X - anchor.X : target.Y - anchor.Y;
            return Math.Abs(delta) / pitch + 1;
        }

        /// <summary>
        /// Directional anchors from the press cell toward the pointer, one every <paramref name="step"/>
        /// cells (`linePlacement.ts:lineAnchors`). Never sorts, so dragging toward -x/-y keeps the
        /// pressed piece first.
        /// </summary>
        public static List<StationCellKey> LineAnchors(StationCellKey anchor, StationCellKey target, int step, int buildAxis = 0) {
            int normAxis = StationBlockAxis.AxisDegrees(buildAxis);
            if (normAxis != 0) {
                var la = StationBlockAxis.AxisAddress(normAxis, anchor.X, anchor.Y, anchor.Z, inverse: true);
                var lb = StationBlockAxis.AxisAddress(normAxis, target.X, target.Y, target.Z, inverse: true);
                var local = LineAnchors(new StationCellKey(la.X, la.Y, anchor.Z), new StationCellKey(lb.X, lb.Y, target.Z), step, 0);
                var world = new List<StationCellKey>(local.Count);
                for (int i = 0; i < local.Count; i++) {
                    var w = StationBlockAxis.AxisAddress(normAxis, local[i].X, local[i].Y, anchor.Z, inverse: false);
                    world.Add(new StationCellKey(w.X, w.Y, anchor.Z));
                }
                return world;
            }
            int pitch = Math.Max(1, step);
            int axis = LineAxis(anchor, target);
            int delta = axis == 0 ? target.X - anchor.X : target.Y - anchor.Y;
            int direction = delta < 0 ? -1 : 1;
            int count = Math.Abs(delta) / pitch + 1;
            var result = new List<StationCellKey>(count);
            for (int i = 0; i < count; i++) {
                int at = (axis == 0 ? anchor.X : anchor.Y) + direction * i * pitch;
                result.Add(axis == 0
                    ? new StationCellKey(at, anchor.Y, anchor.Z)
                    : new StationCellKey(anchor.X, at, anchor.Z));
            }
            return result;
        }

        /// <summary>The straight run through two cells, along the drag's dominant axis.</summary>
        public static List<StationCellKey> LineCells(StationCellKey anchor, StationCellKey target, int z, int buildAxis = 0) {
            int normAxis = StationBlockAxis.AxisDegrees(buildAxis);
            if (normAxis != 0) {
                var la = StationBlockAxis.AxisAddress(normAxis, anchor.X, anchor.Y, z, inverse: true);
                var lb = StationBlockAxis.AxisAddress(normAxis, target.X, target.Y, z, inverse: true);
                var local = StationCellPlanner.StraightLineCells(new StationCellKey(la.X, la.Y, z),
                    new StationCellKey(lb.X, lb.Y, z), z);
                var world = new List<StationCellKey>(local.Count);
                for (int i = 0; i < local.Count; i++) {
                    var w = StationBlockAxis.AxisAddress(normAxis, local[i].X, local[i].Y, z, inverse: false);
                    world.Add(new StationCellKey(w.X, w.Y, z));
                }
                return world;
            }
            return StationCellPlanner.StraightLineCells(new StationCellKey(anchor.X, anchor.Y, z),
                new StationCellKey(target.X, target.Y, z), z);
        }

        /// <summary>The whole 10,000-cell budget, shared with the block brush.</summary>
        public const int MaxRunCells = StationCellPlanner.MaxDragCells;

        /// <summary>
        /// Shared slot generator for preview, placement release, and matching erase gesture.
        /// Computes the aligned rotation, anchor pitch (<c>baseSpan + lineSpacing</c> for supported
        /// families, 1 for unspaced families like tactile), and exact anchor list.
        /// </summary>
        static bool IsSlimPillarPalette(string paletteId) =>
            string.Equals(paletteId, "pillar", StringComparison.Ordinal) ||
            string.Equals(paletteId, "pillar-slim", StringComparison.Ordinal);

        static int NormalizeTemplateRotation(string paletteId, int rotation) =>
            IsSlimPillarPalette(paletteId)
                ? ((rotation % 9) + 9) % 9
                : StationFootprints.NormRot(rotation);

        static string FloorMarkRunVariant(StationPlacementRequest template) {
            if (template == null) return "";
            string id = template.ToolType ?? "";
            if (id == "floor-mark-boarding") return "boarding";
            if (id == "floor-mark-waiting") return "waiting";
            if (id == "floor-mark" && (template.Variant == "boarding" || template.Variant == "waiting"))
                return template.Variant;
            return "";
        }

        public static List<StationCellKey> RunSlots(StationIndex index, StationPlacementRequest template,
            StationCellKey anchor, StationCellKey target, bool dragging, bool remove,
            out int effectiveRotation, out int step) {
            string paletteId = template != null ? template.ToolType ?? "" : "";
            int baseRot = template != null ? NormalizeTemplateRotation(paletteId, template.Rotation) : 0;
            effectiveRotation = baseRot;
            step = 1;
            if (!dragging) return new List<StationCellKey> { anchor };
            string markVariant = remove ? "" : FloorMarkRunVariant(template);
            if (markVariant.Length > 0 &&
                StationPlatformDoorways.BuildRunMarks(index, markVariant,
                    new StationCellKey(anchor.X, anchor.Y, anchor.Z - 1),
                    new StationCellKey(target.X, target.Y, target.Z - 1), out var snappedMarks)) {
                effectiveRotation = snappedMarks[0].Rotation;
                var slots = new List<StationCellKey>(snappedMarks.Count);
                for (int i = 0; i < snappedMarks.Count; i++) {
                    slots.Add(new StationCellKey(snappedMarks[i].X, snappedMarks[i].Y, snappedMarks[i].Z + 1));
                }
                return slots;
            }
            int buildAxis = template != null && !template.HasWallLine && !StationModuleFamilies.IsWallPalette(paletteId)
                ? StationBlockAxis.AxisDegrees(template.Axis) : 0;
            var localAnchor = buildAxis != 0
                ? StationBlockAxis.AxisAddress(buildAxis, anchor.X, anchor.Y, anchor.Z, inverse: true)
                : new AxisGridTile(anchor.X, anchor.Y, anchor.Z);
            var localTarget = buildAxis != 0
                ? StationBlockAxis.AxisAddress(buildAxis, target.X, target.Y, target.Z, inverse: true)
                : new AxisGridTile(target.X, target.Y, target.Z);
            int axis = LineAxis(new StationCellKey(localAnchor.X, localAnchor.Y, anchor.Z),
                new StationCellKey(localTarget.X, localTarget.Y, target.Z));
            if (paletteId == "psd-end" && (anchor.X != target.X || anchor.Y != target.Y)) {
                effectiveRotation = baseRot % 2 == axis ? baseRot : baseRot ^ 1;
                return LineAnchors(anchor, target, step, buildAxis);
            }
            if (!SupportsLineSpacing(paletteId)) {
                if ((paletteId == "tactile" || paletteId.StartsWith("tactile-", StringComparison.Ordinal)) &&
                    (anchor.X != target.X || anchor.Y != target.Y) &&
                    (template == null || !template.ManualRotation)) {
                    int wantParity = axis == 0 ? 0 : 1;
                    if (effectiveRotation % 2 != wantParity) {
                        effectiveRotation = (effectiveRotation + (effectiveRotation % 2 == 0 ? 1 : 3)) % 4;
                    }
                }
                return LineCells(anchor, target, anchor.Z, buildAxis);
            }
            int gap = template != null ? ClampSpacing(template.LineSpacing) : 0;
            // Probe the candidate at the press cell so multi-cell pieces (floor marks, court dividers,
            // benches, counters, TVs) align their long axis with the drag and step by footprint + gap.
            var probeCell = remove ? new StationCellKey(anchor.X, anchor.Y, anchor.Z + 1) : anchor;
            StationEditDraft probe = null;
            if (index != null && template != null) {
                var probeReq = CloneForCell(template, probeCell, baseRot);
                probeReq.SkipPsdCornerSnap = true;
                probeReq.Id = "run-probe";
                probe = StationModulePlacement.Resolve(index, probeReq).Candidate;
            }
            int spanX = probe != null ? LineSpan(probe, 0) : 1;
            int spanY = probe != null ? LineSpan(probe, 1) : 1;
            // Wall-mounted pieces keep their wall-facing rotation; slim pillars keep their 0..8 spot;
            // stacked curtain-wall rows keep the supporting lower curtain's edge orientation;
            // manual R overrides during a directional drag keep the player's exact 90° rotation;
            // objects with defined local ±y axis directions align that axis with the drag.
            effectiveRotation = StationModuleFamilies.IsWallPalette(paletteId) ||
                                (probe != null && StationFootprints.IsWallMounted(StationModulePlacement.ToRecord(probe))) ||
                                IsSlimPillarPalette(paletteId) ||
                                (template != null && (template.LockStackRotation || template.ManualRotation))
                ? baseRot
                : HasDefinedAxisDirection(paletteId)
                    ? LineAxisAlignedRotation(baseRot, axis, paletteId)
                    : LineRunRotation(baseRot, axis, spanX, spanY);
            if (effectiveRotation != baseRot && index != null && template != null) {
                var alignedReq = CloneForCell(template, probeCell, effectiveRotation);
                alignedReq.SkipPsdCornerSnap = true;
                alignedReq.Id = "run-probe-aligned";
                var aligned = StationModulePlacement.Resolve(index, alignedReq).Candidate;
                if (aligned != null) probe = aligned;
            }
            // A fence run's panels turn to follow the drag axis (east-west = 0/2, north-south = 1/3).
            if (probe != null && string.Equals(probe.Type, "fence", StringComparison.Ordinal)) {
                int wantParity = axis == 0 ? 0 : 1;
                if (effectiveRotation % 2 != wantParity) {
                    effectiveRotation = (effectiveRotation + (effectiveRotation % 2 == 0 ? 1 : 3)) % 4;
                }
            }
            int baseSpan = probe != null ? LineSpan(probe, axis) : 1;
            // Variant-matched run erases (fence / noise-barrier / tactile / court-divider) always
            // sweep every cell along the line (step = 1), matching Web EquipmentTool and DeleteTool (B).
            step = remove && (gap == 0 || IsVariantMatchedRun(paletteId)) ? 1 : Math.Max(1, baseSpan + gap);
            return LineAnchors(anchor, target, step, buildAxis);
        }

        /// <summary>
        /// Resolve one dragged run from <paramref name="anchor"/> to <paramref name="target"/> using
        /// <see cref="RunSlots"/>, guaranteeing preview, release, and matching erase share exact slots.
        /// </summary>
        public static StationModuleRunPlan PlanRun(StationIndex index, StationPlacementRequest template,
            StationCellKey anchor, StationCellKey target, bool dragging, bool remove) {
            string markVariant = remove || !dragging ? "" : FloorMarkRunVariant(template);
            if (markVariant.Length > 0 &&
                StationPlatformDoorways.BuildRunMarks(index, markVariant,
                    new StationCellKey(anchor.X, anchor.Y, anchor.Z - 1),
                    new StationCellKey(target.X, target.Y, target.Z - 1), out var snappedMarks)) {
                return PlanSnappedFloorMarks(index, template, snappedMarks);
            }
            var cells = RunSlots(index, template, anchor, target, dragging, remove, out var rot, out var step);
            var effectiveTemplate = template;
            bool skipCurtainSnap = dragging && cells.Count > 1;
            if (!remove && template != null && (rot != template.Rotation || (skipCurtainSnap && !template.SkipCurtainStackSnap))) {
                effectiveTemplate = CloneTemplateWithRotation(template, rot, skipCurtainSnap);
            }
            var plan = PlanAdd(index, effectiveTemplate, null, cells, remove);
            plan.EffectiveRotation = rot;
            plan.Step = step;
            return plan;
        }

        static StationModuleRunPlan PlanSnappedFloorMarks(StationIndex index, StationPlacementRequest template,
            List<StationEditDraft> drafts) {
            var plan = new StationModuleRunPlan {
                Kind = "add",
                EffectiveRotation = drafts.Count > 0 ? drafts[0].Rotation : 0,
                Step = 1,
            };
            if (index == null || template == null) { plan.Reason = "no-document"; return plan; }
            if (drafts.Count > MaxRunCells) { plan.Reason = "over-limit"; return plan; }
            var taken = new HashSet<string>(StringComparer.Ordinal);
            var usedCells = new HashSet<StationCellKey>();
            int next = index.Document.ModuleCount + 1;
            for (int i = 0; i < drafts.Count; i++) {
                var draft = drafts[i];
                var cell = new StationCellKey(draft.X, draft.Y, draft.Z + 1);
                draft.Id = NextRunId(index, "floor-mark", ref next, taken);
                var colliders = new List<string>();
                var unverified = new List<string>();
                string reason = StationModulePlacement.ValidateExtension(index, null, draft, colliders, unverified);
                if (reason.Length > 0) {
                    plan.Blocked.Add(cell);
                    if (plan.Reason.Length == 0) plan.Reason = reason;
                    for (int c = 0; c < colliders.Count; c++) {
                        if (!plan.ColliderIds.Contains(colliders[c])) plan.ColliderIds.Add(colliders[c]);
                    }
                    continue;
                }
                var footprint = StationFootprints.Footprint(StationModulePlacement.ToRecord(draft));
                bool overlapsSelf = false;
                for (int f = 0; f < footprint.Length; f++) {
                    var key = new StationCellKey((int)Math.Round(footprint[f].X), (int)Math.Round(footprint[f].Y), draft.Z);
                    if (usedCells.Contains(key)) { overlapsSelf = true; break; }
                }
                if (overlapsSelf) {
                    plan.Blocked.Add(cell);
                    if (plan.Reason.Length == 0) plan.Reason = "overlap";
                    continue;
                }
                for (int f = 0; f < footprint.Length; f++) {
                    usedCells.Add(new StationCellKey((int)Math.Round(footprint[f].X), (int)Math.Round(footprint[f].Y), draft.Z));
                }
                plan.Accepted.Add(draft);
                plan.AcceptedCells.Add(cell);
            }
            return plan;
        }

        /// <summary>
        /// Generic right-drag line delete for loose equipment/decor (`EquipmentTool.lineRemoveModules`):
        /// collects the pressed module (when line-deletable) plus every <see cref="IsLineDeletable"/>
        /// module on <paramref name="anchor"/>'s storey whose footprint covers any cell on the line.
        /// </summary>
        public static StationModuleRunPlan PlanGenericRemove(StationIndex index, StationCellKey anchor,
            StationCellKey target, bool dragging, string initialRemoveId = "", int eraseAxis = 0) {
            int normAxis = StationBlockAxis.AxisDegrees(eraseAxis);
            var plan = new StationModuleRunPlan { Kind = "remove", Step = 1 };
            if (index == null) { plan.Reason = "no-document"; return plan; }
            bool lineDragged = dragging && (target.X != anchor.X || target.Y != anchor.Y);
            var cells = lineDragged ? LineCells(anchor, target, anchor.Z, normAxis) : new List<StationCellKey> { anchor };
            if (cells.Count > MaxRunCells) { plan.Reason = "over-limit"; return plan; }
            var cellSet = new HashSet<(int X, int Y)>();
            for (int i = 0; i < cells.Count; i++) cellSet.Add((cells[i].X, cells[i].Y));
            var seen = new HashSet<string>(StringComparer.Ordinal);
            bool singlePicked = false;
            if (!string.IsNullOrEmpty(initialRemoveId) &&
                index.TryGetModule(initialRemoveId, out var first) &&
                IsLineDeletable(first)) {
                seen.Add(first.Id);
                plan.RemoveIds.Add(first.Id);
                singlePicked = !lineDragged;
            }
            if (!singlePicked) {
                foreach (var module in index.Document.Modules) {
                    if (module == null || seen.Contains(module.Id)) continue;
                    if (module.Z != anchor.Z || !IsLineDeletable(module)) continue;
                    if (module.EffectiveAxisDegrees != normAxis) continue;
                    if (!CoversAnyCell(module, cellSet)) continue;
                    seen.Add(module.Id);
                    plan.RemoveIds.Add(module.Id);
                }
            }
            for (int i = 0; i < cells.Count; i++) {
                var cell = cells[i];
                bool covered = false;
                for (int r = 0; r < plan.RemoveIds.Count; r++) {
                    if (index.TryGetModule(plan.RemoveIds[r], out var mod) && CoversCell(mod, cell.X, cell.Y)) {
                        covered = true;
                        break;
                    }
                }
                if (covered) plan.AcceptedCells.Add(cell);
                else plan.Blocked.Add(cell);
            }
            return plan;
        }

        static bool CoversAnyCell(StationModuleRecord module, HashSet<(int X, int Y)> cells) {
            if (cells.Contains((module.X, module.Y))) return true;
            var footprint = StationFootprints.Footprint(module);
            for (int i = 0; i < footprint.Length; i++) {
                if (cells.Contains(((int)Math.Round(footprint[i].X), (int)Math.Round(footprint[i].Y)))) return true;
            }
            return false;
        }

        /// <summary>
        /// Resolve one run: every cell of the line through the one candidate resolver, keeping
        /// the accepted drafts (with unique ids) and the refused cells. `template` carries the
        /// tool's settings; its `Hit` is replaced per cell.
        /// </summary>
        public static StationModuleRunPlan PlanAdd(StationIndex index, StationPlacementRequest template,
            StationModuleRecord carried, IReadOnlyList<StationCellKey> cells, bool remove) {
            var plan = new StationModuleRunPlan {
                Kind = remove ? "remove" : "add",
                EffectiveRotation = template != null ? NormalizeTemplateRotation(template.ToolType, template.Rotation) : 0,
            };
            if (index == null || template == null) { plan.Reason = "no-document"; return plan; }
            if (cells == null || cells.Count == 0) { plan.Reason = "no-cells"; return plan; }
            if (cells.Count > MaxRunCells) { plan.Reason = "over-limit"; return plan; }
            if (remove) {
                RemoveRun(index, plan, template, cells);
                return plan;
            }
            var taken = new HashSet<string>(StringComparer.Ordinal);
            var usedCells = new HashSet<StationCellKey>();
            int next = index.Document.ModuleCount + 1;
            StationModuleRecord previousPsdEnd = null;
            foreach (var cell in cells) {
                var request = CloneForCell(template, cell, template.Rotation);
                request.PreviousPsdEnd = previousPsdEnd;
                request.Id = NextRunId(index, template.ToolType, ref next, taken);
                var placement = StationModulePlacement.Resolve(index, request);
                if (placement.Candidate == null) {
                    plan.Blocked.Add(cell);
                    if (plan.Reason.Length == 0) plan.Reason = placement.Reason;
                    continue;
                }
                if (!placement.Ok) {
                    plan.Blocked.Add(cell);
                    if (plan.Reason.Length == 0) plan.Reason = placement.Reason;
                    foreach (var id in placement.ColliderIds)
                        if (!plan.ColliderIds.Contains(id)) plan.ColliderIds.Add(id);
                    continue;
                }
                // Guard against self-overlap within the same run (`EquipmentTool.lineAccepted`).
                var footprint = StationFootprints.Footprint(StationModulePlacement.ToRecord(placement.Candidate));
                bool overlapsSelf = false;
                for (int i = 0; i < footprint.Length; i++) {
                    var key = new StationCellKey((int)Math.Round(footprint[i].X), (int)Math.Round(footprint[i].Y), placement.Candidate.Z);
                    if (usedCells.Contains(key)) { overlapsSelf = true; break; }
                }
                if (overlapsSelf) {
                    plan.Blocked.Add(cell);
                    if (plan.Reason.Length == 0) plan.Reason = "overlap";
                    continue;
                }
                for (int i = 0; i < footprint.Length; i++) {
                    usedCells.Add(new StationCellKey((int)Math.Round(footprint[i].X), (int)Math.Round(footprint[i].Y), placement.Candidate.Z));
                }
                // The batch allocates its own ids: the committed index does not yet hold the
                // pieces this run is about to add, so `NextId` alone would collide inside it.
                placement.Candidate.Id = request.Id;
                StationAdPosters.RollFor(placement.Candidate);
                plan.Accepted.Add(placement.Candidate);
                if (placement.Candidate.Type == "psd-end" && placement.Candidate.Text("variant") != "cover")
                    previousPsdEnd = StationModulePlacement.ToRecord(placement.Candidate);
                if (placement.OppositeTv != null) {
                    placement.OppositeTv.Id = NextRunId(index, template.ToolType, ref next, taken);
                    StationAdPosters.RollFor(placement.OppositeTv);
                    plan.Accepted.Add(placement.OppositeTv);
                }
                plan.AcceptedCells.Add(cell);
            }
            return plan;
        }

        /// <summary>
        /// The erase direction: lift the same family's placed pieces along the run, matching either
        /// anchor or footprint so multi-cell runs (floor marks, court dividers) erase cleanly.
        /// </summary>
        static void RemoveRun(StationIndex index, StationModuleRunPlan plan, StationPlacementRequest template,
            IReadOnlyList<StationCellKey> cells) {
            string type = template.ToolType ?? "";
            string variant = template.Variant ?? "";
            // The palette id names a variant; the placed record is the same type at that cell.
            if (string.Equals(type, "court-divider", StringComparison.Ordinal)) {
                type = "court";
                variant = "divider";
            } else if (StationModuleFamilies.TryParse(template.ToolType ?? "", template.Variant ?? "", template.Width,
                out var family)) {
                type = family.Type;
                variant = family.Variant ?? "";
                if (type == "tactile" && variant.Length == 0) variant = "guide";
                if (type == "floor-mark" && variant.Length == 0) variant = "boarding";
            }
            int eraseAxis = StationBlockAxis.AxisDegrees(template.Axis);
            foreach (var cell in cells) {
                bool found = false;
                foreach (var module in index.Document.Modules) {
                    if (!string.Equals(module.Type, type, StringComparison.Ordinal)) continue;
                    if (module.Z != cell.Z) continue;
                    if (module.EffectiveAxisDegrees != eraseAxis) continue;
                    if (!CoversCell(module, cell.X, cell.Y)) continue;
                    // One run lifts its own variant only: a warning strip beside a guide path is
                    // not what the player dragged over (`TactileTool`'s erase).
                    if (variant.Length > 0) {
                        var placed = module.Config.Text("variant");
                        if (placed.Length == 0) {
                            placed = type == "tactile" ? "guide"
                                : type == "floor-mark" ? "boarding"
                                : type == "fence" ? "glass"
                                : "";
                        }
                        if (!string.Equals(placed, variant, StringComparison.Ordinal)) continue;
                    }
                    found = true;
                    if (!plan.RemoveIds.Contains(module.Id)) plan.RemoveIds.Add(module.Id);
                }
                if (found) plan.AcceptedCells.Add(cell);
                else plan.Blocked.Add(cell);
            }
        }

        public static bool CoversCell(StationModuleRecord module, int x, int y) {
            if (module.X == x && module.Y == y) return true;
            var cells = StationFootprints.Footprint(module);
            for (int i = 0; i < cells.Length; i++) {
                if ((int)Math.Round(cells[i].X) == x && (int)Math.Round(cells[i].Y) == y) return true;
            }
            return false;
        }

        /// <summary>The patch a run's release commits: its drafts, or the pieces it lifts.</summary>
        public static StationCellPatch ToPatch(StationModuleRunPlan plan) {
            var patch = new StationCellPatch();
            if (plan == null) return patch;
            foreach (var draft in plan.Accepted) patch.AddModule(draft);
            foreach (var id in plan.RemoveIds) {
                if (patch.RemoveModuleIds.Contains(id)) continue;
                patch.RemoveModuleIds.Add(id);
                patch.Changed++;
            }
            foreach (var id in plan.ColliderIds) patch.Unverified.Add(id);
            return patch;
        }

        /// <summary>The plan's cells as a block-style check, so the ghost draws the same boxes.</summary>
        public static StationCellCheck ToCheck(StationModuleRunPlan plan) {
            var check = new StationCellCheck();
            if (plan == null) return check;
            check.Accepted.AddRange(plan.AcceptedCells);
            check.Blocked.AddRange(plan.Blocked);
            foreach (var cell in plan.AcceptedCells) check.Cells.Add(cell);
            foreach (var cell in plan.Blocked) check.Cells.Add(cell);
            check.ColliderIds.AddRange(plan.ColliderIds);
            check.Reason = plan.Reason;
            return check;
        }

        static StationPlacementRequest CloneTemplateWithRotation(StationPlacementRequest template, int rotation,
            bool skipCurtainSnap = false) =>
            new StationPlacementRequest {
                ToolType = template.ToolType,
                Variant = template.Variant,
                Rotation = rotation,
                Axis = template.Axis,
                Width = template.Width,
                LineId = template.LineId,
                RunLength = template.RunLength,
                RunRise = template.RunRise,
                CurtainHeight = template.CurtainHeight,
                MirrorHeight = template.MirrorHeight,
                DoorHeight = template.DoorHeight,
                LineSpacing = template.LineSpacing,
                PillarLength = template.PillarLength,
                LightPosition = template.LightPosition,
                TargetModuleId = template.TargetModuleId,
                ModulePoint = template.ModulePoint,
                SignFrontJson = template.SignFrontJson,
                SignBackJson = template.SignBackJson,
                SignFrontBg = template.SignFrontBg,
                SignBackBg = template.SignBackBg,
                GateDoor = template.GateDoor,
                GateDir = template.GateDir,
                ExitLightArrow = template.ExitLightArrow,
                LiftStyle = template.LiftStyle,
                BalustradeStyle = template.BalustradeStyle,
                TactileColour = template.TactileColour,
                GuideExitId = template.GuideExitId,
                CalligraphyAxis = template.CalligraphyAxis,
                CalligraphyEnglish = template.CalligraphyEnglish,
                CalligraphyColour = template.CalligraphyColour,
                PsdEndHeight = template.PsdEndHeight,
                ModuleAlign = template.ModuleAlign,
                ModuleSpanAlign = template.ModuleSpanAlign,
                SkipPsdCornerSnap = template.SkipPsdCornerSnap,
                LockStackRotation = template.LockStackRotation,
                ManualRotation = template.ManualRotation,
                SkipCurtainStackSnap = template.SkipCurtainStackSnap || skipCurtainSnap,
                HasWallLine = template.HasWallLine,
                WallCourse = template.WallCourse,
                WallNormalX = template.WallNormalX,
                WallNormalY = template.WallNormalY,
                HasWallLocalPoint = template.HasWallLocalPoint,
                WallLocalX = template.WallLocalX,
                WallLocalY = template.WallLocalY,
                WallLocalZ = template.WallLocalZ,
                Hit = template.Hit,
            };

        static StationPlacementRequest CloneForCell(StationPlacementRequest template, StationCellKey cell, int rotation) {
            StationPlacementHit hit;
            StationPoint point;
            bool wallLine = template.HasWallLine && (StationModuleFamilies.IsWallPalette(template.ToolType) ||
                StationModuleFamilies.IsDualSurfacePalette(template.ToolType));
            if (wallLine) {
                int wx = cell.X + template.WallNormalX;
                int wy = cell.Y + template.WallNormalY;
                int wz = template.WallCourse;
                point = template.HasWallLocalPoint
                    ? new StationPoint(wx + template.WallLocalX, wy + template.WallLocalY, wz + template.WallLocalZ)
                    : new StationPoint(cell.X + 0.5, cell.Y + 0.5, wz + 0.5);
                hit = new StationPlacementHit(wx, wy, wz, cell.X, cell.Y, wz, true,
                    point, wz, new StationPoint(-template.WallNormalX, -template.WallNormalY, 0));
            } else {
                point = new StationPoint(cell.X + 0.5, cell.Y + 0.5, cell.Z + 1);
                // A run cell uses the air-above-floor convention (`moduleZ + 1`), matching the
                // wall brush and ceiling underside lookup (`StandCell` -> `cell.Z - 1`, `from = cell.Z`).
                hit = new StationPlacementHit(cell.X, cell.Y, cell.Z - 1, cell.X, cell.Y, cell.Z, true,
                    point, cell.Z, new StationPoint(0, 0, 1));
            }
            return new StationPlacementRequest {
                ToolType = template.ToolType,
                Variant = template.Variant,
                Rotation = rotation,
                Axis = template.Axis,
                Width = template.Width,
                LineId = template.LineId,
                RunLength = template.RunLength,
                RunRise = template.RunRise,
                CurtainHeight = template.CurtainHeight,
                MirrorHeight = template.MirrorHeight,
                DoorHeight = template.DoorHeight,
                LineSpacing = template.LineSpacing,
                PillarLength = template.PillarLength,
                LightPosition = template.LightPosition,
                TargetModuleId = "",
                ModulePoint = null,
                SignFrontJson = template.SignFrontJson,
                SignBackJson = template.SignBackJson,
                SignFrontBg = template.SignFrontBg,
                SignBackBg = template.SignBackBg,
                GateDoor = template.GateDoor,
                GateDir = template.GateDir,
                ExitLightArrow = template.ExitLightArrow,
                LiftStyle = template.LiftStyle,
                BalustradeStyle = template.BalustradeStyle,
                TactileColour = template.TactileColour,
                GuideExitId = template.GuideExitId,
                CalligraphyAxis = template.CalligraphyAxis,
                CalligraphyEnglish = template.CalligraphyEnglish,
                CalligraphyColour = template.CalligraphyColour,
                PsdEndHeight = template.PsdEndHeight,
                ModuleAlign = template.ModuleAlign,
                ModuleSpanAlign = template.ModuleSpanAlign,
                SkipPsdCornerSnap = template.SkipPsdCornerSnap,
                LockStackRotation = template.LockStackRotation,
                ManualRotation = template.ManualRotation,
                SkipCurtainStackSnap = true,
                HasWallLine = template.HasWallLine,
                WallCourse = template.WallCourse,
                WallNormalX = template.WallNormalX,
                WallNormalY = template.WallNormalY,
                HasWallLocalPoint = template.HasWallLocalPoint,
                WallLocalX = template.WallLocalX,
                WallLocalY = template.WallLocalY,
                WallLocalZ = template.WallLocalZ,
                Hit = hit,
            };
        }

        static string NextRunId(StationIndex index, string paletteId, ref int next, HashSet<string> taken) {
            string type = paletteId ?? "piece";
            if (string.Equals(paletteId, "court-divider", StringComparison.Ordinal)) {
                type = "court";
            } else if (StationModuleFamilies.TryParse(paletteId ?? "", "", 0, out var family) && family.Type.Length > 0) {
                type = family.Type;
            }
            while (true) {
                var id = type + "-" + next;
                next++;
                if (index.GetModule(id) != null) continue;
                if (!taken.Add(id)) continue;
                return id;
            }
        }
    }
}

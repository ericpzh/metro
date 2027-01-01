using System;
using Metro.Sim;
using System.Collections.Generic;
using System.Globalization;

namespace Metro.Build {
    /// <summary>
    /// One platform-screen doorway as the three families that must agree on it share
    /// it: the PSD run cut it, the floor vinyl under it, and the train door that stops
    /// opposite it.
    ///
    /// The identity is the edge id plus the opening's index along that run (and the run
    /// cell the source's door server seats, `round(runX)`). The world centre is the
    /// source's own rule, not a second derivation: `buildPsd` cuts the screen at
    /// `runX` along the edge, and `snapBoardingMark` puts the vinyl at that same
    /// position. Everything is document metres / plan axes (`(x, y)` plan, `z` as
    /// elevation), because both `Metro.Build` and the view layer consume it.
    /// </summary>
    public readonly struct StationDoorway {
        public readonly string EdgeId;
        /// <summary>0-based opening index along its run, as `PsdOpening.Index`.</summary>
        public readonly int Index;
        /// <summary>The run cell whose centre is nearest the doorway (`round(runX)`).</summary>
        public readonly int Cell;
        /// <summary>Metres from the edge's first cell origin along the run (`PsdOpening.Centre`).</summary>
        public readonly double RunX;
        /// <summary>The clear opening width (`PsdOpening.Width`).</summary>
        public readonly double Width;
        /// <summary>Document plan centre of the screen opening at the floor top.</summary>
        public readonly double X;
        public readonly double Y;
        public readonly double Z;
        /// <summary>The floor vinyl's centre: <see cref="X"/> + 0.02 m toward the platform.</summary>
        public readonly double MarkX;
        public readonly double MarkY;
        /// <summary>The floor vinyl's saved rotation for this bank (`edge.rot`, +2 on a left bank).</summary>
        public readonly int MarkRotation;
        /// <summary>Exact effective rotation (quarter-turns, preserving angled platform headings).</summary>
        public readonly double ExactMarkRotation;

        public StationDoorway(string edgeId, int index, int cell, double runX, double width,
            double x, double y, double z, double markX, double markY, int markRotation, double? exactMarkRotation = null) {
            EdgeId = edgeId ?? "";
            Index = index;
            Cell = cell;
            RunX = runX;
            Width = width;
            X = x;
            Y = y;
            Z = z;
            MarkX = markX;
            MarkY = markY;
            MarkRotation = markRotation;
            ExactMarkRotation = exactMarkRotation ?? markRotation;
        }

        public override string ToString() {
            var invariant = CultureInfo.InvariantCulture;
            return EdgeId + "#" + Index.ToString(invariant) + " runX=" + RunX.ToString("0.###", invariant) +
                " w=" + Width.ToString("0.###", invariant) + " at " + X.ToString("0.###", invariant) + "," +
                Y.ToString("0.###", invariant) + " z=" + Z.ToString("0.###", invariant);
        }
    }

    /// <summary>
    /// The one doorway-centre rule shared by `OpeningModuleViews` (the PSD run and its
    /// printed slots), the surface renderer's floor-mark placement, and the future
    /// placement resolver's `snapBoardingMark` port.
    ///
    /// Source constants: `PSD_WALL_OFFSET = .34`, `PSD_BASE_DEPTH = .18` (the plinth /
    /// inset strip) and the vinyl's 2 cm plate offset from `snapBoardingMark`'s
    /// `rotateLocal(edge.rot, dx, toward * -0.02)`.
    /// </summary>
    public static class StationPlatformDoorways {
        /// <summary>`sim/constants.ts:PSD_WALL_OFFSET`.</summary>
        public const double WallOffset = .34;
        /// <summary>`sim/constants.ts:PSD_BASE_DEPTH`.</summary>
        public const double BaseDepth = .18;
        /// <summary>The floor vinyl's offset toward the platform (`snapBoardingMark`: 0.02 m).</summary>
        public const double PlateOffset = .02;
        /// <summary>`snapBoardingMark`'s 1.5 m same-storey snap radius.</summary>
        public const double SnapRadius = 1.5;

        /// <summary>`cfg.side`: +1 when the platform is on the run's local +y, −1 otherwise.</summary>
        public static int TowardSign(ModuleConfig cfg) =>
            cfg != null && string.Equals(cfg.Text("side"), "right", StringComparison.Ordinal) ? 1 : -1;

        /// <summary>
        /// `snapBoardingMark`'s vinyl rotation: the edge keeps its own turn on a right
        /// bank and is turned end for end on a left bank, because the platform is on the
        /// other side of the screen.
        /// </summary>
        public static int MarkRotation(int rotation, string side) =>
            StationFootprints.NormRot(rotation + (string.Equals(side, "right", StringComparison.Ordinal) ? 0 : 2));

        /// <summary>The floor vinyl's rotation for a saved edge record.</summary>
        public static int MarkRotation(StationModuleRecord edge) =>
            edge == null ? 0 : MarkRotation(edge.Rotation, edge.Config.Text("side"));

        /// <summary>
        /// The doorway at `runX` on a saved edge, in document metres. This is the one
        /// arithmetic both `buildPsd` and `snapBoardingMark` perform:
        /// <c>(edge.x + .5, edge.y + .5) + rotateLocal(edge.rot, runX, toward * −.02)</c>
        /// for the vinyl, with the screen opening at the same centre without the plate
        /// offset. `runX` is `PsdOpening.Centre` (run-local metres from the edge's first
        /// cell origin).
        /// </summary>
        public static StationDoorway At(string edgeId, int index, int x, int y, int z, int rotation, string side,
            double runX, double width) {
            int toward = string.Equals(side, "right", StringComparison.Ordinal) ? 1 : -1;
            StationFootprints.RotateLocal(rotation, runX, 0, out var ox, out var oy);
            StationFootprints.RotateLocal(rotation, 0, toward * -PlateOffset, out var px, out var py);
            return new StationDoorway(edgeId, index, (int)Math.Round(runX, MidpointRounding.AwayFromZero),
                runX, width, x + .5 + ox, y + .5 + oy, z + 1,
                x + .5 + ox + px, y + .5 + oy + py, MarkRotation(rotation, side));
        }

        /// <summary>The doorway of a saved edge record (supports angled edges and `railOffset`).</summary>
        public static StationDoorway At(StationModuleRecord edge, int index, double runX, double width) {
            if (edge == null) throw new ArgumentNullException(nameof(edge));
            string side = edge.Config.Text("side");
            int toward = string.Equals(side, "right", StringComparison.Ordinal) ? 1 : -1;
            double edgeRot = edge.EffectiveRotation;
            StationBlockAxis.RailPoint(edge.X, edge.Y, edgeRot, edge.RailOffsetX, edge.RailOffsetY, runX, 0, out double sx, out double sy);
            StationBlockAxis.RailPoint(edge.X, edge.Y, edgeRot, edge.RailOffsetX, edge.RailOffsetY, runX, toward * -PlateOffset, out double mx, out double my);
            double exactMarkRot = ((edgeRot + (toward < 0 ? 2 : 0)) % 4.0 + 4.0) % 4.0;
            int markRot = StationFootprints.NormRot((int)Math.Floor(exactMarkRot + 1e-9));
            return new StationDoorway(edge.Id, index, (int)Math.Round(runX, MidpointRounding.AwayFromZero),
                runX, width, sx + 0.5, sy + 0.5, edge.Z + 1,
                mx + 0.5, my + 0.5, markRot, exactMarkRot);
        }

        /// <summary>The floor vinyl's exact centre (the source `floorDecorBounds` centre).</summary>
        public static StationPoint MarkCentre(StationModuleRecord mark) {
            var bounds = StationFootprints.FloorDecorBounds(mark);
            return new StationPoint((bounds.X0 + bounds.X1) * .5, (bounds.Y0 + bounds.Y1) * .5, mark.Z + 1);
        }

        /// <summary>
        /// The placed mark group's origin: the cell centre plus `cfg.offset` in **document
        /// axes**. `FloorMarkModel.build` adds the offset to the group's `position.x/y`
        /// after `placeLocal`, so it is a world offset, never rotated by the mark's turn.
        /// </summary>
        public static StationPoint MarkOrigin(StationModuleRecord mark) =>
            new StationPoint(mark.X + .5 + mark.OffsetX, mark.Y + .5 + mark.OffsetY, mark.Z + 1);

        /// <summary>
        /// Read a floor mark's `cfg.offset` from the flattened config (`{x, y}`; a PSD end
        /// cover's `[u, v]` array is not a floor-mark offset). Absent or malformed is
        /// false and leaves the mark on its cell centre, exactly as the source does.
        /// </summary>
        public static bool TryMarkOffset(ModuleConfig cfg, out double x, out double y) {
            x = 0;
            y = 0;
            if (cfg == null) return false;
            var text = (cfg.Json("offset") ?? "").Trim();
            if (text.Length < 5 || text[0] != '{') return false;
            bool hasX = TryJsonNumber(text, "x", out x);
            bool hasY = TryJsonNumber(text, "y", out y);
            return hasX || hasY;
        }

        /// <summary>
        /// The nearest doorway whose vinyl centre is within `SnapRadius` of this mark's
        /// authored centre. False preserves the authored, unbound marker exactly where TS
        /// leaves it unbound (`snapBoardingMark` returns the mark unchanged).
        /// </summary>
        public static bool TryNearest(StationModuleRecord mark, IReadOnlyList<StationDoorway> doorways,
            out StationDoorway nearest) {
            nearest = default;
            if (mark == null || doorways == null || doorways.Count == 0) return false;
            var centre = MarkCentre(mark);
            double best = SnapRadius;
            bool found = false;
            for (int i = 0; i < doorways.Count; i++) {
                var door = doorways[i];
                double dx = door.MarkX - centre.X;
                double dy = door.MarkY - centre.Y;
                double distance = Math.Sqrt(dx * dx + dy * dy);
                // `snapBoardingMark` is strict (`d < distance`), so exactly 1.5 m is unbound.
                if (distance >= best) continue;
                best = distance;
                nearest = door;
                found = true;
            }
            return found;
        }

        /// <summary>Every valid screen doorway on storey <paramref name="z"/> in document metres.</summary>
        public static List<StationDoorway> CollectDoorways(StationIndex index, int z) {
            var doorways = new List<StationDoorway>();
            if (index == null) return doorways;
            foreach (var edge in index.ModulesOfType("platform-edge")) {
                if (edge.Z != z) continue;
                var line = StationRailPlanner.ResolveLine(index, edge.Config.Text("line"));
                double scale = line != null && TryJsonNumber(line.RawJson, "modelScale", out var saved) && saved > 0 ? saved : 0.98;
                string stock = line?.Stock ?? "B";
                int cars = line != null && line.Cars > 0 ? line.Cars : 6;
                var track = index.GetModule(edge.Config.Text("from"));
                bool onTrack = track != null && track.Type == "track";
                int bed = onTrack ? track.Width : edge.Width;
                double start = (bed - edge.Width) * 0.5;
                if (onTrack) {
                    StationBlockAxis.RailPoint(edge.X, edge.Y, edge.EffectiveRotation, edge.RailOffsetX, edge.RailOffsetY, 0, 0, out double ex, out double ey);
                    StationBlockAxis.RailLocal(track.X, track.Y, track.EffectiveRotation, track.RailOffsetX, track.RailOffsetY, ex, ey, out start, out _);
                }
                double widthScale = (edge.Config.Has("psd") ? edge.Config.Text("psd") : line?.Psd) == "half" ? 1 : 1.5;
                var offsets = StationServiceCadence.DoorRunOffsets(stock, cars, scale, bed);
                for (int i = 0; i < offsets.Length; i++) {
                    double run = offsets[i] - start - 0.5;
                    double width = StationServiceCadence.DoorWidthAt(stock, cars, scale, offsets[i] - bed * 0.5) * widthScale;
                    if (run - width * 0.5 <= -0.4 || run + width * 0.5 >= edge.Width - 0.6) continue;
                    doorways.Add(At(edge, i, run, width));
                }
            }
            return doorways;
        }

        /// <summary>
        /// Local Y distance from a snapped <c>waiting</c> mark's origin cell centre to its
        /// target anchor: <c>1.09 m</c> directly on a PSD doorway (tucking the front edge
        /// 1 cm into <c>platform-yellow-line</c> so the lane lines and centre arrow butt
        /// seamlessly into it), or <c>1.4 m</c> behind an existing 0.25 m <c>boarding</c>
        /// strip with a 2.5 cm gap so both co-exist.
        /// </summary>
        const double WaitingPsdSnapBack = 1.09;
        const double WaitingBoardingSnapBack = 1.4;

        /// <summary>
        /// Snap a dragged boarding or waiting floor-mark line to the actual PSD doorways
        /// (or behind existing boarding strips for queues so both co-exist) along the
        /// drag span. Returns false when no parallel doorway lies within snap reach so
        /// callers fall back to grid spacing.
        /// </summary>
        static void SplitMarkRot(double rot, out int quarterRot, out int axis) {
            double norm = ((rot % 4.0) + 4.0) % 4.0;
            int deg = (int)StationBlockAxis.JsRound(norm * 90.0);
            quarterRot = ((deg / 90) % 4 + 4) % 4;
            axis = StationBlockAxis.AxisDegrees(deg);
        }

        public static bool BuildRunMarks(StationIndex index, string variant, StationCellKey anchor,
            StationCellKey target, out List<StationEditDraft> drafts) {
            drafts = null;
            if (index == null) return false;
            if (variant != "boarding" && variant != "waiting") return false;
            if (anchor.X == target.X && anchor.Y == target.Y) return false;
            int z = anchor.Z;
            double dragDx = target.X - anchor.X, dragDy = target.Y - anchor.Y;
            double dragLen = Math.Sqrt(dragDx * dragDx + dragDy * dragDy);
            double ax = anchor.X + 0.5, ay = anchor.Y + 0.5;
            double ux = dragDx / dragLen, uy = dragDy / dragLen;
            double maxPerp = variant == "waiting" ? 2.5 : SnapRadius;
            var targets = new List<(double X, double Y, double Rot, string EdgeId, double Back, double Along)>();
            bool NearExisting(double x, double y, double radius) {
                double r2 = radius * radius;
                for (int i = 0; i < targets.Count; i++) {
                    if (DistanceSquared(targets[i].X, targets[i].Y, x, y) < r2) return true;
                }
                return false;
            }
            bool MatchesDrag(double px, double py, double rot, out double along) {
                StationBlockAxis.RotateLocal(rot, 1, 0, out double tx, out double ty);
                if (Math.Abs(tx * ux + ty * uy) < 0.7) { along = 0; return false; }
                double rx = px - ax, ry = py - ay;
                along = rx * ux + ry * uy;
                double perp = Math.Abs(rx * -uy + ry * ux);
                return along >= -0.5 && along <= dragLen + 0.5 && perp <= maxPerp;
            }
            if (variant == "waiting") {
                foreach (var mark in index.ModulesOfType("floor-mark")) {
                    if (mark.Z != z || mark.Config.Text("variant") != "boarding") continue;
                    double rot = ((mark.EffectiveRotation % 4.0) + 4.0) % 4.0;
                    var centre = MarkCentre(mark);
                    if (!MatchesDrag(centre.X, centre.Y, rot, out double along)) continue;
                    if (NearExisting(centre.X, centre.Y, 0.1)) continue;
                    targets.Add((centre.X, centre.Y, rot, mark.Config.Text("edgeId"), WaitingBoardingSnapBack, along));
                }
            }
            double doorFallbackRadius = variant == "waiting" ? SnapRadius : 0.1;
            var doorways = CollectDoorways(index, z);
            for (int i = 0; i < doorways.Count; i++) {
                var door = doorways[i];
                if (!MatchesDrag(door.MarkX, door.MarkY, door.ExactMarkRotation, out double along)) continue;
                if (NearExisting(door.MarkX, door.MarkY, doorFallbackRadius)) continue;
                targets.Add((door.MarkX, door.MarkY, door.ExactMarkRotation, door.EdgeId,
                    variant == "waiting" ? WaitingPsdSnapBack : 0, along));
            }
            if (targets.Count == 0) return false;
            targets.Sort((a, b) => a.Along.CompareTo(b.Along));
            drafts = new List<StationEditDraft>(targets.Count);
            for (int i = 0; i < targets.Count; i++) {
                var t = targets[i];
                StationBlockAxis.RotateLocal(t.Rot, 1, t.Back, out var dx, out var dy);
                int mx = (int)Math.Floor(t.X - dx);
                int my = (int)Math.Floor(t.Y - dy);
                SplitMarkRot(t.Rot, out int qRot, out int markAxis);
                var draft = new StationEditDraft {
                    Type = "floor-mark",
                    X = mx,
                    Y = my,
                    Z = z,
                    Rotation = qRot,
                    Axis = markAxis,
                    OffsetX = t.X - (mx + 0.5 + dx),
                    OffsetY = t.Y - (my + 0.5 + dy),
                };
                draft.Set("variant", variant);
                if (!string.IsNullOrEmpty(t.EdgeId)) draft.Set("edgeId", t.EdgeId);
                drafts.Add(draft);
            }
            return true;
        }

        public static void SnapFloorMark(StationIndex index, StationEditDraft draft) {
            string variant = draft.Text("variant");
            if (variant == "direction") return;
            draft.Config.Remove("edgeId");
            draft.Config.Remove("offset");
            draft.JsonKeys.Remove("offset");
            draft.OffsetX = draft.OffsetY = 0;
            double x = draft.X + 0.5 + draft.RailOffsetX, y = draft.Y + 0.5 + draft.RailOffsetY;
            double best = 2.5 * 2.5;
            if (variant == "waiting") {
                StationModuleRecord nearest = null;
                foreach (var mark in index.ModulesOfType("floor-mark")) {
                    if (mark.Z != draft.Z || mark.Config.Text("variant") != "boarding") continue;
                    var centre = MarkCentre(mark);
                    double distance = DistanceSquared(x, y, centre.X, centre.Y);
                    if (distance >= best) continue;
                    best = distance;
                    nearest = mark;
                }
                if (nearest != null) {
                    var centre = MarkCentre(nearest);
                    SetFloorMarkSnap(draft, nearest.Config.Text("edgeId"), nearest.EffectiveRotation,
                        centre.X, centre.Y, WaitingBoardingSnapBack);
                    return;
                }
            }
            double radius = variant == "waiting" ? 2.5 : SnapRadius;
            best = radius * radius;
            StationDoorway? match = null;
            var doorways = CollectDoorways(index, draft.Z);
            for (int i = 0; i < doorways.Count; i++) {
                var door = doorways[i];
                double distance = DistanceSquared(x, y, door.MarkX, door.MarkY);
                if (distance >= best) continue;
                best = distance;
                match = door;
            }
            if (match.HasValue) {
                var door = match.Value;
                SetFloorMarkSnap(draft, door.EdgeId, door.ExactMarkRotation, door.MarkX, door.MarkY,
                    variant == "waiting" ? WaitingPsdSnapBack : 0);
            }
        }

        static double DistanceSquared(double x, double y, double sx, double sy) =>
            (x - sx) * (x - sx) + (y - sy) * (y - sy);

        static void SetFloorMarkSnap(StationEditDraft draft, string edgeId, double rot, double x, double y, double back) {
            SplitMarkRot(rot, out int qRot, out int markAxis);
            draft.Rotation = qRot;
            draft.Axis = markAxis;
            draft.HasRailOffset = false;
            draft.RailOffsetX = 0;
            draft.RailOffsetY = 0;
            if (!string.IsNullOrEmpty(edgeId)) draft.Set("edgeId", edgeId);
            StationBlockAxis.RotateLocal(rot, 1, back, out var dx, out var dy);
            draft.OffsetX = x - (draft.X + .5 + dx);
            draft.OffsetY = y - (draft.Y + .5 + dy);
        }

        static bool TryJsonNumber(string text, string key, out double value) {
            value = 0;
            int at = text.IndexOf("\"" + key + "\"", StringComparison.Ordinal);
            if (at < 0) return false;
            int i = at + key.Length + 2;
            while (i < text.Length && (text[i] == ':' || char.IsWhiteSpace(text[i]))) i++;
            int start = i;
            while (i < text.Length && (char.IsDigit(text[i]) || text[i] == '-' || text[i] == '+' ||
                                       text[i] == '.' || text[i] == 'e' || text[i] == 'E')) i++;
            return i > start && double.TryParse(text.Substring(start, i - start), NumberStyles.Float,
                CultureInfo.InvariantCulture, out value);
        }
    }
}

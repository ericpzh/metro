using System;
using System.Collections.Generic;
using System.Globalization;

namespace Metro.Build {
    /// <summary>
    /// The head-house placement a snapped exit takes (`snapExitToRamp` in
    /// `game/src/sim/exits.ts`): the anchor cell and the quarter turn its mouth faces.
    /// </summary>
    public readonly struct StationExitSnap {
        public readonly double X, Y, Z;
        public readonly int Rotation;
        public StationExitSnap(double x, double y, double z, int rotation) {
            X = x; Y = y; Z = z; Rotation = rotation;
        }
        public StationPoint Cell => new StationPoint(X, Y, Z);
        public override string ToString() =>
            "exit snap at " + X.ToString("0.###", CultureInfo.InvariantCulture) + "," +
            Y.ToString("0.###", CultureInfo.InvariantCulture) + "," +
            Z.ToString("0.###", CultureInfo.InvariantCulture) + " rot " + Rotation;
    }

    /// <summary>
    /// The run a ramp placed into an exit bay becomes (`exitRunSnap` in
    /// `game/src/sim/exits.ts`): its upper landing in the bay, its base the chosen
    /// rise below and toward the mouth, and the placement turn that climbs base → top.
    /// </summary>
    public readonly struct StationExitBaySnap {
        public readonly string ExitId;
        /// <summary>Local x of the column the run lands in — the bay it occupies (whole for a
        /// whole-cell pointer, as the tool always passes).</summary>
        public readonly double Bay;
        public readonly StationPoint Top;
        public readonly StationPoint Base;
        public readonly int Rotation;
        public StationExitBaySnap(string exitId, double bay, StationPoint top, StationPoint bottom, int rotation) {
            ExitId = exitId ?? "";
            Bay = bay;
            Top = top;
            Base = bottom;
            Rotation = rotation;
        }
        public override string ToString() =>
            "run snap in " + ExitId + " bay " + Bay.ToString("0.###", CultureInfo.InvariantCulture) +
            " top " + Top + " base " + Base + " rot " + Rotation;
    }

    /// <summary>The shared wall segment of a lift in the head-house's local plan.</summary>
    public readonly struct StationExitLiftBay {
        public readonly int Side, Size;
        public readonly double Back, Front, X;
        public StationExitLiftBay(int side, int size, double back, double front, double x) {
            Side = side; Size = size; Back = back; Front = front; X = x;
        }
    }

    /// <summary>Document-space equivalents of the Web exit, ramp and lift snaps.</summary>
    public static class StationExitSnapping {
        const int LastLiftRow = 2;

        public static bool AcceptsLift(StationModuleRecord exit) =>
            IsHeadHouse(exit) && exit.Z == 0 && exit.Config.Bool("headHouse", true);

        public static bool TryLiftBay(StationModuleRecord exit, StationModuleRecord lift, out StationExitLiftBay bay) {
            bay = default;
            if (!AcceptsLift(exit) || lift?.Type != "lift") return false;
            string attached = lift.Config.Text("exitId");
            if (attached.Length > 0 && attached != exit.Id) return false;
            int size = StationFootprints.LiftSize(lift);
            double offset = (size - 1) / 2.0;
            ExitLocal(lift.X + offset - exit.X, lift.Y + offset - exit.Y, exit.Rotation, out double x, out double y);
            double back = y - size / 2.0, front = y + size / 2.0;
            var span = StationFootprints.ExitSpan(exit);
            var length = StationFootprints.ExitLengthMetrics(exit);
            double backY = length.BackY;
            if (attached.Length > 0 && front == length.MouthEdge && Math.Abs(x - span.Centre) + size / 2.0 <= span.Half) {
                bay = new StationExitLiftBay(0, size, back, front, x);
                return true;
            }
            if (back < backY || front > LastLiftRow + .5) return false;
            if (attached.Length == 0 && (!exit.Config.Bool("covered", true) || lift.Config.Text("style") != "steel" ||
                size != 2 || front != LastLiftRow + .5 || NormRot(lift.Rotation - exit.Rotation) != 2))
                return false;
            int side = x == span.Centre - span.Half - size / 2.0 ? -1
                : x == span.Centre + span.Half + size / 2.0 ? 1 : 0;
            if (side == 0) return false;
            bay = new StationExitLiftBay(side, size, back, front, x);
            return true;
        }

        static int SharedLiftTurn(int side) => side < 0 ? 3 : side > 0 ? 1 : 0;

        static string StreetDoor(StationModuleRecord lift) {
            var setting = System.Text.RegularExpressions.Regex.Match(lift.Config.Text("doors"), "\"0\"\\s*:\\s*\"([^\"]+)\"");
            return setting.Success ? setting.Groups[1].Value : "front";
        }

        public static int LiftDoorFaces(StationModuleRecord exit, StationModuleRecord lift, StationExitLiftBay bay, string doors = null) {
            doors ??= StreetDoor(lift);
            int front = NormRot(lift.Rotation - exit.Rotation + 2);
            int mask = 0;
            if (doors == "front" || doors == "both") mask |= 1 << front;
            if (doors == "back" || doors == "both") mask |= 1 << NormRot(front + 2);
            return mask & ~(1 << SharedLiftTurn(bay.Side));
        }

        public static bool LiftDoorSideAllowed(StationModuleRecord exit, StationModuleRecord lift, string doors) {
            if (!TryLiftBay(exit, lift, out var bay) || doors == "none") return true;
            int faces = LiftDoorFaces(exit, lift, bay, doors);
            return doors == "both" ? (faces & (faces - 1)) != 0 : faces != 0;
        }

        public static bool TrySnapLift(StationIndex index, StationEditDraft lift, string targetId, StationPoint? point) {
            if (index == null || lift?.Type != "lift") return false;
            StationModuleRecord target = null;
            if (!string.IsNullOrEmpty(targetId) && index.TryGetModule(targetId, out var picked) && AcceptsLift(picked))
                target = picked;
            if (lift.Z != 0 && target == null) return false;
            int size = lift.Number("size", 2) == 3 ? 3 : 2;
            var exits = index.ModulesOfType("exit");
            foreach (var exit in exits) {
                if (!AcceptsLift(exit) || (target != null && target.Id != exit.Id)) continue;
                bool direct = target != null;
                double px = direct && point.HasValue ? point.Value.X - .5 : lift.X;
                double py = direct && point.HasValue ? point.Value.Y - .5 : lift.Y;
                ExitLocal(px - exit.X, py - exit.Y, exit.Rotation, out double lx, out double ly);
                var span = StationFootprints.ExitSpan(exit);
                var length = StationFootprints.ExitLengthMetrics(exit);
                double backY = length.BackY;
                int rearRow = (int)(length.MouthEdge + .5);
                int minimumRow = (int)Math.Ceiling(backY);
                int firstColumn = (int)Math.Ceiling(span.Centre - span.Half);
                int left = firstColumn - size, right = firstColumn + (int)(2 * span.Half);
                double leftDistance = Math.Abs(lx - (firstColumn - .5)), rightDistance = Math.Abs(lx - (right - .5));
                bool rear = size <= 2 * span.Half && (direct ? Math.Abs(ly - backY) < Math.Min(leftDistance, rightDistance)
                    : ly >= rearRow - size && ly < rearRow && lx >= firstColumn && lx < right);
                int side = 0;
                if (!rear) {
                    if (!direct && (ly < minimumRow || ly > LastLiftRow)) continue;
                    if (direct) side = leftDistance < rightDistance ? -1 : 1;
                    else if (lx >= left && lx < firstColumn) side = -1;
                    else if (lx >= right && lx < right + size) side = 1;
                    else continue;
                }
                int column = rear ? Math.Max(firstColumn, Math.Min(right - size, (int)Math.Floor(lx + .5))) : side < 0 ? left : right;
                int row = rear ? rearRow - size : Math.Max(minimumRow, Math.Min(LastLiftRow + 1 - size, (int)Math.Floor(ly + .5)));
                ExitRotate(column, row, exit.Rotation, out double ax, out double ay);
                ExitRotate(column + size - 1, row + size - 1, exit.Rotation, out double bx, out double by);
                int rise = (int)((lift.To?.Z ?? lift.Z + 5) - (lift.From?.Z ?? lift.Z));
                lift.X = exit.X + (int)Math.Min(ax, bx);
                lift.Y = exit.Y + (int)Math.Min(ay, by);
                lift.Z = exit.Z;
                lift.ExactZ = null;
                lift.Axis = 0;
                lift.HasRailOffset = false;
                lift.RailOffsetX = 0;
                lift.RailOffsetY = 0;
                int armed = NormRot(lift.Rotation);
                int intoHall = NormRot(exit.Rotation + SharedLiftTurn(side) + 2);
                lift.Rotation = armed == intoHall ? NormRot(armed + 1) : armed;
                lift.From = new StationPoint(lift.X, lift.Y, lift.Z);
                lift.To = new StationPoint(lift.X, lift.Y, lift.Z + rise);
                lift.Set("exitId", exit.Id);
                return true;
            }
            return false;
        }

        public static int LiftBayHeight(StationModuleRecord lift) {
            if (lift?.From == null || lift.To == null) return 0;
            int lo = (int)Math.Min(lift.From.Value.Z, lift.To.Value.Z), z = lo;
            var rises = StationLiftRules.Rises(lift);
            for (int i = 0; i < rises.Count; i++) {
                if (z == 0) return lift.Config.Has("exitId") ||
                    (lo < 0 && i == rises.Count - 1 && StreetDoor(lift) == "front") ? rises[i] : 0;
                z += rises[i];
            }
            return 0;
        }

        public static StationModuleRecord AttachedLift(StationModuleRecord exit, IReadOnlyList<StationModuleRecord> lifts, string omitId = null) {
            StationModuleRecord legacy = null;
            foreach (var lift in lifts) {
                if (lift == null || lift.Id == omitId || !TryLiftBay(exit, lift, out _)) continue;
                if (lift.Config.Text("exitId") == exit.Id) return lift;
                if (legacy == null && LiftBayHeight(lift) > 0) legacy = lift;
            }
            return legacy;
        }

        public static StationModuleRecord ExitForLift(StationIndex index, StationModuleRecord lift, bool preview = false) {
            if (index == null || lift?.Type != "lift") return null;
            foreach (var exit in index.ModulesOfType("exit")) {
                if (TryLiftBay(exit, lift, out _) &&
                    (preview || AttachedLift(exit, index.ModulesOfType("lift"))?.Id == lift.Id)) return exit;
            }
            return null;
        }
        /// <summary>`STAIR_RUN` / `STAIR_RISE`: the 长 5 m rung on the five-metre grid (8 cells).</summary>
        public const double StairRun = 8;
        public const double StairRise = 5;
        /// <summary>`ESCALATOR_RUN` / `ESCALATOR_RISE`: the 30° run of the same 5 m climb (9 cells).</summary>
        public const double EscalatorRun = 9;
        public const double EscalatorRise = 5;
        /// <summary>`STAIR_WIDTH_NARROW` / `ESCALATOR_BAND`, metres.</summary>
        public const double NarrowWidth = .68;
        /// <summary>`STAIR_RAIL_PROUD`, metres.</summary>
        public const double StairRailProud = .105;
        /// <summary>`ESCALATOR_CASING_PROUD`, metres.</summary>
        public const double EscalatorCasingProud = .08;

        static readonly double[] StairWidths = { NarrowWidth, 2 * NarrowWidth, 3 * NarrowWidth };

        /// <summary>True when the exit is a street head-house (`isExitHeadHouse`).</summary>
        public static bool IsHeadHouse(StationModuleRecord exit) {
            if (exit == null || !string.Equals(exit.Type, "exit", StringComparison.Ordinal)) return false;
            var style = exit.Config.Text("style");
            return !string.Equals(style, "doorway", StringComparison.Ordinal) &&
                   !string.Equals(style, "virtual", StringComparison.Ordinal);
        }

        /// <summary>
        /// Port of `isSnapRamp`: a straight, non-block stair or any escalator — the two
        /// families the tool lets an exit snap onto.
        /// </summary>
        public static bool IsSnapRamp(StationModuleRecord ramp) {
            if (ramp == null || !ramp.From.HasValue || !ramp.To.HasValue || ramp.From.Value.Z == ramp.To.Value.Z) return false;
            if (string.Equals(ramp.Type, "escalator", StringComparison.Ordinal)) return true;
            if (!string.Equals(ramp.Type, "stair", StringComparison.Ordinal)) return false;
            if (ramp.Config.Bool("block")) return false;
            var style = ramp.Config.Text("style");
            return style.Length == 0 || style == "straight" || style == "centerForward";
        }

        /// <summary>
        /// Port of `runTop` for the two snap families: the upper landing of the run, moved
        /// onto the lane its tread band is centred on. The source reads a lift too; no
        /// snap calls it with one, so a lift is reported unsupported rather than guessed.
        /// </summary>
        public static bool TryRunTop(StationModuleRecord run, out StationPoint top) {
            top = default;
            if (run == null || !run.From.HasValue || !run.To.HasValue) return false;
            var a = new StationPoint(run.From.Value.X, run.From.Value.Y, run.From.Value.Z);
            var b = new StationPoint(run.To.Value.X, run.To.Value.Y, run.To.Value.Z);
            if (string.Equals(run.Type, "escalator", StringComparison.Ordinal)) {
                EscalatorCentreRun(run, a, b, out var from, out var to);
                top = from.Z >= to.Z ? from : to;
                return true;
            }
            if (string.Equals(run.Type, "stair", StringComparison.Ordinal)) {
                bool fromIsTop = a.Z >= b.Z;
                var upper = fromIsTop ? a : b;
                // The single-flight branch of `stairFlightSlides`: a straight stair's tread
                // band is centred on its block grid, so its landing cell is one half (or one)
                // block across from the saved endpoint.
                double slideX = 0, slideY = 0;
                var flights = StairFlights(run, a, b);
                if (flights.Count == 1) {
                    var flight = flights[0];
                    var low = flight.Key.Z <= flight.Value.Z ? flight.Key : flight.Value;
                    var high = flight.Key.Z <= flight.Value.Z ? flight.Value : flight.Key;
                    StairSlide(StairTreadWidth(run), low, high, out slideX, out slideY);
                } else if (run.Config.Text("style") == "centerForward") {
                    var flight = flights[fromIsTop ? 0 : flights.Count - 1];
                    StairSlide(run.Config.Number("width", NarrowWidth), flight.Key, flight.Value, out slideX, out slideY);
                }
                top = new StationPoint(upper.X + slideX, upper.Y + slideY, upper.Z);
                return true;
            }
            return false;
        }

        /// <summary>
        /// Port of `snapExitToRamp`: move a head-house so one of its bays lands on the ramp's
        /// upper endpoint, its mouth facing back down the run. False for every case the
        /// source returns `null` (not a head-house, not a stair/escalator, a block or turning
        /// stair, a level run, missing endpoints).
        /// </summary>
        public static bool TrySnapExitToRamp(StationModuleRecord exit, StationModuleRecord ramp,
            out StationExitSnap snap, out string reason, IReadOnlyList<StationModuleRecord> modules = null) {
            snap = default;
            reason = "";
            if (exit == null || ramp == null) { reason = "bad-request"; return false; }
            if (!IsHeadHouse(exit)) { reason = "not-head-house"; return false; }
            bool stair = string.Equals(ramp.Type, "stair", StringComparison.Ordinal);
            if (!stair && !string.Equals(ramp.Type, "escalator", StringComparison.Ordinal)) { reason = "not-ramp"; return false; }
            if (stair) {
                if (ramp.Config.Bool("block")) { reason = "blocking-stair"; return false; }
                var style = ramp.Config.Text("style");
                if (style.Length > 0 && style != "straight" && style != "centerForward") {
                    reason = "turning-stair";
                    return false;
                }
            }
            if (!ramp.From.HasValue || !ramp.To.HasValue) { reason = "no-endpoints"; return false; }
            var from = new StationPoint(ramp.From.Value.X, ramp.From.Value.Y, ramp.From.Value.Z);
            var to = new StationPoint(ramp.To.Value.X, ramp.To.Value.Y, ramp.To.Value.Z);
            bool fromIsUpper = from.Z >= to.Z;
            var upper = fromIsUpper ? from : to;
            var lower = fromIsUpper ? to : from;
            if (upper.Z == lower.Z) { reason = "level-run"; return false; }
            if (!TryRunTop(ramp, out var top)) { reason = "not-ramp"; return false; }

            // Ramp catalogue turns are clockwise; exit model turns are counterclockwise.
            int rot = (4 - StairRotFor(Sign(upper.X - lower.X), Sign(upper.Y - lower.Y))) % 4;
            // The saved endpoint is the first lane. Centre all occupied lanes in the bay
            // group, including the lateral slide used by the actual stair/escalator model.
            double width = 1 + 2 * Math.Sqrt(Sq(top.X - upper.X) + Sq(top.Y - upper.Y));
            double bay = Math.Max(0, Math.Floor((StationFootprints.ExitBays(exit) - width) / 2));
            ExitLocal(top.X - upper.X, top.Y - upper.Y, rot, out var topOffset, out _);
            ExitBayCell(exit.X, exit.Y, rot, bay - Math.Min(0, 2 * topOffset), out var bayX, out var bayY);
            double x = exit.X + upper.X - bayX, y = exit.Y + upper.Y - bayY;
            var span = StationFootprints.ExitSpan(exit);
            double usableHalf = span.Half - StationFootprints.ExitWellwayEdge;
            int bestShift = 0;
            double bestRow = 0;
            if (modules != null) {
                var openings = new List<(double Column, double Row, double Half)>();
                foreach (var candidate in modules) {
                    if (!IsSnapRamp(candidate) || candidate.Id == ramp.Id) continue;
                    if (!TryRunTop(candidate, out var candidateTop) || candidateTop.Z != top.Z) continue;
                    var a = candidate.From.Value;
                    var b = candidate.To.Value;
                    var bottom = a.Z < b.Z ? a : b;
                    if (bottom.Z == candidateTop.Z) continue;
                    var candidateUpper = a.Z > b.Z ? a : b;
                    ExitLocal(candidateUpper.X - bottom.X, candidateUpper.Y - bottom.Y, rot, out var cross, out var direction);
                    ExitLocal(candidateTop.X - x, candidateTop.Y - y, rot, out var column, out var row);
                    if (cross == 0 && direction > 0 && Math.Abs(row) <= 2 + 1e-6)
                        openings.Add((column, row, Math.Max(.5, StationRampRules.CorridorHalf(candidate))));
                }
                ExitLocal(top.X - x, top.Y - y, rot, out var pickedColumn, out _);
                double pickedHalf = Math.Max(.5, StationRampRules.CorridorHalf(ramp));
                bool Fits(double column, double half, int shift) =>
                    Math.Abs(column - shift - span.Centre) + half <= usableHalf + 1e-6;
                int bestCount = 0;
                double bestOffset = double.PositiveInfinity;
                int minShift = (int)Math.Ceiling(pickedColumn - span.Centre - usableHalf);
                int maxShift = (int)Math.Floor(pickedColumn - span.Centre + usableHalf);
                for (int shift = minShift; openings.Count > 0 && shift <= maxShift; shift++) {
                    if (!Fits(pickedColumn, pickedHalf, shift)) continue;
                    int count = 0;
                    double firstRow = 0, lastRow = 0;
                    double lo = pickedColumn - pickedHalf, hi = pickedColumn + pickedHalf;
                    foreach (var opening in openings) {
                        if (!Fits(opening.Column, opening.Half, shift)) continue;
                        count++;
                        firstRow = Math.Min(firstRow, opening.Row);
                        lastRow = Math.Max(lastRow, opening.Row);
                        lo = Math.Min(lo, opening.Column - opening.Half);
                        hi = Math.Max(hi, opening.Column + opening.Half);
                    }
                    double offset = Math.Abs((lo + hi) / 2 - (shift + span.Centre));
                    if (count > bestCount || (count > 0 && count == bestCount && offset < bestOffset - 1e-6)) {
                        bestCount = count;
                        bestOffset = offset;
                        bestShift = shift;
                        bestRow = Math.Max(firstRow, lastRow - 1);
                    }
                }
            }
            ExitRotate(bestShift, bestRow, rot, out var dx, out var dy);
            snap = new StationExitSnap(x + dx, y + dy, upper.Z, rot);
            return true;
        }

        /// <summary>
        /// Port of `exitRunSnap`: the head-house the pointer cell is inside (if any) and the
        /// bay column a run of `run` cells descending `rise` metres would take. False when no
        /// head-house covers the cell.
        /// </summary>
        public static bool TrySnapRunToExitBay(IReadOnlyList<StationModuleRecord> modules, int x, int y, int z,
            double run, double rise, out StationExitBaySnap snap, out string reason, int lanes = 1) {
            snap = default;
            reason = "";
            if (modules == null) { reason = "no-document"; return false; }
            if (run <= 0 || rise <= 0) { reason = "bad-run"; return false; }
            StationModuleRecord exit = null;
            for (int i = 0; i < modules.Count; i++) {
                var candidate = modules[i];
                if (!IsHeadHouse(candidate)) continue;
                if (!CoversCell(candidate, x, y, z)) continue;
                exit = candidate;
                break;
            }
            if (exit == null) { reason = "no-exit-bay"; return false; }
            int bays = StationFootprints.ExitBays(exit);
            ExitLocal(x - exit.X, y - exit.Y, exit.Rotation, out var lx, out _);
            double bay = Math.Max(0, Math.Min(Math.Max(0, bays - lanes), lx));
            ExitBayCell(exit.X, exit.Y, exit.Rotation, bay, out var topX, out var topY);
            ExitRotate(0, 1, exit.Rotation, out var fx, out var fy);
            var top = new StationPoint(topX, topY, z);
            var bottom = new StationPoint(topX - fx * run, topY - fy * run, z - rise);
            snap = new StationExitBaySnap(exit.Id, bay, top, bottom, StairRotFor((int)fx, (int)fy));
            return true;
        }

        // ------------------------------------------------------------- run geometry

        /// <summary>`exitCoversCell`: the cell lies under the head-house's floor plate.</summary>
        public static bool CoversCell(StationModuleRecord exit, int x, int y, int z) {
            if (exit == null || exit.Z != z || !IsHeadHouse(exit)) return false;
            var box = StationFootprints.ExitFloorBounds(exit);
            return x + 1 > box.X0 && x < box.X1 && y + 1 > box.Y0 && y < box.Y1;
        }

        /// <summary>`exitBayCell`: the world cell a run column lands on at the exit's own row.</summary>
        public static void ExitBayCell(int exitX, int exitY, int rotation, double column, out double x, out double y) {
            ExitRotate(column, 0, rotation, out var dx, out var dy);
            x = exitX + dx;
            y = exitY + dy;
        }

        /// <summary>`exitRotate`: a point in the exit's local plan → world plan offsets.</summary>
        public static void ExitRotate(double lx, double ly, int rotation, out double x, out double y) {
            switch (NormRot(rotation)) {
                case 1: x = -ly; y = lx; break;
                case 2: x = -lx; y = -ly; break;
                case 3: x = ly; y = -lx; break;
                default: x = lx; y = ly; break;
            }
        }

        /// <summary>`exitLocal`: the inverse of <see cref="ExitRotate"/>.</summary>
        public static void ExitLocal(double wx, double wy, int rotation, out double lx, out double ly) {
            switch (NormRot(rotation)) {
                case 1: lx = wy; ly = -wx; break;
                case 2: lx = -wx; ly = -wy; break;
                case 3: lx = -wy; ly = wx; break;
                default: lx = wx; ly = wy; break;
            }
        }

        /// <summary>`stairRotFor`: the placement turn whose run faces the unit step.</summary>
        public static int StairRotFor(int dx, int dy) {
            for (int r = 0; r < 4; r++) {
                StairFacing(r, out var fx, out var fy);
                if (fx == dx && fy == dy) return r;
            }
            return 0;
        }

        /// <summary>`stairFacing`: the unit cell step a run at `rotation` climbs along.</summary>
        public static void StairFacing(int rotation, out int dx, out int dy) {
            switch (NormRot(rotation)) {
                case 1: dx = 1; dy = 0; break;
                case 2: dx = 0; dy = -1; break;
                case 3: dx = -1; dy = 0; break;
                default: dx = 0; dy = 1; break;
            }
        }

        /// <summary>`stairTreadWidth` for an implied single flight.</summary>
        public static double StairTreadWidth(StationModuleRecord stair) {
            double width = stair.Config.Number("width", NarrowWidth);
            int size = -1;
            for (int i = 0; i < StairWidths.Length; i++) if (Math.Abs(StairWidths[i] - width) < 1e-6) { size = i; break; }
            var from = new StationPoint(stair.From.Value.X, stair.From.Value.Y, stair.From.Value.Z);
            var to = new StationPoint(stair.To.Value.X, stair.To.Value.Y, stair.To.Value.Z);
            return !stair.Config.Bool("block") && StairFlights(stair, from, to).Count == 1 && size >= 0
                ? size + 1 - 2 * StairRailProud
                : width;
        }

        static void StairSlide(double width, StationPoint from, StationPoint to, out double slideX, out double slideY) {
            slideX = 0; slideY = 0;
            double grid = StairOnBlockGrid(width) ? (StairRunBlocks(width) - 1) * .5 : 0;
            if (grid == 0) return;
            double dx = to.X - from.X;
            double dy = to.Y - from.Y;
            double run = Math.Sqrt(Sq(dx) + Sq(dy));
            if (run < 1e-6) return;
            slideX = Z(dy / run * grid);
            slideY = Z(-dx / run * grid);
        }

        static int StairRunBlocks(double width) =>
            Math.Max(1, Math.Min(3, (int)Math.Round(width + 2 * StairRailProud)));

        static bool StairOnBlockGrid(double width) =>
            Math.Abs(width + 2 * StairRailProud - StairRunBlocks(width)) < 1e-6;

        /// <summary>`stairFlights`: `cfg.flights` when authored, else the single implied run.</summary>
        static List<KeyValuePair<StationPoint, StationPoint>> StairFlights(StationModuleRecord stair, StationPoint from, StationPoint to) {
            var flights = ParseFlights(stair.Config.Json("flights"));
            if (flights.Count > 0) return flights;
            flights.Add(new KeyValuePair<StationPoint, StationPoint>(from, to));
            return flights;
        }

        /// <summary>
        /// The authored `cfg.flights` list, read as the save writes it
        /// (`[{from:{x,y,z},to:{x,y,z}},…]`) without Newtonsoft, exactly as the view
        /// layer's `StationRunGeometry.ParseFlights` does. A list that does not hold whole
        /// triples is ignored, which is how a save that authored nothing reads.
        /// </summary>
        static List<KeyValuePair<StationPoint, StationPoint>> ParseFlights(string json) {
            var flights = new List<KeyValuePair<StationPoint, StationPoint>>(2);
            if (string.IsNullOrEmpty(json)) return flights;
            var values = new List<double>(12);
            for (int i = 0; i + 3 < json.Length; i++) {
                if (json[i] != '"') continue;
                char axis = json[i + 1];
                if (axis != 'x' && axis != 'y' && axis != 'z') continue;
                if (json[i + 2] != '"') continue;
                int at = i + 3;
                while (at < json.Length && (json[at] == ' ' || json[at] == '\t')) at++;
                if (at >= json.Length || json[at] != ':') continue;
                at++;
                while (at < json.Length && (json[at] == ' ' || json[at] == '\t')) at++;
                int start = at;
                if (at < json.Length && (json[at] == '-' || json[at] == '+')) at++;
                while (at < json.Length && (char.IsDigit(json[at]) || json[at] == '.' || json[at] == 'e' || json[at] == 'E' ||
                       ((json[at] == '-' || json[at] == '+') && (json[at - 1] == 'e' || json[at - 1] == 'E')))) at++;
                if (at > start && double.TryParse(json.Substring(start, at - start), NumberStyles.Float,
                        CultureInfo.InvariantCulture, out var value)) values.Add(value);
                i = at - 1;
            }
            int count = values.Count / 6;
            if (count == 0 || values.Count % 6 != 0) return flights;
            for (int i = 0; i < count; i++) {
                int at = i * 6;
                flights.Add(new KeyValuePair<StationPoint, StationPoint>(
                    new StationPoint(values[at], values[at + 1], values[at + 2]),
                    new StationPoint(values[at + 3], values[at + 4], values[at + 5])));
            }
            return flights;
        }

        /// <summary>`escalatorRun`: the lane-1 endpoints shifted onto the run's centre.</summary>
        static void EscalatorCentreRun(StationModuleRecord run, StationPoint a, StationPoint b,
            out StationPoint from, out StationPoint to) {
            bool lowerFirst = a.Z != b.Z ? a.Z < b.Z : a.X != b.X ? a.X < b.X : a.Y < b.Y;
            var lower = lowerFirst ? a : b;
            var upper = lowerFirst ? b : a;
            double len = Math.Sqrt(Sq(upper.X - lower.X) + Sq(upper.Y - lower.Y));
            int width = StationFootprints.EscalatorWidth(run);
            double half = len > 0 ? (width - 1) * .5 / len : 0;
            double dx = (upper.Y - lower.Y) * half;
            double dy = -(upper.X - lower.X) * half;
            from = new StationPoint(a.X + dx, a.Y + dy, a.Z);
            to = new StationPoint(b.X + dx, b.Y + dy, b.Z);
        }

        static int Sign(double value) => value > 0 ? 1 : value < 0 ? -1 : 0;

        static int NormRot(int rot) => ((rot % 4) + 4) % 4;

        static double Sq(double value) => value * value;

        static double Z(double value) => value == 0 ? 0 : value;
    }
}

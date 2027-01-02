using System;
using System.Collections.Generic;
using System.Globalization;
using System.Runtime.CompilerServices;
using Metro.Build;
using Metro.Sim;
using UnityEngine;

namespace Metro.View {
    /// <summary>A run point in document metres. A stair flight's half landing is at `z = -7.5`, so
    /// the run helpers cannot be integer-only.</summary>
    public readonly struct StationRunPoint {
        public readonly double X, Y, Z;
        public StationRunPoint(double x, double y, double z) { X = x; Y = y; Z = z; }

        /// <summary>True when every coordinate is a whole cell (`escalatorLandings` can shift by .5).</summary>
        public bool IsCell =>
            Math.Abs(X - Math.Round(X)) < 1e-9 &&
            Math.Abs(Y - Math.Round(Y)) < 1e-9 &&
            Math.Abs(Z - Math.Round(Z)) < 1e-9;

        public override string ToString() =>
            X.ToString("0.###", CultureInfo.InvariantCulture) + "," +
            Y.ToString("0.###", CultureInfo.InvariantCulture) + "," +
            Z.ToString("0.###", CultureInfo.InvariantCulture);
    }

    /// <summary>One straight segment of a stair (`StairFlight` in `sim/types.ts`).</summary>
    public readonly struct StationStairFlight {
        public readonly StationRunPoint From, To;
        public StationStairFlight(StationRunPoint from, StationRunPoint to) { From = from; To = to; }
    }

    /// <summary>
    /// The run-family geometry the fence connection index and the exit opening both read:
    /// ports of `sim/stairs.ts` (`stairTreadWidth`, `stairFlights`, `stairFlightSlides`),
    /// `sim/escalators.ts` (`escalatorWidthOf`, `escalatorBodyWidth`, `escalatorRun`,
    /// `escalatorLandings`) and the `runTop` / `exitRunHalf` halves of `sim/exits.ts`.
    ///
    /// RCA 15 §4. `VerticalModuleViews` owns its own private copies of the stair-slide math
    /// (it builds the treads); they cannot be shared across the assembly boundary, so this
    /// file ports the same rules from the TypeScript oracle and each is pinned by its own
    /// fixture. Nothing here reads engine types.
    /// </summary>
    public static class StationRunGeometry {
        /// <summary>`ESCALATOR_BAND` (`sim/constants.ts`): the clear step band of the 窄 piece.</summary>
        public const double EscalatorBand = .68;
        /// <summary>`ESCALATOR_BALUSTRADE`: the 窄 piece's overall body width.</summary>
        public const double EscalatorBalustrade = .82;
        /// <summary>`ESCALATOR_SKIRT_INSET` (`sim/constants.ts`).</summary>
        public const double EscalatorSkirtInset = .08;
        /// <summary>Heavy-duty outer shell offsets for 2 m / 3 m escalators (`sim/constants.ts`).</summary>
        public const double EscalatorWideBodyInset = .08;
        public const double EscalatorWideBalustradeInset = .62;
        public const double EscalatorWideBandInset = .84;
        public const double EscalatorTripleBalustradeInset = .96;
        public const double EscalatorTripleBandInset = 1.26;
        /// <summary>`ESCALATOR_CASING_PROUD` (`sim/constants.ts`).</summary>
        public const double EscalatorCasingProud = .08;
        /// <summary>`STAIR_RAIL_PROUD` (`sim/constants.ts`).</summary>
        public const double StairRailProud = .105;

        static readonly double[] StairWidths = { EscalatorBand, 2 * EscalatorBand, 3 * EscalatorBand };

        public static int NormRot(int rot) => StationFootprints.NormRot(rot);

        /// <summary>Port of `track.rotateLocal`: local (i, j) turned into document offsets.</summary>
        public static void RotateLocal(int rot, double i, double j, out double x, out double y) =>
            StationFootprints.RotateLocal(rot, i, j, out x, out y);

        /// <summary>Port of `escalatorWidthOf`: 1–3, and an older save without one is 窄.</summary>
        public static int EscalatorWidth(ModuleFacts m) {
            int width = (int)Math.Round(m.Config.Number("width", 1));
            return width == 3 ? 3 : width == 2 ? 2 : 1;
        }

        /// <summary>Port of `isWideEscalatorShell`: true for 2 m / 3 m escalators (walkways excluded).</summary>
        public static bool IsWideEscalatorShell(ModuleFacts m) =>
            m != null && string.Equals(m.Type, "escalator", StringComparison.Ordinal) && EscalatorWidth(m) >= 2;

        /// <summary>Port of `escalatorBodyWidth`: truss/casing width; wide escalators expand close to the cell edge.</summary>
        public static double EscalatorBodyWidth(ModuleFacts m) {
            int width = EscalatorWidth(m);
            return IsWideEscalatorShell(m) ? width - EscalatorWideBodyInset : EscalatorBalustrade + (width - 1);
        }

        /// <summary>Port of `escalatorBandWidth`: clear moving step band between skirts.</summary>
        public static double EscalatorBandWidth(ModuleFacts m) {
            int width = EscalatorWidth(m);
            return IsWideEscalatorShell(m)
                ? width - (width == 3 ? EscalatorTripleBandInset : EscalatorWideBandInset)
                : EscalatorBand + (width - 1) - 2 * EscalatorSkirtInset;
        }

        /// <summary>Port of `escalatorBalustradeWidth`: clear glass spacing inside the casing.</summary>
        public static double EscalatorBalustradeWidth(ModuleFacts m) {
            int width = EscalatorWidth(m);
            return IsWideEscalatorShell(m)
                ? width - (width == 3 ? EscalatorTripleBalustradeInset : EscalatorWideBalustradeInset)
                : EscalatorBodyWidth(m) - 2 * EscalatorSkirtInset;
        }

        /// <summary>Port of `escalatorCorridorHalf`: swept casing half-width clamped inside the plan blocks.</summary>
        public static double EscalatorCorridorHalf(ModuleFacts m) =>
            Math.Min(EscalatorWidth(m) * .5 - .01, EscalatorBodyWidth(m) * .5 + EscalatorCasingProud);

        /// <summary>Port of `stairTreadTrim` (`sim/stairs.ts`).</summary>
        public static double StairTreadTrim(double run) => Math.Min(.5, Math.Max(0, (run - .4) * .5));

        /// <summary>Port of `escalatorRun`: the lane-1 endpoints shifted to the run's centre.</summary>
        public static void EscalatorRun(ModuleFacts m, out StationRunPoint from, out StationRunPoint to) {
            var a = new StationRunPoint(m.From.X, m.From.Y, m.From.Z);
            var b = new StationRunPoint(m.To.X, m.To.Y, m.To.Z);
            if (!m.From.HasValue || !m.To.HasValue) { from = a; to = b; return; }
            bool lowerFirst = m.From.Z != m.To.Z
                ? m.From.Z < m.To.Z
                : m.From.X != m.To.X
                    ? m.From.X < m.To.X
                    : m.From.Y < m.To.Y;
            var lower = lowerFirst ? a : b;
            var upper = lowerFirst ? b : a;
            double len = Math.Sqrt(Sq(upper.X - lower.X) + Sq(upper.Y - lower.Y));
            double half = len > 0 ? (EscalatorWidth(m) - 1) * .5 / len : 0;
            double dx = (upper.Y - lower.Y) * half;
            double dy = -(upper.X - lower.X) * half;
            from = new StationRunPoint(a.X + dx, a.Y + dy, a.Z);
            to = new StationRunPoint(b.X + dx, b.Y + dy, b.Z);
        }

        /// <summary>Port of <c>escalatorInclineRun</c> (<c>sim/escalators.ts</c>): exact incline inside
        /// integer landing cells; the remainder forms flat terminal tracks.</summary>
        public static void EscalatorInclineRun(ModuleFacts m, out StationRunPoint from, out StationRunPoint to, out double inset, double landingRiseDelta = 0) {
            EscalatorRun(m, out var runFrom, out var runTo);
            inset = 0;
            if (m == null || !string.Equals(m.Type, "escalator", StringComparison.Ordinal)) {
                from = runFrom;
                to = runTo;
                return;
            }
            double angle = m.Config.Number("incline", 30);
            if (angle == 0) {
                from = runFrom;
                to = runTo;
                return;
            }
            double dx = runTo.X - runFrom.X;
            double dy = runTo.Y - runFrom.Y;
            double horizontal = Math.Sqrt(Sq(dx) + Sq(dy));
            if (horizontal <= 1e-9) {
                from = runFrom;
                to = runTo;
                return;
            }
            double inclineRun = Math.Abs(runTo.Z - runFrom.Z + landingRiseDelta) / Math.Tan(angle * Math.PI / 180.0);
            inset = Math.Max(0, (horizontal - inclineRun) * 0.5);
            from = new StationRunPoint(runFrom.X + dx / horizontal * inset, runFrom.Y + dy / horizontal * inset, runFrom.Z);
            to = new StationRunPoint(runTo.X - dx / horizontal * inset, runTo.Y - dy / horizontal * inset, runTo.Z);
        }

        /// <summary>
        /// Port of `escalatorLandings`, which `walkwayLandings` also returns. A width-2/3 run adds
        /// one pair per extra lane, and those pairs are **fractional** cells: the fence index only
        /// ever queries whole cells, so only whole landings can ever match (`IsCell`).
        /// </summary>
        public static List<StationRunPoint> EscalatorLandings(ModuleFacts m) {
            var outPoints = new List<StationRunPoint>(8);
            if (!m.From.HasValue || !m.To.HasValue) {
                outPoints.Add(new StationRunPoint(m.X, m.Y, m.Z));
                return outPoints;
            }
            int width = EscalatorWidth(m);
            var from = new StationRunPoint(m.From.X, m.From.Y, m.From.Z);
            var to = new StationRunPoint(m.To.X, m.To.Y, m.To.Z);
            if (width == 1) { outPoints.Add(from); outPoints.Add(to); return outPoints; }
            EscalatorRun(m, out var runFrom, out var runTo);
            double dx = 2 * (runFrom.X - from.X) / (width - 1);
            double dy = 2 * (runFrom.Y - from.Y) / (width - 1);
            outPoints.Add(from);
            outPoints.Add(to);
            for (int lane = 1; lane < width; lane++) {
                outPoints.Add(new StationRunPoint(from.X + dx * lane, from.Y + dy * lane, from.Z));
                outPoints.Add(new StationRunPoint(to.X + dx * lane, to.Y + dy * lane, to.Z));
            }
            return outPoints;
        }

        /// <summary>Port of `stairTreadWidth` (§5.1): a straight catalogue stair fills its blocks less
        /// the two outer balustrades; a turning or block piece keeps its stored width.</summary>
        public static double StairTreadWidth(ModuleFacts m) {
            double width = m.Config.Number("width", EscalatorBand);
            int size = -1;
            for (int i = 0; i < StairWidths.Length; i++) if (Math.Abs(StairWidths[i] - width) < 1e-6) { size = i; break; }
            return !m.Config.Bool("block") && StairFlights(m).Count == 1 && size >= 0
                ? size + 1 - 2 * StairRailProud
                : width;
        }

        public static int StairRunBlocks(double width) =>
            Math.Max(1, Math.Min(3, (int)Math.Round(width + 2 * StairRailProud)));

        public static bool StairOnBlockGrid(double width) =>
            Math.Abs(width + 2 * StairRailProud - StairRunBlocks(width)) < 1e-6;

        static double StairReturnSlide(double offset, double width) {
            double step = offset - (width + 2 * StairRailProud);
            double limit = Math.Max(0, width * .5 - .25);
            return Math.Max(0, Math.Min(step, limit));
        }

        /// <summary>Port of `stairFlights`: `cfg.flights` when the save authored a turn, else the
        /// single implied run `from → to`.</summary>
        public static List<StationStairFlight> StairFlights(ModuleFacts m) {
            var authored = ParseFlights(m.Config.Json("flights"));
            if (authored.Count > 0) return authored;
            var outFlights = new List<StationStairFlight>(1);
            if (m.From.HasValue && m.To.HasValue) {
                outFlights.Add(new StationStairFlight(
                    new StationRunPoint(m.From.X, m.From.Y, m.From.Z),
                    new StationRunPoint(m.To.X, m.To.Y, m.To.Z)));
            }
            return outFlights;
        }

        /// <summary>
        /// The authored `cfg.flights` list. The facts layer keeps nested config as its own JSON, and
        /// `Metro.View` cannot use Newtonsoft, so this reads the one shape a stair writes —
        /// `[{from:{x,y,z},to:{x,y,z}},…]` — by taking each `"x"`/`"y"`/`"z"` value in document
        /// order. A list that does not hold whole triples is ignored (the caller falls back to
        /// `from`/`to`), which is also how a save that authored nothing reads.
        /// </summary>
        static List<StationStairFlight> ParseFlights(string json) {
            var outFlights = new List<StationStairFlight>(4);
            if (string.IsNullOrEmpty(json)) return outFlights;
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
            if (count == 0 || values.Count % 6 != 0) return outFlights;
            for (int i = 0; i < count; i++) {
                int at = i * 6;
                outFlights.Add(new StationStairFlight(
                    new StationRunPoint(values[at], values[at + 1], values[at + 2]),
                    new StationRunPoint(values[at + 3], values[at + 4], values[at + 5])));
            }
            return outFlights;
        }

        /// <summary>
        /// Port of `stairFlightSlides`: how far each flight's tread band is slid across its walking
        /// line so a block-grid run fills whole blocks. The fence index reads the band, so a
        /// switchback's returning flight lands on the cells its handrail really stands in.
        /// </summary>
        public static List<StationRunPoint> StairFlightSlides(ModuleFacts m, List<StationStairFlight> flights) {
            var slides = new List<StationRunPoint>(flights.Count);
            for (int i = 0; i < flights.Count; i++) slides.Add(new StationRunPoint(0, 0, 0));
            double width = m.Config.Number("width", EscalatorBand);
            if (flights.Count == 0) return slides;
            if (flights.Count > 2 && string.Equals(m.Config.Text("style"), "centerForward", StringComparison.Ordinal)) {
                double grid = StationOnGrid(width);
                if (grid == 0) return slides;
                for (int i = 0; i < flights.Count; i++) {
                    double dx = flights[i].To.X - flights[i].From.X;
                    double dy = flights[i].To.Y - flights[i].From.Y;
                    double run = Math.Sqrt(Sq(dx) + Sq(dy));
                    if (run < 1e-6) continue;
                    slides[i] = new StationRunPoint(Z(dy / run * grid), Z(-dx / run * grid), 0);
                }
                return slides;
            }
            if (flights.Count == 1) {
                double grid = StationOnGrid(StairTreadWidth(m));
                if (grid == 0) return slides;
                var f = flights[0];
                var lower = f.From.Z <= f.To.Z ? f.From : f.To;
                var upper = f.From.Z <= f.To.Z ? f.To : f.From;
                double dx = upper.X - lower.X;
                double dy = upper.Y - lower.Y;
                double run = Math.Sqrt(Sq(dx) + Sq(dy));
                if (run < 1e-6) return slides;
                slides[0] = new StationRunPoint(Z(dy / run * grid), Z(-dx / run * grid), 0);
                return slides;
            }
            if (flights.Count < 2) return slides;
            var first = flights[0];
            var second = flights[1];
            double firstRun = Math.Sqrt(Sq(first.To.X - first.From.X) + Sq(first.To.Y - first.From.Y));
            if (firstRun < 1e-6) return slides;
            double ux = (first.To.X - first.From.X) / firstRun;
            double uy = (first.To.Y - first.From.Y) / firstRun;
            double grid2 = StationOnGrid(width);
            double d2x = second.To.X - second.From.X;
            double d2y = second.To.Y - second.From.Y;
            // A 90° turn (or chain of turns): the first leg grows toward the turn, and every
            // later leg grows forward along the way the leg before it travelled.
            if (Math.Abs(d2x * ux + d2y * uy) < 1e-9) {
                double hand = d2x * uy - d2y * ux >= 0 ? 1 : -1;
                slides[0] = new StationRunPoint(Z(uy * grid2 * hand), Z(-ux * grid2 * hand), 0);
                for (int i = 1; i < flights.Count; i++) {
                    var p = flights[i - 1];
                    double len = Math.Sqrt(Sq(p.To.X - p.From.X) + Sq(p.To.Y - p.From.Y));
                    if (len < 1e-6) continue;
                    slides[i] = new StationRunPoint(Z((p.To.X - p.From.X) / len * grid2), Z((p.To.Y - p.From.Y) / len * grid2), 0);
                }
                return slides;
            }
            double rx = second.From.X - first.From.X;
            double ry = second.From.Y - first.From.Y;
            double across = rx * -uy + ry * ux;
            double slide = StairReturnSlide(Math.Abs(across), width);
            double side = across == 0 ? 0 : across > 0 ? -1 : 1;
            slides[0] = new StationRunPoint(Z(uy * grid2), Z(-ux * grid2), 0);
            for (int i = 1; i < flights.Count; i++) {
                slides[i] = (i % 2 == 1)
                    ? new StationRunPoint(Z(uy * grid2 - uy * side * slide), Z(-ux * grid2 + ux * side * slide), 0)
                    : new StationRunPoint(Z(uy * grid2), Z(-ux * grid2), 0);
            }
            return slides;
        }

        static double StationOnGrid(double width) => StairOnBlockGrid(width) ? (StairRunBlocks(width) - 1) * .5 : 0;

        /// <summary>Normalise -0 to 0, so a caller's arithmetic matches the source's printed values.</summary>
        static double Z(double value) => value == 0 ? 0 : value;

        /// <summary>
        /// Port of `runTop` (`sim/exits.ts`): the upper landing of a run, shifted onto the lane the
        /// run's body is centred on. Null for a module that is not a stair/escalator/lift.
        /// </summary>
        public static StationRunPoint? RunTop(ModuleFacts run) {
            if (run == null) return null;
            if (run.Type == "escalator") {
                EscalatorRun(run, out var from, out var to);
                return from.Z >= to.Z ? from : to;
            }
            if (run.Type == "stair") {
                if (!run.From.HasValue || !run.To.HasValue) return null;
                bool fromIsTop = run.From.Z >= run.To.Z;
                var top = fromIsTop ? run.From : run.To;
                var flights = StairFlights(run);
                var slides = StairFlightSlides(run, flights);
                int index = fromIsTop ? 0 : slides.Count - 1;
                var slide = index >= 0 && index < slides.Count ? slides[index] : default;
                return new StationRunPoint(top.X + slide.X, top.Y + slide.Y, top.Z);
            }
            if (run.Type == "lift") {
                if (!run.From.HasValue || !run.To.HasValue) return null;
                var top = run.From.Z >= run.To.Z ? run.From : run.To;
                return new StationRunPoint(top.X, top.Y, top.Z);
            }
            return null;
        }

        /// <summary>Port of `exitRunHalf`: the half-width of the wellway one run opens, its own
        /// block or its swept width plus the casing/rail it stands proud by.</summary>
        public static double ExitRunHalf(ModuleFacts run) {
            double swept = 0;
            switch (run.Type) {
                case "escalator": swept = EscalatorCorridorHalf(run); break;
                case "stair": swept = StairTreadWidth(run) / 2 + StairRailProud; break;
                case "lift": swept = LiftSize(run) / 2.0; break;
            }
            return Math.Max(.5, swept);
        }

        /// <summary>Port of `liftSizeOf`: 3 for the large shaft, 2 otherwise.</summary>
        public static int LiftSize(ModuleFacts lift) {
            int size = (int)Math.Round(lift.Config.Number("size", 2));
            return size == 3 ? 3 : 2;
        }

        const double LandingJoinZEps = 1e-6;
        const double LandingJoinCellEps = 1e-6;
        const double LandingJoinInsetMin = -0.05;
        const double LandingJoinInsetMax = 0.35;

        /// <summary>Port of `stairQuarterTurn`: two perpendicular flights meeting at a corner square.</summary>
        public static bool IsStairQuarterTurn(IReadOnlyList<StationStairFlight> flights) =>
            flights != null && flights.Count == 2 && IsStairQuarterTurnAt(flights, 0);

        /// <summary>True when the landing between flights <paramref name="index"/> and <c>index + 1</c> is a 90° corner.</summary>
        public static bool IsStairQuarterTurnAt(IReadOnlyList<StationStairFlight> flights, int index) {
            if (flights == null || index < 0 || index + 1 >= flights.Count) return false;
            double d0x = flights[index].To.X - flights[index].From.X;
            double d0y = flights[index].To.Y - flights[index].From.Y;
            double d1x = flights[index + 1].To.X - flights[index + 1].From.X;
            double d1y = flights[index + 1].To.Y - flights[index + 1].From.Y;
            return Math.Abs(d0x * d1x + d0y * d1y) < 1e-6;
        }

        /// <summary>Port of `stairLandingShape`: world-metre footprint of interior landing <paramref name="index"/>.</summary>
        public static StationStairLandingShape StairLandingShape(
            IReadOnlyList<StationStairFlight> flights,
            IReadOnlyList<StationRunPoint> slides,
            string style,
            double savedWidth,
            double treadWidth,
            int index) {
            if (IsStairQuarterTurnAt(flights, index)) {
                var corner = flights[index].To;
                int lanes = StairOnBlockGrid(savedWidth) ? StairRunBlocks(savedWidth) : 1;
                var slide = slides != null && index + 1 < slides.Count ? slides[index + 1] : default;
                var out2 = flights[index + 1];
                bool alongX = Math.Abs(out2.To.X - out2.From.X) > 1e-6;
                int ux = Math.Sign(out2.To.X - out2.From.X);
                int uy = Math.Sign(out2.To.Y - out2.From.Y);
                int reach = (int)Math.Round(alongX
                    ? Math.Abs(out2.From.X - corner.X)
                    : Math.Abs(out2.From.Y - corner.Y)) + 1;
                int depth = index == 0 ? reach : Math.Max(reach, lanes);
                int dir = index == 0 ? 1 : -1;
                double centre = (alongX ? corner.Y : corner.X) + 0.5 + (alongX ? slide.Y : slide.X);
                double lo = centre - treadWidth * 0.5;
                double hi = centre + treadWidth * 0.5;
                int minRun = int.MaxValue, maxRun = int.MinValue;
                for (int along = 0; along < depth; along++) {
                    int c = (int)Math.Round(alongX ? corner.X + dir * ux * along : corner.Y + dir * uy * along);
                    if (c < minRun) minRun = c;
                    if (c > maxRun) maxRun = c;
                }
                double a0 = minRun, a1 = maxRun + 1;
                return alongX
                    ? new StationStairLandingShape(a0, lo, a1, hi, corner.Z)
                    : new StationStairLandingShape(lo, a0, hi, a1, corner.Z);
            }
            var a = flights[index].To;
            var b = flights[index + 1].From;
            var s0 = slides != null && index < slides.Count ? slides[index] : default;
            var s1 = slides != null && index + 1 < slides.Count ? slides[index + 1] : default;
            double ax = a.X + 0.5 + s0.X;
            double ay = a.Y + 0.5 + s0.Y;
            double bx = b.X + 0.5 + s1.X;
            double by = b.Y + 0.5 + s1.Y;
            double cx = (ax + bx) * 0.5;
            double cy = (ay + by) * 0.5;
            bool alignedForward = string.Equals(style, "centerForward", StringComparison.Ordinal);
            bool acrossX = Math.Abs(a.X - b.X) > 1e-6 || (alignedForward && Math.Abs(flights[index].From.X - a.X) < 1e-6);
            bool acrossY = Math.Abs(a.Y - b.Y) > 1e-6 || (alignedForward && Math.Abs(flights[index].From.Y - a.Y) < 1e-6);
            bool corner2 = !acrossX && !acrossY;
            double sx = acrossX ? Math.Abs(bx - ax) + savedWidth : corner2 ? savedWidth : 1.0;
            double sy = acrossY ? Math.Abs(by - ay) + savedWidth : corner2 ? savedWidth : 1.0;
            return new StationStairLandingShape(cx - sx * 0.5, cy - sy * 0.5, cx + sx * 0.5, cy + sy * 0.5, a.Z);
        }

        public static StationStairLandingShape StairLandingShape(ModuleFacts m, int index) {
            var flights = StairFlights(m);
            var slides = StairFlightSlides(m, flights);
            string style = m.Config.Text("style");
            double savedWidth = m.Config.Number("width", EscalatorBand);
            double treadWidth = StairTreadWidth(m);
            return StairLandingShape(flights, slides, style, savedWidth, treadWidth, index);
        }

        struct LandingJoinInfo {
            public StationStairLandingShape Shape;
            public int Cx0, Cx1, Cy0, Cy1;
            public List<StationStairLandingSpan> North, South, West, East;
        }

        static string LandingAttachEdge(StationRunPoint from, StationRunPoint to) {
            double dx = to.X - from.X;
            double dy = to.Y - from.Y;
            return Math.Abs(dx) >= Math.Abs(dy) ? (dx > 0 ? "e" : "w") : (dy > 0 ? "n" : "s");
        }

        static List<StationStairLandingSpan> MergeLandingSpans(List<StationStairLandingSpan> spans) {
            if (spans == null || spans.Count <= 1) return spans ?? new List<StationStairLandingSpan>();
            spans.Sort((a, b) => a.Lo != b.Lo ? a.Lo.CompareTo(b.Lo) : a.Hi.CompareTo(b.Hi));
            var merged = new List<StationStairLandingSpan>(spans.Count) { spans[0] };
            for (int i = 1; i < spans.Count; i++) {
                var cur = merged[merged.Count - 1];
                var next = spans[i];
                if (next.Lo <= cur.Hi) merged[merged.Count - 1] = new StationStairLandingSpan(cur.Lo, Math.Max(cur.Hi, next.Hi));
                else merged.Add(next);
            }
            return merged;
        }

        static LandingJoinInfo BuildLandingJoinInfo(
            IReadOnlyList<StationStairFlight> flights,
            IReadOnlyList<StationRunPoint> slides,
            string style,
            double savedWidth,
            double treadWidth,
            int index) {
            var shape = StairLandingShape(flights, slides, style, savedWidth, treadWidth, index);
            int cx0 = (int)Math.Floor(shape.X0 + LandingJoinCellEps);
            int cx1 = (int)Math.Ceiling(shape.X1 - LandingJoinCellEps);
            int cy0 = (int)Math.Floor(shape.Y0 + LandingJoinCellEps);
            int cy1 = (int)Math.Ceiling(shape.Y1 - LandingJoinCellEps);
            var fin = flights[index];
            var fout = flights[index + 1];
            var slideIn = slides != null && index < slides.Count ? slides[index] : default;
            var slideOut = slides != null && index + 1 < slides.Count ? slides[index + 1] : default;
            string inEdge = LandingAttachEdge(fin.To, fin.From);
            string outEdge = LandingAttachEdge(fout.From, fout.To);
            bool forwardOffset =
                (fin.To.X - fin.From.X) * (fout.To.X - fout.From.X) +
                (fin.To.Y - fin.From.Y) * (fout.To.Y - fout.From.Y) > 0;

            List<StationStairLandingSpan> ExposedFor(string edge) {
                double inset;
                switch (edge) {
                    case "w": inset = shape.X0 - cx0; break;
                    case "e": inset = cx1 - shape.X1; break;
                    case "s": inset = shape.Y0 - cy0; break;
                    default: inset = cy1 - shape.Y1; break;
                }
                var outSpans = new List<StationStairLandingSpan>(2);
                if (inset < LandingJoinInsetMin || inset > LandingJoinInsetMax) return outSpans;
                bool horizontal = edge == "s" || edge == "n";
                int lo = horizontal ? cx0 : cy0;
                int hi = horizontal ? cx1 : cy1;
                if (hi <= lo) return outSpans;
                if (edge != inEdge && edge != outEdge) {
                    outSpans.Add(new StationStairLandingSpan(lo, hi));
                    return outSpans;
                }
                if (!forwardOffset) return outSpans;
                var end = edge == inEdge ? fin.To : fout.From;
                var slide = edge == inEdge ? slideIn : slideOut;
                double centre = horizontal ? end.X + 0.5 + slide.X : end.Y + 0.5 + slide.Y;
                int occLo = (int)Math.Floor(centre - treadWidth * 0.5 + LandingJoinCellEps);
                int occHi = (int)Math.Ceiling(centre + treadWidth * 0.5 - LandingJoinCellEps);
                if (occLo > lo) outSpans.Add(new StationStairLandingSpan(lo, Math.Min(hi, occLo)));
                if (occHi < hi) outSpans.Add(new StationStairLandingSpan(Math.Max(lo, occHi), hi));
                return outSpans;
            }

            return new LandingJoinInfo {
                Shape = shape,
                Cx0 = cx0, Cx1 = cx1, Cy0 = cy0, Cy1 = cy1,
                North = ExposedFor("n"),
                South = ExposedFor("s"),
                West = ExposedFor("w"),
                East = ExposedFor("e"),
            };
        }

        /// <summary>Exposed whole-cell edge spans and footprint bounds of one interior stair landing.</summary>
        public readonly struct StationStairLandingExposed {
            public readonly StationStairLandingShape Shape;
            public readonly int Cx0, Cx1, Cy0, Cy1;
            public readonly StationStairLandingSpan[] North, South, West, East;

            public StationStairLandingExposed(
                StationStairLandingShape shape,
                int cx0, int cx1, int cy0, int cy1,
                StationStairLandingSpan[] north,
                StationStairLandingSpan[] south,
                StationStairLandingSpan[] west,
                StationStairLandingSpan[] east) {
                Shape = shape;
                Cx0 = cx0; Cx1 = cx1; Cy0 = cy0; Cy1 = cy1;
                North = north ?? Array.Empty<StationStairLandingSpan>();
                South = south ?? Array.Empty<StationStairLandingSpan>();
                West = west ?? Array.Empty<StationStairLandingSpan>();
                East = east ?? Array.Empty<StationStairLandingSpan>();
            }
        }

        /// <summary>Exposed perimeter intervals of interior landing <paramref name="index"/> for walk-graph projection.</summary>
        public static StationStairLandingExposed StairLandingExposedEdges(
            IReadOnlyList<StationStairFlight> flights,
            IReadOnlyList<StationRunPoint> slides,
            string style,
            double savedWidth,
            double treadWidth,
            int index) {
            var info = BuildLandingJoinInfo(flights, slides, style, savedWidth, treadWidth, index);
            return new StationStairLandingExposed(
                info.Shape,
                info.Cx0, info.Cx1, info.Cy0, info.Cy1,
                info.North.Count > 0 ? info.North.ToArray() : Array.Empty<StationStairLandingSpan>(),
                info.South.Count > 0 ? info.South.ToArray() : Array.Empty<StationStairLandingSpan>(),
                info.West.Count > 0 ? info.West.ToArray() : Array.Empty<StationStairLandingSpan>(),
                info.East.Count > 0 ? info.East.ToArray() : Array.Empty<StationStairLandingSpan>());
        }

        /// <summary>Port of `sim/stairs.ts:stairLandingJoins` for a <see cref="ModuleFacts"/> stair.</summary>
        public static StationStairLandingJoins StairLandingJoins(IReadOnlyList<ModuleFacts> modules, ModuleFacts m, int index) {
            if (m == null || !string.Equals(m.Type, "stair", StringComparison.Ordinal) || m.Config.Bool("block"))
                return StationStairLandingJoins.Empty;
            var flights = StairFlights(m);
            if (index < 0 || index + 1 >= flights.Count) return StationStairLandingJoins.Empty;
            var slides = StairFlightSlides(m, flights);
            return StairLandingJoins(modules, m.Id, m, flights, slides, m.Config.Text("style"),
                m.Config.Number("width", EscalatorBand), StairTreadWidth(m), index);
        }

        /// <summary>
        /// Port of `sim/stairs.ts:stairLandingJoins`: find aligned interior-landing seams for
        /// landing <paramref name="index"/> of a multi-run stair independently of its other platforms.
        /// </summary>
        public static StationStairLandingJoins StairLandingJoins(
            IReadOnlyList<ModuleFacts> modules,
            string selfId,
            ModuleFacts selfFacts,
            IReadOnlyList<StationStairFlight> flights,
            IReadOnlyList<StationRunPoint> slides,
            string style,
            double savedWidth,
            double treadWidth,
            int index) {
            if (modules == null || modules.Count == 0 || flights == null || index < 0 || index + 1 >= flights.Count)
                return StationStairLandingJoins.Empty;
            var mine = BuildLandingJoinInfo(flights, slides, style, savedWidth, treadWidth, index);
            List<StationStairLandingSpan> rawN = null, rawS = null, rawW = null, rawE = null;

            void Collect(List<StationStairLandingSpan> mySpans, List<StationStairLandingSpan> otherSpans, ref List<StationStairLandingSpan> target) {
                if (mySpans == null || mySpans.Count == 0 || otherSpans == null || otherSpans.Count == 0) return;
                for (int a = 0; a < mySpans.Count; a++) {
                    for (int b = 0; b < otherSpans.Count; b++) {
                        int lo = Math.Max(mySpans[a].Lo, otherSpans[b].Lo);
                        int hi = Math.Min(mySpans[a].Hi, otherSpans[b].Hi);
                        if (hi > lo) (target ??= new List<StationStairLandingSpan>(2)).Add(new StationStairLandingSpan(lo, hi));
                    }
                }
            }

            for (int mIdx = 0; mIdx < modules.Count; mIdx++) {
                var other = modules[mIdx];
                if (other == null) continue;
                if (ReferenceEquals(other, selfFacts) || (!string.IsNullOrEmpty(selfId) && string.Equals(other.Id, selfId, StringComparison.Ordinal)))
                    continue;
                if (!string.Equals(other.Type, "stair", StringComparison.Ordinal) || other.Config.Bool("block"))
                    continue;
                var otherFlights = StairFlights(other);
                if (otherFlights.Count < 2) continue;
                List<StationRunPoint> otherSlides = null;
                string otherStyle = null;
                double otherSavedW = 0, otherTreadW = 0;
                for (int j = 0; j + 1 < otherFlights.Count; j++) {
                    if (Math.Abs(otherFlights[j].To.Z - mine.Shape.Z) > LandingJoinZEps) continue;
                    if (otherSlides == null) {
                        otherSlides = StairFlightSlides(other, otherFlights);
                        otherStyle = other.Config.Text("style");
                        otherSavedW = other.Config.Number("width", EscalatorBand);
                        otherTreadW = StairTreadWidth(other);
                    }
                    var otherShape = StairLandingShape(otherFlights, otherSlides, otherStyle, otherSavedW, otherTreadW, j);
                    if (Math.Abs(otherShape.Z - mine.Shape.Z) > LandingJoinZEps) continue;
                    int ocx0 = (int)Math.Floor(otherShape.X0 + LandingJoinCellEps);
                    int ocx1 = (int)Math.Ceiling(otherShape.X1 - LandingJoinCellEps);
                    int ocy0 = (int)Math.Floor(otherShape.Y0 + LandingJoinCellEps);
                    int ocy1 = (int)Math.Ceiling(otherShape.Y1 - LandingJoinCellEps);
                    bool touchE = mine.Cx1 == ocx0 && mine.Cy0 < ocy1 && ocy0 < mine.Cy1;
                    bool touchW = mine.Cx0 == ocx1 && mine.Cy0 < ocy1 && ocy0 < mine.Cy1;
                    bool touchN = mine.Cy1 == ocy0 && mine.Cx0 < ocx1 && ocx0 < mine.Cx1;
                    bool touchS = mine.Cy0 == ocy1 && mine.Cx0 < ocx1 && ocx0 < mine.Cx1;
                    if (!touchE && !touchW && !touchN && !touchS) continue;
                    var theirs = BuildLandingJoinInfo(otherFlights, otherSlides, otherStyle, otherSavedW, otherTreadW, j);
                    if (touchE) Collect(mine.East, theirs.West, ref rawE);
                    if (touchW) Collect(mine.West, theirs.East, ref rawW);
                    if (touchN) Collect(mine.North, theirs.South, ref rawN);
                    if (touchS) Collect(mine.South, theirs.North, ref rawS);
                }
            }

            if (rawN == null && rawS == null && rawW == null && rawE == null) return StationStairLandingJoins.Empty;
            return new StationStairLandingJoins(
                MergeLandingSpans(rawN),
                MergeLandingSpans(rawS),
                MergeLandingSpans(rawW),
                MergeLandingSpans(rawE));
        }

        static double Sq(double v) => v * v;
    }

    /// <summary>One landing slab footprint (`sim/stairs.ts:StairLandingShape`).</summary>
    public readonly struct StationStairLandingShape {
        public readonly double X0, Y0, X1, Y1, Z;
        public StationStairLandingShape(double x0, double y0, double x1, double y1, double z) {
            X0 = x0; Y0 = y0; X1 = x1; Y1 = y1; Z = z;
        }
    }

    /// <summary>Whole-cell aligned span `[Lo, Hi]` along one edge of an interior stair landing.</summary>
    public readonly struct StationStairLandingSpan {
        public readonly int Lo;
        public readonly int Hi;
        public StationStairLandingSpan(int lo, int hi) { Lo = lo; Hi = hi; }
    }

    /// <summary>
    /// Connected interior-landing spans along each edge of one multi-run stair landing
    /// (`sim/stairs.ts:StairLandingJoins`).
    /// </summary>
    public sealed class StationStairLandingJoins {
        public static readonly StationStairLandingJoins Empty = new StationStairLandingJoins(
            Array.Empty<StationStairLandingSpan>(), Array.Empty<StationStairLandingSpan>(),
            Array.Empty<StationStairLandingSpan>(), Array.Empty<StationStairLandingSpan>());

        public readonly IReadOnlyList<StationStairLandingSpan> North;
        public readonly IReadOnlyList<StationStairLandingSpan> South;
        public readonly IReadOnlyList<StationStairLandingSpan> West;
        public readonly IReadOnlyList<StationStairLandingSpan> East;

        public StationStairLandingJoins(
            IReadOnlyList<StationStairLandingSpan> north,
            IReadOnlyList<StationStairLandingSpan> south,
            IReadOnlyList<StationStairLandingSpan> west,
            IReadOnlyList<StationStairLandingSpan> east) {
            North = north ?? Array.Empty<StationStairLandingSpan>();
            South = south ?? Array.Empty<StationStairLandingSpan>();
            West = west ?? Array.Empty<StationStairLandingSpan>();
            East = east ?? Array.Empty<StationStairLandingSpan>();
        }

        public IReadOnlyList<StationStairLandingSpan> Of(string edge) {
            switch (edge) {
                case "n": return North;
                case "s": return South;
                case "w": return West;
                case "e": return East;
                default: return Array.Empty<StationStairLandingSpan>();
            }
        }
    }

    /// <summary>An angled fence arm bridging from a fence's centre post `(0, 0)` across an axis transition.</summary>
    public readonly struct StationAngledFenceLink {
        /// <summary>Local CCW angle in radians from the fence's axis `+x` direction.</summary>
        public readonly float AngleRad;
        /// <summary>Arm length in metres from `(0, 0)` to the midpoint or target face.</summary>
        public readonly float Reach;
        /// <summary>Target module id (for diagnostics/tests).</summary>
        public readonly string TargetId;

        public StationAngledFenceLink(float angleRad, float reach, string targetId) {
            AngleRad = angleRad;
            Reach = reach;
            TargetId = targetId ?? "";
        }
    }

    /// <summary>
    /// Document-space port of `fenceConnectionIndex` (`game/src/sim/fences.ts`), the lookup a fence
    /// panel is built from (RCA 15 §4).
    ///
    /// One pass over the saved modules builds three lookups — fences by cell, gates by cell, and
    /// the rail landings a fence run may butt into (a stair's full-width band, an escalator's or
    /// walkway's own landings) — so a cell's four questions cost four lookups, not a scan. A
    /// neighbour counts when it holds a fence, a rail landing, or a gate whose **machine** body
    /// faces that way (`gateSolidFaces`): the lane side is a doorway the run must end at.
    ///
    /// Every sub-rule of the source is ported. The one that is **not** covered here is the
    /// preview overlay (`previewCandidates` in `modelNeighbours`): a document index cannot see an
    /// uncommitted hover piece, so the edit-time preview keeps its own small index over this one.
    /// </summary>
    public sealed class StationFenceConnections {
        [Flags]
        public enum RailSides : byte { East = 1, West = 2, North = 4, South = 8 }

        public static readonly StationFenceConnections Empty = new StationFenceConnections(null);

        static readonly ConditionalWeakTable<object, StationFenceConnections> Cache =
            new ConditionalWeakTable<object, StationFenceConnections>();

        readonly Dictionary<long, List<ModuleFacts>> fences;
        readonly Dictionary<long, List<ModuleFacts>> gates;
        readonly HashSet<long> landings;
        readonly Dictionary<long, byte> pillarSides;
        readonly Dictionary<long, RailSides> stairRails;

        const byte PillarPosX = 1, PillarNegX = 2, PillarPosY = 4, PillarNegY = 8;

        StationFenceConnections(IReadOnlyList<ModuleFacts> modules) {
            fences = new Dictionary<long, List<ModuleFacts>>();
            gates = new Dictionary<long, List<ModuleFacts>>();
            landings = new HashSet<long>();
            pillarSides = new Dictionary<long, byte>();
            stairRails = new Dictionary<long, RailSides>();
            if (modules == null) return;
            for (int i = 0; i < modules.Count; i++) {
                var m = modules[i];
                if (m == null) continue;
                switch (m.Type) {
                    case "fence":
                        Add(fences, m);
                        break;
                    case "gate":
                        Add(gates, m);
                        break;
                    case "stair":
                        if (m.Config.Bool("block")) break;
                        AddStairLandings(m);
                        break;
                    case "escalator":
                    case "walkway":
                        AddEscalatorLandings(m);
                        break;
                }
            }
        }

        /// <summary>The document-level index, built once per module list and reused.</summary>
        public static StationFenceConnections For(IReadOnlyList<ModuleFacts> modules) {
            if (modules == null) return Empty;
            if (Cache.TryGetValue(modules, out var cached)) return cached;
            var built = new StationFenceConnections(modules);
            Cache.Add(modules, built);
            return built;
        }

        /// <summary>The same index for a parsed document, built once per document and reused.</summary>
        public static StationFenceConnections ForDocument(StationDocument document) {
            if (document == null) return Empty;
            if (Cache.TryGetValue(document, out var cached)) return cached;
            var facts = new ModuleFacts[document.Modules.Count];
            int count = 0;
            for (int i = 0; i < document.Modules.Count; i++) {
                var record = document.Modules[i];
                if (record?.Facts != null) facts[count++] = record.Facts;
            }
            if (count != facts.Length) Array.Resize(ref facts, count);
            var built = For(facts);
            Cache.Add(document, built);
            return built;
        }

        public int FenceModules {
            get {
                int count = 0;
                foreach (var pair in fences) count += pair.Value.Count;
                return count;
            }
        }

        public int GateModules {
            get {
                int count = 0;
                foreach (var pair in gates) count += pair.Value.Count;
                return count;
            }
        }

        public int LandingCells => landings.Count;

        /// <summary>`fencesAt`: every fence saved on the cell.</summary>
        public IReadOnlyList<ModuleFacts> FencesAt(int x, int y, int z) =>
            fences.TryGetValue(Key(x, y, z), out var list) ? list : Array.Empty<ModuleFacts>();

        /// <summary>`gatesAt`: every fare gate saved on the cell.</summary>
        public IReadOnlyList<ModuleFacts> GatesAt(int x, int y, int z) =>
            gates.TryGetValue(Key(x, y, z), out var list) ? list : Array.Empty<ModuleFacts>();

        const double CrossAngleMinDist = 0.40;
        const double CrossAngleMaxDist = 1.35;

        public static void FenceWorldCentre(ModuleFacts m, out double cx, out double cy) {
            cx = m.OriginX + 0.5;
            cy = m.OriginY + 0.5;
            var off = ModulePlacement.AlignWorldOffset(m);
            cx += off.x;
            cy += off.z;
        }

        static string CrossAnglePairId(ModuleFacts m) =>
            !string.IsNullOrEmpty(m.Id) ? m.Id : (m.Axis + ":" + m.X + "," + m.Y);

        static readonly int[,] CrossStepDirs = { { 1, 0 }, { -1, 0 }, { 0, 1 }, { 0, -1 } };

        void CollectSameAxisFenceNeighbours(ModuleFacts m, string excludeId, List<ModuleFacts> into) {
            into.Clear();
            int axis = m.Axis;
            string variant = FenceSubVariant(m.Config.Text("variant"));
            for (int s = 0; s < 4; s++) {
                StationBlockAxis.AxisStep(m.X, m.Y, m.Z, axis, CrossStepDirs[s, 0], CrossStepDirs[s, 1], out int nx, out int ny);
                var list = FencesAt(nx, ny, m.Z);
                for (int i = 0; i < list.Count; i++) {
                    var f = list[i];
                    if (f == null || f.Axis != axis || string.Equals(f.Id, m.Id, StringComparison.Ordinal)) continue;
                    if (!Kept(f, excludeId) || IsNoiseBarrierVariant(f.Config.Text("variant"))) continue;
                    if (!string.Equals(FenceSubVariant(f.Config.Text("variant")), variant, StringComparison.Ordinal)) continue;
                    into.Add(f);
                }
            }
        }

        /// <summary>
        /// Port of <c>computeCrossAngleFenceLinks</c> (<c>game/src/sim/fences.ts</c>): resolves symmetric
        /// half-span arms connecting an ordinary fence to nearby fences of the same sub-variant or solid
        /// gate faces on a different construction axis without creating triangles or acute-angle ladder rungs.
        /// </summary>
        public StationAngledFenceLink[] CrossAngleLinks(ModuleFacts mod, string excludeId = null) {
            if (mod == null || !string.Equals(mod.Type, "fence", StringComparison.Ordinal))
                return Array.Empty<StationAngledFenceLink>();
            if (IsNoiseBarrierVariant(mod.Config.Text("variant")))
                return Array.Empty<StationAngledFenceLink>();
            int axisA = mod.Axis;
            string variantA = FenceSubVariant(mod.Config.Text("variant"));
            FenceWorldCentre(mod, out var ax, out var ay);
            double radA = axisA * Math.PI / 180.0;
            double cosA = Math.Cos(radA), sinA = Math.Sin(radA);

            Dictionary<int, List<ModuleFacts>> nearByAxis = null;
            List<ModuleFacts> nearGates = null;
            for (int dx = -2; dx <= 2; dx++) {
                for (int dy = -2; dy <= 2; dy++) {
                    var flist = FencesAt(mod.X + dx, mod.Y + dy, mod.Z);
                    for (int i = 0; i < flist.Count; i++) {
                        var f = flist[i];
                        if (f == null || f.Axis == axisA || string.Equals(f.Id, mod.Id, StringComparison.Ordinal)) continue;
                        if (!Kept(f, excludeId) || IsNoiseBarrierVariant(f.Config.Text("variant"))) continue;
                        if (!string.Equals(FenceSubVariant(f.Config.Text("variant")), variantA, StringComparison.Ordinal)) continue;
                        nearByAxis ??= new Dictionary<int, List<ModuleFacts>>();
                        if (!nearByAxis.TryGetValue(f.Axis, out var bucket)) nearByAxis[f.Axis] = bucket = new List<ModuleFacts>();
                        bucket.Add(f);
                    }
                    var glist = GatesAt(mod.X + dx, mod.Y + dy, mod.Z);
                    for (int i = 0; i < glist.Count; i++) {
                        var g = glist[i];
                        if (g == null || g.Axis == axisA || string.Equals(g.Id, mod.Id, StringComparison.Ordinal)) continue;
                        if (!Kept(g, excludeId)) continue;
                        (nearGates ??= new List<ModuleFacts>()).Add(g);
                    }
                }
            }
            if (nearByAxis == null && nearGates == null) return Array.Empty<StationAngledFenceLink>();

            var aNbs = new List<ModuleFacts>(4);
            CollectSameAxisFenceNeighbours(mod, excludeId, aNbs);
            List<StationAngledFenceLink> links = null;

            if (nearByAxis != null) {
                var aGroup = new List<ModuleFacts>(aNbs.Count + 1) { mod };
                aGroup.AddRange(aNbs);
                var bNbs = new List<ModuleFacts>(4);
                var bGroup = new List<ModuleFacts>(5);
                foreach (var pair in nearByAxis) {
                    var candidates = pair.Value;
                    for (int ci = 0; ci < candidates.Count; ci++) {
                        var b = candidates[ci];
                        FenceWorldCentre(b, out var bx, out var by);
                        double wx = bx - ax, wy = by - ay;
                        double dAB = Math.Sqrt(wx * wx + wy * wy);
                        if (dAB < CrossAngleMinDist || dAB > CrossAngleMaxDist) continue;
                        CollectSameAxisFenceNeighbours(b, excludeId, bNbs);
                        bGroup.Clear();
                        bGroup.Add(b);
                        bGroup.AddRange(bNbs);

                        bool isLocalMin = true;
                        string idA = CrossAnglePairId(mod), idB = CrossAnglePairId(b);
                        string pairKey = string.CompareOrdinal(idA, idB) <= 0 ? (idA + "|" + idB) : (idB + "|" + idA);
                        for (int ai = 0; ai < aGroup.Count && isLocalMin; ai++) {
                            var a2 = aGroup[ai];
                            FenceWorldCentre(a2, out var a2x, out var a2y);
                            for (int bi = 0; bi < bGroup.Count; bi++) {
                                var b2 = bGroup[bi];
                                if (ReferenceEquals(a2, mod) && ReferenceEquals(b2, b)) continue;
                                FenceWorldCentre(b2, out var b2x, out var b2y);
                                double dx2 = b2x - a2x, dy2 = b2y - a2y;
                                double d2 = Math.Sqrt(dx2 * dx2 + dy2 * dy2);
                                if (d2 < dAB - 1e-4) { isLocalMin = false; break; }
                                if (Math.Abs(d2 - dAB) <= 1e-4) {
                                    string kA = CrossAnglePairId(a2), kB = CrossAnglePairId(b2);
                                    string otherKey = string.CompareOrdinal(kA, kB) <= 0 ? (kA + "|" + kB) : (kB + "|" + kA);
                                    if (string.CompareOrdinal(otherKey, pairKey) < 0) { isLocalMin = false; break; }
                                }
                            }
                        }
                        if (!isLocalMin) continue;
                        double lx = wx * cosA + wy * sinA;
                        double ly = -wx * sinA + wy * cosA;
                        (links ??= new List<StationAngledFenceLink>(2)).Add(
                            new StationAngledFenceLink((float)Math.Atan2(ly, lx), (float)(dAB * 0.5), b.Id));
                    }
                }
            }

            if (nearGates != null) {
                for (int gi = 0; gi < nearGates.Count; gi++) {
                    var g = nearGates[gi];
                    FenceWorldCentre(g, out var gx, out var gy);
                    double wx = gx - ax, wy = gy - ay;
                    double d = Math.Sqrt(wx * wx + wy * wy);
                    if (d < 0.50 || d > CrossAngleMaxDist) continue;
                    bool closerNb = false;
                    for (int ni = 0; ni < aNbs.Count; ni++) {
                        FenceWorldCentre(aNbs[ni], out var nx, out var ny);
                        double ndx = gx - nx, ndy = gy - ny;
                        if (Math.Sqrt(ndx * ndx + ndy * ndy) < d - 1e-4) { closerNb = true; break; }
                    }
                    if (closerNb) continue;
                    double gRad = (StationRunGeometry.NormRot(g.Rotation) * 90 + g.Axis) * Math.PI / 180.0;
                    double gc = Math.Cos(gRad), gs = Math.Sin(gRad);
                    double vx = ax - gx, vy = ay - gy;
                    double glx = vx * gc + vy * gs;
                    double gly = -vx * gs + vy * gc;
                    bool doorless = !GateHasLane(g);
                    if (!doorless && !(glx < -0.25 && Math.Abs(gly) <= 0.65)) continue;
                    double lx = wx * cosA + wy * sinA;
                    double ly = -wx * sinA + wy * cosA;
                    float reach = doorless ? (float)d : (float)Math.Max(0.25, d - 0.488);
                    (links ??= new List<StationAngledFenceLink>(2)).Add(
                        new StationAngledFenceLink((float)Math.Atan2(ly, lx), reach, g.Id));
                }
            }

            return links != null && links.Count > 0 ? links.ToArray() : Array.Empty<StationAngledFenceLink>();
        }

        /// <summary>`railLandingAt`: a stair/escalator/walkway landing stands on the cell.</summary>
        public bool HasRailLanding(int x, int y, int z) => landings.Contains(Key(x, y, z));

        /// <summary>Balustrades on the edges of this landing cell itself.</summary>
        public RailSides StairRailsAt(int x, int y, int z) =>
            stairRails.TryGetValue(Key(x, y, z), out var sides) ? sides : 0;

        /// <summary>Canonical sub-variant key for an ordinary (non-noise-barrier) fence; legacy unset/`glass` normalizes to `"glass"`.</summary>
        public static string FenceSubVariant(string variant) {
            switch (variant ?? "") {
                case "gate":
                case "iron":
                case "steel-blue":
                case "road-hoop":
                case "street-picket":
                    return variant;
                default:
                    return "glass";
            }
        }

        /// <summary>True for the three ground sound-barrier variants that stand on a block edge (`±0.34 m`).</summary>
        public static bool IsNoiseBarrierVariant(string variant) {
            switch (variant ?? "") {
                case "bridge-railing":
                case "sound-barrier":
                case "sound-barrier-half":
                case "noise-barrier":
                case "noise-barrier-half":
                case "noise-barrier-railing":
                    return true;
                default:
                    return false;
            }
        }

        /// <summary>Port of `noiseBarrierHeight` (`sim/noiseBarriers.ts`).</summary>
        public static double NoiseBarrierHeight(string variant) {
            switch (variant ?? "") {
                case "bridge-railing":
                case "noise-barrier-railing":
                    return 0.74;
                case "sound-barrier-half":
                case "noise-barrier-half":
                    return 1.5;
                case "sound-barrier":
                case "noise-barrier":
                    return 3.0;
                default:
                    return 0.0;
            }
        }

        /// <summary>
        /// Port of `noiseBarrierAligned`: true when two fence records are both ground sound barriers on
        /// the same elevation and the exact same edge location in their blocks (`NormRot` equal).
        /// </summary>
        public static bool IsNoiseBarrierAligned(ModuleFacts a, ModuleFacts b) {
            if (a == null || b == null || a.Z != b.Z) return false;
            if (a.Axis != b.Axis) return false;
            if (!string.Equals(a.Type, "fence", StringComparison.Ordinal) ||
                !string.Equals(b.Type, "fence", StringComparison.Ordinal)) return false;
            if (!IsNoiseBarrierVariant(a.Config.Text("variant")) ||
                !IsNoiseBarrierVariant(b.Config.Text("variant"))) return false;
            return StationFootprints.NormRot(a.Rotation) == StationFootprints.NormRot(b.Rotation);
        }

        /// <summary>
        /// Port of `noiseBarrierCaps` (`sim/noiseBarriers.ts`): resolves whether the local `-x` (start)
        /// and `+x` (end) edges of a ground sound barrier need vertical capping beams.
        /// </summary>
        public void NoiseBarrierCaps(ModuleFacts barrier, out bool capStart, out bool capEnd) {
            capStart = false;
            capEnd = false;
            if (barrier == null || !string.Equals(barrier.Type, "fence", StringComparison.Ordinal)) return;
            var variant = barrier.Config.Text("variant");
            if (!IsNoiseBarrierVariant(variant)) return;
            int rot = StationFootprints.NormRot(barrier.Rotation);
            StationFootprints.RotateLocal(rot, 1, 0, out var axd, out var ayd);
            int ax = (int)Math.Round(axd), ay = (int)Math.Round(ayd);
            double ownHeight = NoiseBarrierHeight(variant);
            int axis = barrier.Axis;

            bool ContinuesAt(int du, int dv) {
                StationBlockAxis.AxisStep(barrier.X, barrier.Y, barrier.Z, axis, du, dv, out int x, out int y);
                var list = FencesAt(x, y, barrier.Z);
                for (int i = 0; i < list.Count; i++) {
                    var other = list[i];
                    if (other == null || other.Axis != axis) continue;
                    var otherVariant = other.Config.Text("variant");
                    if (!IsNoiseBarrierVariant(otherVariant)) continue;
                    if (StationFootprints.NormRot(other.Rotation) != rot) continue;
                    if (NoiseBarrierHeight(otherVariant) >= ownHeight - 1e-6) return true;
                }
                return false;
            }

            capStart = !ContinuesAt(-ax, -ay);
            capEnd = !ContinuesAt(ax, ay);
        }

        /// <summary>
        /// `connects`: whether the neighbour cell `(x,y,z)` holds something a panel may meet, read
        /// from the **fence's** side. `dx, dy` is the direction from the neighbour back to the fence
        /// being drawn, which is the step `gateSolidFaces` reads.
        /// </summary>
        public bool Connects(int x, int y, int z, int dx, int dy, string excludeId = null, int axis = 0, string variant = null) {
            long k = Key(x, y, z);
            string targetVariant = variant != null ? FenceSubVariant(variant) : null;
            if (fences.TryGetValue(k, out var at)) {
                for (int i = 0; i < at.Count; i++) {
                    if (at[i].Axis == axis && Kept(at[i], excludeId) && !IsNoiseBarrierVariant(at[i].Config.Text("variant")) &&
                        (targetVariant == null || string.Equals(FenceSubVariant(at[i].Config.Text("variant")), targetVariant, StringComparison.Ordinal))) return true;
                }
            }
            if (axis == 0 && landings.Contains(k)) return true;
            if (gates.TryGetValue(k, out var gateList)) {
                for (int i = 0; i < gateList.Count; i++) {
                    var gate = gateList[i];
                    if (gate.Axis == axis && Kept(gate, excludeId) && GateSolidFaces(gate, dx, dy)) return true;
                }
            }
            return false;
        }

        /// <summary>The four same-level sides of a fence cell, exactly the `FenceNeighbours` the
        /// source's `FenceModel.build` passes to `fenceArms`.</summary>
        public void Sides(ModuleFacts fence, out bool east, out bool west, out bool north, out bool south) {
            east = west = north = south = false;
            if (fence == null) return;
            int axis = fence.Axis;
            string variant = FenceSubVariant(fence.Config.Text("variant"));
            bool Joined(int du, int dv) {
                StationBlockAxis.AxisStep(fence.X, fence.Y, fence.Z, axis, du, dv, out int nx, out int ny);
                return Connects(nx, ny, fence.Z, -du, -dv, fence.Id, axis, variant);
            }
            east = Joined(1, 0);
            west = Joined(-1, 0);
            north = Joined(0, 1);
            south = Joined(0, -1);
        }

        /// <summary>
        /// Extra arm reach past the cell edge (±0.5 m) needed to physically seal a fence against an
        /// inset neighbour at `(x, y, z)` approached from `(dx, dy)` (the vector from neighbour to
        /// fence):
        /// * Fare gate machine `-x` face is flush at −0.50 m (0.012 m seals glass trim); a doorless
        ///   gate's front/back (`±y`) barrier sits along `y = 0` (0.50 m inward from the cell edge).
        /// * Escalator, walkway, and stair landings provide an integral vertical steel pillar flush
        ///   at the cell boundary (±0.50 m), so fences stop at ±0.50 m (0 m extension) and bolt
        ///   flush against the pillar instead of extending past the cell edge.
        /// * Another fence meets flush at the shared cell edge (0 m).
        /// </summary>
        public float SealExtension(int x, int y, int z, int dx, int dy, string excludeId = null, int axis = 0, string variant = null) {
            long k = Key(x, y, z);
            string targetVariant = variant != null ? FenceSubVariant(variant) : null;
            if (fences.TryGetValue(k, out var at)) {
                for (int i = 0; i < at.Count; i++) {
                    if (at[i].Axis == axis && Kept(at[i], excludeId) && !IsNoiseBarrierVariant(at[i].Config.Text("variant")) &&
                        (targetVariant == null || string.Equals(FenceSubVariant(at[i].Config.Text("variant")), targetVariant, StringComparison.Ordinal))) return 0f;
                }
            }
            float best = 0f;
            if (gates.TryGetValue(k, out var gateList)) {
                for (int i = 0; i < gateList.Count; i++) {
                    var gate = gateList[i];
                    if (gate.Axis != axis || !Kept(gate, excludeId) || !GateSolidFaces(gate, dx, dy)) continue;
                    StationFootprints.RotateLocal(-gate.Rotation, dx, dy, out var lx, out var ly);
                    float reach = 0f;
                    if (Math.Abs(lx + 1) < 0.5) reach = 0.012f;
                    else if (Math.Abs(ly) > 0.5 && !GateHasLane(gate)) reach = 0.50f;
                    if (reach > best) best = reach;
                }
            }
            return best;
        }

        /// <summary>Per-side sealing reach past ±0.5 m for one fence cell.</summary>
        public void SealExtensions(ModuleFacts fence, out float east, out float west, out float north, out float south) {
            east = west = north = south = 0f;
            if (fence == null) return;
            int axis = fence.Axis;
            string variant = FenceSubVariant(fence.Config.Text("variant"));
            float Seal(int du, int dv) {
                StationBlockAxis.AxisStep(fence.X, fence.Y, fence.Z, axis, du, dv, out int nx, out int ny);
                return SealExtension(nx, ny, fence.Z, -du, -dv, fence.Id, axis, variant);
            }
            east = Seal(1, 0);
            west = Seal(-1, 0);
            north = Seal(0, 1);
            south = Seal(0, -1);
        }

        /// <summary>
        /// True when `(x, y, z)` is an escalator, walkway, or stair landing whose outer lateral
        /// edge faces `(dx, dy)` (toward the adjacent fence), so that landing draws a vertical steel
        /// pillar flush at the cell edge and the fence should seat its glass and clamps flush against it.
        /// </summary>
        public bool HasPillarSeam(int x, int y, int z, int dx, int dy) {
            if (!pillarSides.TryGetValue(Key(x, y, z), out var mask) || mask == 0) return false;
            if (dx > 0) return (mask & PillarPosX) != 0;
            if (dx < 0) return (mask & PillarNegX) != 0;
            if (dy > 0) return (mask & PillarPosY) != 0;
            if (dy < 0) return (mask & PillarNegY) != 0;
            return false;
        }

        /// <summary>Per-side flags indicating which sides of a fence abut an escalator/walkway/stair pillar.</summary>
        public void PillarSides(ModuleFacts fence, out bool east, out bool west, out bool north, out bool south) {
            east = west = north = south = false;
            if (fence == null || fence.Axis != 0) return;
            east = HasPillarSeam(fence.X + 1, fence.Y, fence.Z, -1, 0);
            west = HasPillarSeam(fence.X - 1, fence.Y, fence.Z, 1, 0);
            north = HasPillarSeam(fence.X, fence.Y + 1, fence.Z, 0, -1);
            south = HasPillarSeam(fence.X, fence.Y - 1, fence.Z, 0, 1);
        }

        /// <summary>
        /// Build a lightweight connection index layered with transient preview fences (for hover
        /// and drag previews without copying or mutating the committed document).
        /// </summary>
        public StationFenceConnections WithPreviewFences(IReadOnlyList<ModuleFacts> extraFences) {
            if (extraFences == null || extraFences.Count == 0) return this;
            var merged = new StationFenceConnections(this, extraFences);
            return merged;
        }

        StationFenceConnections(StationFenceConnections baseIndex, IReadOnlyList<ModuleFacts> extraFences) {
            fences = new Dictionary<long, List<ModuleFacts>>(baseIndex.fences.Count + extraFences.Count);
            foreach (var pair in baseIndex.fences) fences[pair.Key] = new List<ModuleFacts>(pair.Value);
            gates = baseIndex.gates;
            landings = baseIndex.landings;
            pillarSides = baseIndex.pillarSides;
            stairRails = baseIndex.stairRails;
            for (int i = 0; i < extraFences.Count; i++) {
                var m = extraFences[i];
                if (m != null && string.Equals(m.Type, "fence", StringComparison.Ordinal)) Add(fences, m);
            }
        }

        /// <summary>Port of `gateHasLane` / `gateDoorOf`: only a working lane gate is open on one
        /// side; a fence (`fence`, or the old `none`) machine is solid all round.</summary>
        public static bool GateHasLane(ModuleFacts gate) {
            var door = gate.Config.Text("door");
            return !(string.Equals(door, "fence", StringComparison.Ordinal) || string.Equals(door, "none", StringComparison.Ordinal));
        }

        /// <summary>
        /// Port of `gateSolidFaces`: may a run butt into the gate's machine at the step
        /// `(dx, dy)`? The machine body stands on the gate's local −x half, so exactly one side is
        /// solid; a doorless gate presents a solid face on every side.
        /// </summary>
        public static bool GateSolidFaces(ModuleFacts gate, int dx, int dy) {
            if (!GateHasLane(gate)) return true;
            StationFootprints.RotateLocal(gate.Rotation, -1, 0, out var sx, out var sy);
            return (int)Math.Round(sx) == dx && (int)Math.Round(sy) == dy;
        }

        static bool Kept(ModuleFacts module, string excludeId) =>
            string.IsNullOrEmpty(excludeId) || !string.Equals(module.Id, excludeId, StringComparison.Ordinal);

        void Add(Dictionary<long, List<ModuleFacts>> map, ModuleFacts module) {
            long k = Key(module.X, module.Y, module.Z);
            if (!map.TryGetValue(k, out var list)) map[k] = list = new List<ModuleFacts>(1);
            list.Add(module);
        }

        /// <summary>
        /// The stair branch of the index: every cell of the band each flight draws at its **two**
        /// ends (a rail landing is where the balustrade reaches, not a stepped guess to the right of
        /// the run). Read through `stairFlightSlides` so a turning stair's returning leg, slid the
        /// other way, is covered too.
        /// </summary>
        void AddStairLandings(ModuleFacts stair) {
            double width = StationRunGeometry.StairTreadWidth(stair);
            var flights = StationRunGeometry.StairFlights(stair);
            if (flights.Count == 0) return;
            var slides = StationRunGeometry.StairFlightSlides(stair, flights);
            bool IsOuter(StationRunPoint p) =>
                (stair.From.HasValue && p.X == stair.From.X && p.Y == stair.From.Y && p.Z == stair.From.Z) ||
                (stair.To.HasValue && p.X == stair.To.X && p.Y == stair.To.Y && p.Z == stair.To.Z);
            for (int i = 0; i < flights.Count; i++) {
                var flight = flights[i];
                double runDx = flight.To.X - flight.From.X;
                double runDy = flight.To.Y - flight.From.Y;
                if (runDx == 0 && runDy == 0) {
                    AddLanding(flight.From);
                    continue;
                }
                var slide = i < slides.Count ? slides[i] : default;
                bool acrossX = Math.Abs(runDx) < Math.Abs(runDy);
                AddBand(flight.From, slide, acrossX, width, IsOuter(flight.From));
                AddBand(flight.To, slide, acrossX, width, IsOuter(flight.To));
            }
        }

        void AddEscalatorLandings(ModuleFacts ramp) {
            var points = StationRunGeometry.EscalatorLandings(ramp);
            if (points.Count == 0) return;
            StationRunGeometry.EscalatorRun(ramp, out var runFrom, out var runTo);
            double runDx = runTo.X - runFrom.X;
            double runDy = runTo.Y - runFrom.Y;
            bool hasAxis = Math.Abs(runDx) > 1e-6 || Math.Abs(runDy) > 1e-6;
            bool acrossX = Math.Abs(runDx) < Math.Abs(runDy);
            int minCoord = int.MaxValue, maxCoord = int.MinValue;
            if (hasAxis) {
                for (int i = 0; i < points.Count; i++) {
                    var pt = points[i];
                    if (!pt.IsCell) continue;
                    int c = (int)Math.Round(acrossX ? pt.X : pt.Y);
                    if (c < minCoord) minCoord = c;
                    if (c > maxCoord) maxCoord = c;
                }
            }
            for (int i = 0; i < points.Count; i++) {
                var point = points[i];
                if (!point.IsCell) continue;
                int x = (int)Math.Round(point.X), y = (int)Math.Round(point.Y), z = (int)Math.Round(point.Z);
                long k = Key(x, y, z);
                landings.Add(k);
                if (!hasAxis) continue;
                int coord = acrossX ? x : y;
                byte mask = 0;
                if (coord == minCoord) mask |= acrossX ? PillarNegX : PillarNegY;
                if (coord == maxCoord) mask |= acrossX ? PillarPosX : PillarPosY;
                if (mask != 0) {
                    pillarSides.TryGetValue(k, out var existing);
                    pillarSides[k] = (byte)(existing | mask);
                }
            }
        }

        void AddBand(StationRunPoint point, StationRunPoint slide, bool acrossX, double width, bool outer) {
            double centre = (acrossX ? point.X + slide.X : point.Y + slide.Y) + .5;
            int lo = (int)Math.Floor(centre - width / 2 + 1e-9);
            int hi = (int)Math.Ceiling(centre + width / 2 - 1e-9) - 1;
            var negative = acrossX ? RailSides.West : RailSides.South;
            var positive = acrossX ? RailSides.East : RailSides.North;
            for (int across = lo; across <= hi; across++) {
                var cell = acrossX ? new StationRunPoint(across, point.Y, point.Z) : new StationRunPoint(point.X, across, point.Z);
                if (!cell.IsCell) continue;
                long k = Key((int)Math.Round(cell.X), (int)Math.Round(cell.Y), (int)Math.Round(cell.Z));
                landings.Add(k);
                RailSides sides = 0;
                if (across == lo) sides |= negative;
                if (across == hi) sides |= positive;
                if (sides == 0) continue;
                pillarSides.TryGetValue(k, out var existing);
                pillarSides[k] = (byte)(existing | (byte)sides);
                if (outer) {
                    stairRails.TryGetValue(k, out var rails);
                    stairRails[k] = rails | sides;
                }
            }
        }

        void AddLanding(StationRunPoint point) {
            // A band cell is whole by construction; the guard keeps a malformed flight out rather
            // than inventing a fractional key no fence query could ever match.
            if (!point.IsCell) return;
            landings.Add(Key((int)Math.Round(point.X), (int)Math.Round(point.Y), (int)Math.Round(point.Z)));
        }

        static long Key(int x, int y, int z) =>
            ((long)(x & 0x1FFFFF) << 42) | ((long)(y & 0x1FFFFF) << 21) | (long)(z & 0x1FFFFF);
    }

    /// <summary>One arm of a tactile tile, in the tile's own frame (`dx`/`dy` are −1, 0 or 1).</summary>
    public readonly struct StationTactileArm {
        public readonly int DX, DY;
        public readonly float CX, CY, SX, SY;
        public readonly bool IsStandard;

        public StationTactileArm(int dx, int dy) {
            DX = dx;
            DY = dy;
            CX = dx * .3625f;
            CY = dy * .3625f;
            SX = dx != 0 ? .275f : .45f;
            SY = dy != 0 ? .275f : .45f;
            IsStandard = true;
        }

        public StationTactileArm(int dx, int dy, float cx, float cy, float sx, float sy, bool isStandard = false) {
            DX = dx;
            DY = dy;
            CX = cx;
            CY = cy;
            SX = sx;
            SY = sy;
            IsStandard = isStandard;
        }

        public override string ToString() => "(" + DX + "," + DY + ")";
    }

    /// <summary>An angled tactile bridge arm connecting across a construction-axis transition, in the tile's local frame.</summary>
    public readonly struct StationTactileAngledArm {
        /// <summary>Local CCW angle in radians from the tile's local `+x` axis.</summary>
        public readonly float AngleRad;
        /// <summary>Slab length in metres from `(0, 0)` along <see cref="AngleRad"/>.</summary>
        public readonly float Reach;
        /// <summary>Maximum radial distance for warning blister dots along <see cref="AngleRad"/> (`0` for guide strips).</summary>
        public readonly float DotLimit;
        /// <summary>True for warning/warning-strip blister arms; false for guide-to-guide ribbed bridges.</summary>
        public readonly bool Blister;

        public StationTactileAngledArm(float angleRad, float reach, float dotLimit, bool blister) {
            AngleRad = angleRad;
            Reach = reach;
            DotLimit = dotLimit;
            Blister = blister;
        }
    }

    /// <summary>
    /// Document-space port of `tactileArms` (`game/src/sim/floorDecor.ts`, RCA 15 §4).
    ///
    /// A warning square reaches every connected neighbour, so an L, T or cross needs no separate
    /// tile; a warning strip already covers both ends of its own run, so it only grows a crosswise
    /// arm, and only toward a neighbour whose band really crosses the shared edge. The result is in
    /// the tile's **own** frame: the source rotates the world step back by the tile's rotation
    /// (`rotateLocal(-rot, dx, dy)`) before handing the arm to the model.
    ///
    /// Only `warning` and `warning-strip` consume this: `TactileModel.build` never calls it for a
    /// `guide` (its ribs already run the length of the band), so a guide tile must not grow one.
    /// </summary>
    public static class StationTactileArms {
        static readonly int[,] Steps = { { 1, 0 }, { -1, 0 }, { 0, 1 }, { 0, -1 } };

        /// <summary>True for the variants whose geometry the arm rule shapes.</summary>
        public static bool Applies(ModuleFacts tactile) {
            if (tactile == null || !string.Equals(tactile.Type, "tactile", StringComparison.Ordinal)) return false;
            var variant = tactile.Config.Text("variant");
            return string.Equals(variant, "warning", StringComparison.Ordinal) ||
                   string.Equals(variant, "warning-strip", StringComparison.Ordinal);
        }

        const double TactileEdgeOffset = 0.275;

        /// <summary>`tactileArms`: the local one-cell steps this tile grows an arm along.</summary>
        public static List<StationTactileArm> Arms(ModuleFacts tactile, IReadOnlyList<ModuleFacts> station) {
            var arms = new List<StationTactileArm>(4);
            if (!Applies(tactile) || station == null) return arms;
            bool strip = string.Equals(tactile.Config.Text("variant"), "warning-strip", StringComparison.Ordinal);
            var align = ModulePlacement.EffectiveAlign(tactile);
            bool mIsCenter = string.Equals(align, Metro.Sim.StationModuleAlign.Center, StringComparison.Ordinal);
            int mSign = string.Equals(align, Metro.Sim.StationModuleAlign.Front, StringComparison.Ordinal) ? -1 : 1;
            double mOff = mSign * TactileEdgeOffset;
            int mRot = StationRunGeometry.NormRot(tactile.Rotation);
            int axis = tactile.Axis;
            for (int i = 0; i < Steps.GetLength(0); i++) {
                int dx = Steps[i, 0], dy = Steps[i, 1];
                StationBlockAxis.AxisStep(tactile.X, tactile.Y, tactile.Z, axis, dx, dy, out int qx, out int qy);
                var neighbour = TactileAt(station, qx, qy, tactile.Z, axis);
                if (neighbour == null) continue;
                var nAlign = ModulePlacement.EffectiveAlign(neighbour);
                if (string.Equals(nAlign, Metro.Sim.StationModuleAlign.Center, StringComparison.Ordinal) != mIsCenter) continue;
                bool junction = string.Equals(neighbour.Config.Text("variant"), "warning", StringComparison.Ordinal);
                // A band crosses the shared edge only along its own spine; a junction square
                // reaches every edge with its own arm.
                bool continues = StationRunGeometry.NormRot(neighbour.Rotation) % 2 == 0 ? dy == 0 : dx == 0;
                if (strip ? junction || !continues : !junction && !continues) continue;
                StationFootprints.RotateLocal(-mRot, dx, dy, out var lx, out var ly);
                // The strip's own one-metre top already covers the run's shared edges.
                if (strip && Math.Abs(ly) < 1e-9) continue;
                int ilx = (int)Math.Round(lx), ily = (int)Math.Round(ly);
                if (mIsCenter) {
                    arms.Add(new StationTactileArm(ilx, ily));
                    continue;
                }
                double nOff = (string.Equals(nAlign, Metro.Sim.StationModuleAlign.Front, StringComparison.Ordinal) ? -1 : 1) * TactileEdgeOffset;
                int relRot = StationRunGeometry.NormRot(StationRunGeometry.NormRot(neighbour.Rotation) - mRot);
                StationFootprints.RotateLocal(relRot, 0, nOff, out var nx, out var ny);
                if (ily == 0) {
                    if (Math.Abs(ny - mOff) > 1e-4) continue;
                    arms.Add(new StationTactileArm(ilx, 0));
                } else if (ily == mSign) {
                    if (strip || Math.Abs(nx) < 1e-4) continue;
                    int sxSign = nx > 0 ? 1 : -1;
                    arms.Add(new StationTactileArm(sxSign, 0));
                } else {
                    if (strip || Math.Abs(nx) < 1e-4) {
                        arms.Add(new StationTactileArm(0, -mSign, (float)nx, -mSign * .5f, .45f, .55f, false));
                    } else {
                        arms.Add(new StationTactileArm(0, -mSign, (float)nx, -mSign * .275f, .45f, 1f, false));
                    }
                }
            }
            return arms;
        }

        const double TactileCrossMinDist = 0.25;
        const double TactileCrossMaxDist = 1.35;
        const double TactileJunctionMaxDist = 1.75;

        public static void TactileWorldCentre(ModuleFacts m, out double cx, out double cy) {
            cx = m.OriginX + 0.5;
            cy = m.OriginY + 0.5;
            var align = ModulePlacement.EffectiveAlign(m);
            if (string.Equals(align, Metro.Sim.StationModuleAlign.Center, StringComparison.Ordinal)) return;
            double off = (string.Equals(align, Metro.Sim.StationModuleAlign.Front, StringComparison.Ordinal) ? -1.0 : 1.0) * TactileEdgeOffset;
            double headingRad = (StationRunGeometry.NormRot(m.Rotation) * 90 + m.Axis) * Math.PI / 180.0;
            cx -= Math.Sin(headingRad) * off;
            cy += Math.Cos(headingRad) * off;
        }

        static string TactilePairId(ModuleFacts m) =>
            !string.IsNullOrEmpty(m.Id) ? m.Id : (m.Axis + ":" + m.X + "," + m.Y);

        static void CollectSameAxisTactileNeighbours(IReadOnlyList<ModuleFacts> station, ModuleFacts m, List<ModuleFacts> into) {
            into.Clear();
            int axis = m.Axis;
            bool mIsCenter = string.Equals(ModulePlacement.EffectiveAlign(m), Metro.Sim.StationModuleAlign.Center, StringComparison.Ordinal);
            for (int s = 0; s < 4; s++) {
                StationBlockAxis.AxisStep(m.X, m.Y, m.Z, axis, Steps[s, 0], Steps[s, 1], out int nx, out int ny);
                for (int i = 0; i < station.Count; i++) {
                    var nb = station[i];
                    if (nb == null || !string.Equals(nb.Type, "tactile", StringComparison.Ordinal)) continue;
                    if (nb.X != nx || nb.Y != ny || nb.Z != m.Z || nb.Axis != axis) continue;
                    if (string.Equals(nb.Id, m.Id, StringComparison.Ordinal)) continue;
                    bool nbIsCenter = string.Equals(ModulePlacement.EffectiveAlign(nb), Metro.Sim.StationModuleAlign.Center, StringComparison.Ordinal);
                    if (nbIsCenter == mIsCenter) into.Add(nb);
                }
            }
        }

        struct CrossTactileMatch {
            public ModuleFacts Nb;
            public double Wx, Wy, Dist, DotB;
        }

        static List<CrossTactileMatch> CrossAngleNeighbours(ModuleFacts m, IReadOnlyList<ModuleFacts> station) {
            var matches = new List<CrossTactileMatch>();
            if (m == null || station == null || !string.Equals(m.Type, "tactile", StringComparison.Ordinal)) return matches;
            int axisA = m.Axis;
            bool mIsCenter = string.Equals(ModulePlacement.EffectiveAlign(m), Metro.Sim.StationModuleAlign.Center, StringComparison.Ordinal);
            string variantA = m.Config.Text("variant") ?? "";
            bool mIsWarning = string.Equals(variantA, "warning", StringComparison.Ordinal);
            bool mIsStrip = string.Equals(variantA, "warning-strip", StringComparison.Ordinal);
            bool mIsGuide = !mIsWarning && !mIsStrip;
            double headingA = (StationRunGeometry.NormRot(m.Rotation) * 90 + axisA) * Math.PI / 180.0;
            double cosA = Math.Cos(headingA), sinA = Math.Sin(headingA);
            TactileWorldCentre(m, out var ax, out var ay);

            Dictionary<int, List<ModuleFacts>> nearByAxis = null;
            for (int i = 0; i < station.Count; i++) {
                var nb = station[i];
                if (nb == null || !string.Equals(nb.Type, "tactile", StringComparison.Ordinal)) continue;
                if (nb.Z != m.Z || nb.Axis == axisA || string.Equals(nb.Id, m.Id, StringComparison.Ordinal)) continue;
                if (Math.Abs(nb.X - m.X) > 2 || Math.Abs(nb.Y - m.Y) > 2) continue;
                bool nbIsCenter = string.Equals(ModulePlacement.EffectiveAlign(nb), Metro.Sim.StationModuleAlign.Center, StringComparison.Ordinal);
                if (nbIsCenter != mIsCenter) continue;
                nearByAxis ??= new Dictionary<int, List<ModuleFacts>>();
                if (!nearByAxis.TryGetValue(nb.Axis, out var bucket)) nearByAxis[nb.Axis] = bucket = new List<ModuleFacts>();
                bucket.Add(nb);
            }
            if (nearByAxis == null) return matches;

            double maxDist = mIsGuide ? TactileCrossMaxDist : TactileJunctionMaxDist;
            var aNbs = new List<ModuleFacts>(4);
            CollectSameAxisTactileNeighbours(station, m, aNbs);
            var aGroup = new List<ModuleFacts>(aNbs.Count + 1) { m };
            aGroup.AddRange(aNbs);
            var bNbs = new List<ModuleFacts>(4);
            var bGroup = new List<ModuleFacts>(5);

            foreach (var pair in nearByAxis) {
                var candidates = pair.Value;
                for (int ci = 0; ci < candidates.Count; ci++) {
                    var b = candidates[ci];
                    TactileWorldCentre(b, out var bx, out var by);
                    double wx = bx - ax, wy = by - ay;
                    double d = Math.Sqrt(wx * wx + wy * wy);
                    if (d < TactileCrossMinDist || d > maxDist) continue;
                    string variantB = b.Config.Text("variant") ?? "";
                    bool bIsWarning = string.Equals(variantB, "warning", StringComparison.Ordinal);
                    bool bIsStrip = string.Equals(variantB, "warning-strip", StringComparison.Ordinal);
                    bool bIsGuide = !bIsWarning && !bIsStrip;

                    double ux = wx / d, uy = wy / d;
                    if (mIsGuide) {
                        if (!bIsGuide) continue;
                        if (Math.Abs(ux * cosA + uy * sinA) < 0.65) continue;
                    }
                    double dotB = 1.0;
                    if (bIsGuide || bIsStrip) {
                        double headingB = (StationRunGeometry.NormRot(b.Rotation) * 90 + b.Axis) * Math.PI / 180.0;
                        dotB = Math.Abs(ux * Math.Cos(headingB) + uy * Math.Sin(headingB));
                        if (bIsGuide && dotB < 0.65) continue;
                        if (mIsStrip && bIsStrip && dotB < 0.65 && Math.Abs(ux * cosA + uy * sinA) < 0.65) continue;
                    }

                    CollectSameAxisTactileNeighbours(station, b, bNbs);
                    bGroup.Clear();
                    bGroup.Add(b);
                    bGroup.AddRange(bNbs);
                    bool isLocalMin = true;
                    string idA = TactilePairId(m), idB = TactilePairId(b);
                    string pairKey = string.CompareOrdinal(idA, idB) <= 0 ? (idA + "|" + idB) : (idB + "|" + idA);
                    for (int ai = 0; ai < aGroup.Count && isLocalMin; ai++) {
                        var a2 = aGroup[ai];
                        string a2v = a2.Config.Text("variant") ?? "";
                        bool a2IsWarning = string.Equals(a2v, "warning", StringComparison.Ordinal) ||
                                           string.Equals(a2v, "warning-strip", StringComparison.Ordinal);
                        if (!mIsGuide && !a2IsWarning) continue;
                        TactileWorldCentre(a2, out var a2x, out var a2y);
                        for (int bi = 0; bi < bGroup.Count; bi++) {
                            var b2 = bGroup[bi];
                            if (ReferenceEquals(a2, m) && ReferenceEquals(b2, b)) continue;
                            string b2v = b2.Config.Text("variant") ?? "";
                            bool b2IsWarning = string.Equals(b2v, "warning", StringComparison.Ordinal) ||
                                               string.Equals(b2v, "warning-strip", StringComparison.Ordinal);
                            if (bIsWarning && !b2IsWarning) continue;
                            TactileWorldCentre(b2, out var b2x, out var b2y);
                            double dx2 = b2x - a2x, dy2 = b2y - a2y;
                            double d2 = Math.Sqrt(dx2 * dx2 + dy2 * dy2);
                            if (d2 < d - 1e-4) { isLocalMin = false; break; }
                            if (Math.Abs(d2 - d) <= 1e-4) {
                                string kA = TactilePairId(a2), kB = TactilePairId(b2);
                                string otherKey = string.CompareOrdinal(kA, kB) <= 0 ? (kA + "|" + kB) : (kB + "|" + kA);
                                if (string.CompareOrdinal(otherKey, pairKey) < 0) { isLocalMin = false; break; }
                            }
                        }
                    }
                    if (!isLocalMin) continue;
                    matches.Add(new CrossTactileMatch { Nb = b, Wx = wx, Wy = wy, Dist = d, DotB = dotB });
                }
            }
            return matches;
        }

        /// <summary>
        /// Port of <c>tactileAngledArms</c> (<c>game/src/sim/floorDecor.ts</c>): resolves angled
        /// bridge slabs connecting a tactile tile (guide, warning, or warning-strip) across a
        /// construction-axis transition.
        /// </summary>
        public static List<StationTactileAngledArm> AngledArms(ModuleFacts m, IReadOnlyList<ModuleFacts> station) {
            var arms = new List<StationTactileAngledArm>();
            var matches = CrossAngleNeighbours(m, station);
            if (matches.Count == 0) return arms;
            string variantA = m.Config.Text("variant") ?? "";
            bool mIsGuide = !string.Equals(variantA, "warning", StringComparison.Ordinal) &&
                            !string.Equals(variantA, "warning-strip", StringComparison.Ordinal);
            double headingA = (StationRunGeometry.NormRot(m.Rotation) * 90 + m.Axis) * Math.PI / 180.0;
            double cosA = Math.Cos(headingA), sinA = Math.Sin(headingA);

            for (int i = 0; i < matches.Count; i++) {
                var hit = matches[i];
                double lx = hit.Wx * cosA + hit.Wy * sinA;
                double ly = -hit.Wx * sinA + hit.Wy * cosA;
                float angle = (float)Math.Atan2(ly, lx);
                bool bIsWarning = string.Equals(hit.Nb.Config.Text("variant"), "warning", StringComparison.Ordinal);
                if (mIsGuide) {
                    arms.Add(new StationTactileAngledArm(angle, (float)(hit.Dist * 0.5 + 0.08), 0f, false));
                } else if (bIsWarning) {
                    arms.Add(new StationTactileAngledArm(angle, (float)(hit.Dist * 0.5 + 0.04), (float)(hit.Dist * 0.5), true));
                } else {
                    double reach = Math.Min(hit.Dist - 0.46, hit.Dist - 0.465 / Math.Max(0.65, hit.DotB));
                    if (reach <= 0.12) continue;
                    arms.Add(new StationTactileAngledArm(
                        angle,
                        (float)reach,
                        (float)Math.Max(0.0, reach - 0.045),
                        true));
                }
            }
            return arms;
        }

        struct JunctionPort {
            public double Cx, Cy, Ox, Oy;
        }

        /// <summary>
        /// Port of <c>tactileAngledJunctionPolygon</c> (<c>game/src/sim/floorDecor.ts</c>): builds a
        /// unified custom-shaped CCW polygon (in <paramref name="m"/>'s local 2D frame) for a dotted
        /// tactile tile (`warning` / `warning-strip`) connecting 2, 3, 4+ segments across an axis
        /// transition. Returns null when <paramref name="m"/> has no cross-angle neighbours.
        /// </summary>
        public static List<Vector2> AngledJunctionPolygon(ModuleFacts m, IReadOnlyList<ModuleFacts> station) {
            if (!Applies(m) || station == null) return null;
            var cross = CrossAngleNeighbours(m, station);
            if (cross.Count == 0) return null;

            int axisA = m.Axis;
            bool mIsCenter = string.Equals(ModulePlacement.EffectiveAlign(m), Metro.Sim.StationModuleAlign.Center, StringComparison.Ordinal);
            int mRot = StationRunGeometry.NormRot(m.Rotation);
            double headingA = (mRot * 90 + axisA) * Math.PI / 180.0;
            double cosA = Math.Cos(headingA), sinA = Math.Sin(headingA);
            TactileWorldCentre(m, out var ax, out var ay);

            var ports = new List<JunctionPort>(6);
            void AddPort(ModuleFacts nb) {
                TactileWorldCentre(nb, out var bx, out var by);
                double wx = bx - ax, wy = by - ay;
                double px = wx * cosA + wy * sinA;
                double py = -wx * sinA + wy * cosA;
                double dist = Math.Sqrt(px * px + py * py);
                if (dist < 1e-4) return;
                if (string.Equals(nb.Config.Text("variant"), "warning", StringComparison.Ordinal)) {
                    ports.Add(new JunctionPort { Cx = px * 0.5, Cy = py * 0.5, Ox = px / dist, Oy = py / dist });
                    return;
                }
                double headingB = (StationRunGeometry.NormRot(nb.Rotation) * 90 + nb.Axis) * Math.PI / 180.0;
                double rel = headingB - headingA;
                double ox = Math.Cos(rel), oy = Math.Sin(rel);
                if (ox * px + oy * py < 0.0) { ox = -ox; oy = -oy; }
                double along = px * ox + py * oy;
                double shift = Math.Min(0.5, Math.Max(0.0, along - 0.225));
                ports.Add(new JunctionPort { Cx = px - shift * ox, Cy = py - shift * oy, Ox = ox, Oy = oy });
            }

            // Same-axis connected neighbours.
            for (int i = 0; i < Steps.GetLength(0); i++) {
                int dx = Steps[i, 0], dy = Steps[i, 1];
                StationBlockAxis.AxisStep(m.X, m.Y, m.Z, axisA, dx, dy, out int qx, out int qy);
                var nb = TactileAt(station, qx, qy, m.Z, axisA);
                if (nb == null || string.Equals(nb.Id, m.Id, StringComparison.Ordinal)) continue;
                bool nbIsCenter = string.Equals(ModulePlacement.EffectiveAlign(nb), Metro.Sim.StationModuleAlign.Center, StringComparison.Ordinal);
                if (nbIsCenter != mIsCenter) continue;
                bool junction = string.Equals(nb.Config.Text("variant"), "warning", StringComparison.Ordinal);
                bool continues = StationRunGeometry.NormRot(nb.Rotation) % 2 == 0 ? dy == 0 : dx == 0;
                if (!junction && !continues) continue;
                AddPort(nb);
            }

            // Cross-angle connected neighbours.
            for (int i = 0; i < cross.Count; i++) AddPort(cross[i].Nb);
            if (ports.Count == 0) return null;

            if (ports.Count == 1) {
                var p = ports[0];
                ports.Add(new JunctionPort { Cx = -0.225 * p.Ox, Cy = -0.225 * p.Oy, Ox = -p.Ox, Oy = -p.Oy });
            }

            ports.Sort((a, b) => Math.Atan2(a.Oy, a.Ox).CompareTo(Math.Atan2(b.Oy, b.Ox)));

            const double hw = 0.225;
            var raw = new List<Vector2>(ports.Count * 3);
            int n = ports.Count;
            for (int i = 0; i < n; i++) {
                var p = ports[i];
                var q = ports[(i + 1) % n];
                double rx = p.Cx + hw * p.Oy, ry = p.Cy - hw * p.Ox;
                double lx = p.Cx - hw * p.Oy, ly = p.Cy + hw * p.Ox;
                double qrx = q.Cx + hw * q.Oy, qry = q.Cy - hw * q.Ox;
                raw.Add(new Vector2((float)rx, (float)ry));
                raw.Add(new Vector2((float)lx, (float)ly));
                double dix = -p.Ox, diy = -p.Oy;
                double djx = -q.Ox, djy = -q.Oy;
                double det = dix * djy - diy * djx;
                if (Math.Abs(det) > 0.08) {
                    double dx = qrx - lx, dy = qry - ly;
                    double t1 = (dx * djy - dy * djx) / det;
                    double t2 = (dx * diy - dy * dix) / det;
                    if (t1 > 0.005 && t2 > 0.005) {
                        if (t1 <= 1.65 && t2 <= 1.65) {
                            raw.Add(new Vector2((float)(lx + t1 * dix), (float)(ly + t1 * diy)));
                        } else {
                            double b1 = Math.Min(t1, 1.15), b2 = Math.Min(t2, 1.15);
                            raw.Add(new Vector2((float)(lx + b1 * dix), (float)(ly + b1 * diy)));
                            raw.Add(new Vector2((float)(qrx + b2 * djx), (float)(qry + b2 * djy)));
                        }
                    }
                }
            }

            var poly = new List<Vector2>(raw.Count);
            for (int i = 0; i < raw.Count; i++) {
                var pt = raw[i];
                if (poly.Count == 0 || (pt - poly[poly.Count - 1]).sqrMagnitude > 1e-8f) poly.Add(pt);
            }
            while (poly.Count > 1 && (poly[0] - poly[poly.Count - 1]).sqrMagnitude <= 1e-8f) {
                poly.RemoveAt(poly.Count - 1);
            }
            return poly.Count >= 3 ? poly : null;
        }

        /// <summary>Ear-clipping triangulation for a simple CCW 2D polygon; returns flat vertex index triples.</summary>
        public static List<int> TriangulateSimplePolygon(IReadOnlyList<Vector2> poly) {
            var tris = new List<int>();
            if (poly == null || poly.Count < 3) return tris;
            var idx = new List<int>(poly.Count);
            for (int i = 0; i < poly.Count; i++) idx.Add(i);
            static float Cross(Vector2 a, Vector2 b, Vector2 c) =>
                (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
            static bool InTri(Vector2 p, Vector2 a, Vector2 b, Vector2 c) =>
                Cross(a, b, p) >= -1e-6f && Cross(b, c, p) >= -1e-6f && Cross(c, a, p) >= -1e-6f;
            int guard = poly.Count * poly.Count + 8;
            while (idx.Count > 3 && guard-- > 0) {
                bool clipped = false;
                for (int i = 0; i < idx.Count; i++) {
                    int ia = idx[(i + idx.Count - 1) % idx.Count];
                    int ib = idx[i];
                    int ic = idx[(i + 1) % idx.Count];
                    var a = poly[ia]; var b = poly[ib]; var c = poly[ic];
                    if (Cross(a, b, c) <= 1e-6f) continue;
                    bool blocked = false;
                    for (int j = 0; j < idx.Count; j++) {
                        int k = idx[j];
                        if (k == ia || k == ib || k == ic) continue;
                        if (InTri(poly[k], a, b, c)) { blocked = true; break; }
                    }
                    if (blocked) continue;
                    tris.Add(ia); tris.Add(ib); tris.Add(ic);
                    idx.RemoveAt(i);
                    clipped = true;
                    break;
                }
                if (!clipped) break;
            }
            if (idx.Count == 3) { tris.Add(idx[0]); tris.Add(idx[1]); tris.Add(idx[2]); }
            return tris;
        }

        /// <summary>Uniform 0.08 m blister dot grid strictly inside a custom tactile junction polygon.</summary>
        public static List<Vector2> JunctionDots(IReadOnlyList<Vector2> poly, float edgeMargin = 0.042f) {
            var dots = new List<Vector2>();
            if (poly == null || poly.Count < 3) return dots;
            float minX = float.PositiveInfinity, maxX = float.NegativeInfinity;
            float minY = float.PositiveInfinity, maxY = float.NegativeInfinity;
            for (int i = 0; i < poly.Count; i++) {
                var p = poly[i];
                if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
                if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
            }
            float marginSq = edgeMargin * edgeMargin;
            bool Inside(float px, float py) {
                bool hit = false;
                for (int i = 0, j = poly.Count - 1; i < poly.Count; j = i++) {
                    float xi = poly[i].x, yi = poly[i].y, xj = poly[j].x, yj = poly[j].y;
                    if (((yi > py) != (yj > py)) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) hit = !hit;
                    float dx = xj - xi, dy = yj - yi;
                    float lenSq = dx * dx + dy * dy;
                    float t = lenSq > 1e-10f ? Mathf.Clamp01(((px - xi) * dx + (py - yi) * dy) / lenSq) : 0f;
                    float sx = xi + t * dx - px, sy = yi + t * dy - py;
                    if (sx * sx + sy * sy < marginSq) return false;
                }
                return hit;
            }
            int ix0 = Mathf.FloorToInt((minX - 0.04f) / 0.08f);
            int ix1 = Mathf.CeilToInt((maxX - 0.04f) / 0.08f);
            int iy0 = Mathf.FloorToInt((minY - 0.04f) / 0.08f);
            int iy1 = Mathf.CeilToInt((maxY - 0.04f) / 0.08f);
            for (int ix = ix0; ix <= ix1; ix++) {
                float x = 0.04f + ix * 0.08f;
                for (int iy = iy0; iy <= iy1; iy++) {
                    float y = 0.04f + iy * 0.08f;
                    if (Inside(x, y)) dots.Add(new Vector2(x, y));
                }
            }
            return dots;
        }

        /// <summary>
        /// Port of <c>tactileGuideTrim</c> (<c>game/src/sim/floorDecor.ts</c>): trims a `guide` tile's
        /// near end flush against a close cross-angle `warning` / `warning-strip` junction (`d < 0.725 m`).
        /// </summary>
        public static bool TryGuideTrim(ModuleFacts m, IReadOnlyList<ModuleFacts> station, out float x0, out float x1) {
            x0 = -0.5f; x1 = 0.5f;
            if (m == null || station == null || !string.Equals(m.Type, "tactile", StringComparison.Ordinal) || Applies(m))
                return false;
            int axisA = m.Axis;
            bool mIsCenter = string.Equals(ModulePlacement.EffectiveAlign(m), Metro.Sim.StationModuleAlign.Center, StringComparison.Ordinal);
            double headingA = (StationRunGeometry.NormRot(m.Rotation) * 90 + axisA) * Math.PI / 180.0;
            double cosA = Math.Cos(headingA), sinA = Math.Sin(headingA);
            TactileWorldCentre(m, out var ax, out var ay);
            for (int i = 0; i < station.Count; i++) {
                var nb = station[i];
                if (nb == null || !Applies(nb)) continue;
                if (nb.Z != m.Z || nb.Axis == axisA || string.Equals(nb.Id, m.Id, StringComparison.Ordinal)) continue;
                if (Math.Abs(nb.X - m.X) > 2 || Math.Abs(nb.Y - m.Y) > 2) continue;
                bool nbIsCenter = string.Equals(ModulePlacement.EffectiveAlign(nb), Metro.Sim.StationModuleAlign.Center, StringComparison.Ordinal);
                if (nbIsCenter != mIsCenter) continue;
                TactileWorldCentre(nb, out var bx, out var by);
                double wx = bx - ax, wy = by - ay;
                if (wx * wx + wy * wy >= 0.725 * 0.725) continue;
                double lx = wx * cosA + wy * sinA;
                double ly = -wx * sinA + wy * cosA;
                if (Math.Abs(ly) > 0.42) continue;
                if (lx > 0.0) x1 = Mathf.Min(x1, Mathf.Max(-0.2f, (float)(lx - 0.225)));
                else if (lx < 0.0) x0 = Mathf.Max(x0, Mathf.Min(0.2f, (float)(lx + 0.225)));
            }
            if (x0 <= -0.5f + 1e-4f && x1 >= 0.5f - 1e-4f) return false;
            return x1 - x0 >= 0.08f;
        }

        /// <summary>
        /// Port of <c>tactileAngledArmExitX</c> (<c>game/src/sim/floorDecor.ts</c>): distance along an
        /// angled arm (rotated by <paramref name="angleRad"/> from local `+x`) at lateral offset
        /// <paramref name="y"/> where the arm exits the base rectangle `[-hx, +hx] × [-hy, +hy]`.
        /// </summary>
        public static float AngledArmExitX(float angleRad, float y, float hx, float hy) {
            float c = (float)Math.Cos(angleRad), s = (float)Math.Sin(angleRad);
            float tx = Math.Abs(c) > 1e-6f ? ((c > 0f ? hx : -hx) + y * s) / c : float.PositiveInfinity;
            float ty = Math.Abs(s) > 1e-6f ? ((s > 0f ? hy : -hy) - y * c) / s : float.PositiveInfinity;
            return Math.Max(0f, Math.Min(tx, ty));
        }

        /// <summary>The first saved tactile on the cell — the source's `find`, in document order.</summary>
        public static ModuleFacts TactileAt(IReadOnlyList<ModuleFacts> station, int x, int y, int z, int axis = 0) {
            if (station == null) return null;
            for (int i = 0; i < station.Count; i++) {
                var m = station[i];
                if (m == null || !string.Equals(m.Type, "tactile", StringComparison.Ordinal)) continue;
                if (m.X == x && m.Y == y && m.Z == z && m.Axis == axis) return m;
            }
            return null;
        }
    }

    /// <summary>One floor strip of an exit head-house, in the exit's own metres: the plan is
    /// `x` across the bays and `y` along the run, with the mouth at −y.</summary>
    public readonly struct StationExitPad {
        public readonly double X, Y, Width, Length, Height;
        public StationExitPad(double x, double y, double width, double length, double height) {
            X = x; Y = y; Width = width; Length = length; Height = height;
        }
        public override string ToString() =>
            "pad(" + X.ToString("0.###", CultureInfo.InvariantCulture) + "," + Y.ToString("0.###", CultureInfo.InvariantCulture) +
            " " + Width.ToString("0.###", CultureInfo.InvariantCulture) + "x" + Length.ToString("0.###", CultureInfo.InvariantCulture) +
            " h" + Height.ToString("0.###", CultureInfo.InvariantCulture) + ")";
    }

    /// <summary>One run's wellway in a head-house floor (`ExitRunOpening` in `sim/exits.ts`).</summary>
    public readonly struct StationExitRunOpening {
        /// <summary>Local x of the wellway: the run column, in exit metres from the anchor cell centre.</summary>
        public readonly double Column;
        /// <summary>Local y of the run's upper landing; usually 0, but a saved exit can be offset.</summary>
        public readonly double Row;
        /// <summary>Half-width the run needs (`exitRunHalf`), its own block or its swept width.</summary>
        public readonly double Half;
        /// <summary>True when the run in this column is an escalator: the source lets it own
        /// its deck, so its column alone is left open at the upper landing row.</summary>
        public readonly bool Escalator;
        public StationExitRunOpening(double column, double row, double half, bool escalator = false) {
            Column = column; Row = row; Half = half; Escalator = escalator;
        }
        public override string ToString() =>
            "run(" + Column.ToString("0.###", CultureInfo.InvariantCulture) + "," + Row.ToString("0.###", CultureInfo.InvariantCulture) +
            " ±" + Half.ToString("0.###", CultureInfo.InvariantCulture) + ")";
    }

    /// <summary>
    /// The shared exit opening description (RCA 15 §6): a document-space port of
    /// `exitRunOpenings` and `exitLandingBack` from `game/src/sim/exits.ts`, plus the floor strips
    /// `buildExit` lays between the runs (`sim/render/models/pieces/ExitModel.ts`).
    ///
    /// One description answers three consumers, so the head-house pad, the virtual ground and the
    /// street pavers cannot disagree: <see cref="Pads"/> is the pad geometry `BuildExit` draws,
    /// <see cref="IsWellwayCell"/> is the opening the cell mesher must leave in the street plane,
    /// and <see cref="CoversCell"/> is the plate the surface renderer's tiles must not be drawn
    /// under (`outdoorSurfaceHidden`). The exit's own level and rotation are honoured, so a turned
    /// two-bay fixture reports the same opening in world cells.
    /// </summary>
    public sealed class StationExitOpenings {
        /// <summary>`EXIT_BASE_HEIGHT` (`sim/exitLanding.ts`): the head-house plinth, metres.</summary>
        public const double BaseHeight = .45;
        /// <summary>`EXIT_BACK` (`sim/exits.ts`): canopy overhang past the street doorway, metres.</summary>
        public const double Back = 2.3;
        /// <summary>`EXIT_BACK_Y`: the back wall, local y (lands on the cell boundary at `y = −5`).</summary>
        public const double BackY = -5.5;
        /// <summary>`EXIT_WELLWAY_EDGE`: concrete rim left beside the shared opening, metres.</summary>
        public const double WellwayEdge = StationFootprints.ExitWellwayEdge;
        /// <summary>`EXIT_WELLWAY_WIDTH`: width of the central opening a wide house keeps, metres.</summary>
        public const double WellwayWidth = StationFootprints.ExitWellwayWidth;

        readonly StationModuleRecord exit;
        readonly List<StationExitRunOpening> runs;
        readonly List<StationExitPad> pads;
        readonly List<StationExitPad> landings;

        StationExitOpenings(StationModuleRecord exitRecord, List<StationExitRunOpening> runOpenings,
            double padLo, double padHi, double width, double yHi, double landingBack, double corridorBackY,
            double upperEdge, double wellwayLo, double wellwayHi, double openingFront,
            List<StationExitPad> strips, List<StationExitPad> runLandings) {
            exit = exitRecord;
            runs = runOpenings;
            pads = strips;
            landings = runLandings;
            OpeningLo = wellwayLo;
            OpeningHi = wellwayHi;
            PadLo = padLo;
            PadHi = padHi;
            Width = width;
            YHi = yHi;
            LandingBack = landingBack;
            CorridorBack = corridorBackY;
            OpeningFront = openingFront;
            UpperEdge = upperEdge;
        }

        public StationModuleRecord Exit => exit;
        public IReadOnlyList<StationExitRunOpening> Runs => runs;
        /// <summary>The floor strips the head-house lays outside the shared opening, in exit-local
        /// metres (`null` for a doorway/virtual exit, which draws no head-house pad).</summary>
        public IReadOnlyList<StationExitPad> Pads => pads;
        /// <summary>
        /// The concrete top landings the source lays over a **non-escalator** run column
        /// (`buildExit`: "Stairs receive a concrete top landing; escalators own their deck").
        /// One 1 m square at the run's own row, so a stair's upper landing is floored while its
        /// descending corridor below stays open. Kept beside <see cref="Pads"/> rather than in it
        /// because these are per-run features of the same plate, and the two lists tile it with
        /// the wellway: base strips + landings + open columns = the whole plan.
        /// </summary>
        public IReadOnlyList<StationExitPad> LandingPads => landings;
        /// <summary>Local x the house is built around (`exitSpan.centre`).</summary>
        public double Centre { get; private set; }
        public double Half { get; private set; }
        public double PadLo { get; }
        public double PadHi { get; }
        public double Width { get; }
        /// <summary>Cell-aligned street edge, local y (`exitLengthMetrics.StreetEdge`, scaled by width).</summary>
        public double YHi { get; }
        /// <summary>`exitLandingBack`: the street side of the wellway, advanced through offset tops.</summary>
        public double LandingBack { get; }
        /// <summary>One metre of plate behind the runs (`exitLengthMetrics.BackY + 1`).</summary>
        public double CorridorBack { get; }
        /// <summary>The street side of the open wellway, one metre short of `YHi`.</summary>
        public double OpeningFront { get; }
        /// <summary>Local x of the open wellway's low edge (the 6 m band, widened for a wider run).</summary>
        public double OpeningLo { get; private set; }
        /// <summary>Local x of the open wellway's high edge.</summary>
        public double OpeningHi { get; private set; }
        /// <summary>The upper floor's street-side edge, two treads short of `YHi`.</summary>
        public double UpperEdge { get; }

        /// <summary>True when the exit is a street head-house (not a 地面 panel, not a 虚拟 pillar).</summary>
        public bool IsHeadHouse =>
            exit != null && exit.Config.Text("style") != "doorway" && exit.Config.Text("style") != "virtual";

        /// <summary>Port of `exitRunOpenings`, over the run families the renderer passes:
        /// `stair`, `escalator` and `walkway`. A lift is deliberately not opened — the source's only
        /// caller (`buildExit`) never passes one.</summary>
        public static StationExitOpenings For(IReadOnlyList<StationModuleRecord> modules, StationModuleRecord exitRecord) {
            if (exitRecord == null) return null;
            var runs = new List<StationExitRunOpening>();
            if (modules != null) {
                var seen = new HashSet<string>(StringComparer.Ordinal);
                for (int i = 0; i < modules.Count; i++) {
                    var run = modules[i];
                    if (run?.Facts == null) continue;
                    var type = run.Facts.Type;
                    if (!string.Equals(type, "stair", StringComparison.Ordinal) &&
                        !string.Equals(type, "escalator", StringComparison.Ordinal) &&
                        !string.Equals(type, "walkway", StringComparison.Ordinal)) continue;
                    var top = StationRunGeometry.RunTop(run.Facts);
                    if (!top.HasValue || Math.Abs(top.Value.Z - exitRecord.Facts.Z) > 1e-9) continue;
                    if (!Covers(exitRecord, top.Value.X, top.Value.Y)) continue;
                    ExitLocal(top.Value.X - exitRecord.Facts.X, top.Value.Y - exitRecord.Facts.Y, exitRecord.Rotation,
                        out var lx, out var ly);
                    var key = lx.ToString("0.###", CultureInfo.InvariantCulture) + "," + ly.ToString("0.###", CultureInfo.InvariantCulture);
                    if (!seen.Add(key)) continue;
                    runs.Add(new StationExitRunOpening(lx, ly, StationRunGeometry.ExitRunHalf(run.Facts),
                        string.Equals(type, "escalator", StringComparison.Ordinal)));
                }
            }
            runs.Sort((a, b) => a.Column != b.Column ? a.Column.CompareTo(b.Column) : a.Row.CompareTo(b.Row));

            bool headHouse = exitRecord.Config.Text("style") != "doorway" && exitRecord.Config.Text("style") != "virtual";
            double spanCentre = StationFootprints.ExitSpan(exitRecord).Centre;
            double spanHalf = StationFootprints.ExitSpan(exitRecord).Half;
            double width = spanHalf * 2;
            // The house stretches with its width, so the street cell edge, the back
            // wall and the mouth block all follow `exitLengthMetrics`.
            var length = StationFootprints.ExitLengthMetrics(exitRecord);
            double yHi = length.StreetEdge;
            double landingBack = LandingBackOf(runs, yHi - .3);
            double corridorBackY = length.BackY + 1; // one metre of plate behind the runs
            double openingFront = yHi - 1;           // one metre of plate at the street
            double mouthEdge = length.MouthEdge;     // the removed street block at the mouth
            double stepDepth = .3;
            double upperEdge = yHi - 2 * stepDepth;

            double wellwayLo = double.PositiveInfinity, wellwayHi = double.NegativeInfinity;
            foreach (var run in runs) {
                wellwayLo = Math.Min(wellwayLo, run.Column - run.Half);
                wellwayHi = Math.Max(wellwayHi, run.Column + run.Half);
            }
            var pads = new List<StationExitPad>();
            var landings = new List<StationExitPad>();
            double openingLo = wellwayLo, openingHi = wellwayHi;
            if (headHouse) {
                double padLo = spanCentre - spanHalf;
                double padHi = spanCentre + spanHalf;
                pads.Add(new StationExitPad(spanCentre, (openingFront + upperEdge) / 2, width, upperEdge - openingFront, BaseHeight));
                for (int i = 0; i < 2; i++)
                    pads.Add(new StationExitPad(spanCentre, yHi - (i + .5) * stepDepth, width, stepDepth, BaseHeight * (i + 1) / 3));
                pads.Add(new StationExitPad(spanCentre, (mouthEdge + corridorBackY) / 2, width, corridorBackY - mouthEdge, BaseHeight));
                double stripLength = openingFront - corridorBackY;
                double stripY = (openingFront + corridorBackY) / 2;
                void Strip(double cx, double stripWidth) {
                    if (stripWidth > .02) pads.Add(new StationExitPad(cx, stripY, stripWidth, stripLength, BaseHeight));
                }
                if (runs.Count == 0) Strip(spanCentre, width);
                else {
                    // Only the span of the runs is open; the rest of the plan is concrete.
                    Strip((padLo + openingLo) / 2, openingLo - padLo);
                    Strip((openingHi + padHi) / 2, padHi - openingHi);
                }
                // `buildExit`: every run that is not an escalator gets a concrete 1 m top
                // landing over its own column; an escalator owns its deck and stays open.
                for (int i = 0; i < runs.Count; i++) {
                    var run = runs[i];
                    if (!run.Escalator)
                        landings.Add(new StationExitPad(run.Column, run.Row, run.Half * 2, 1, BaseHeight));
                    double approachStart = run.Row + .5;
                    if (approachStart < openingFront)
                        landings.Add(new StationExitPad(run.Column, (approachStart + openingFront) / 2,
                            run.Half * 2, openingFront - approachStart, BaseHeight));
                }
            }
            var description = new StationExitOpenings(exitRecord, runs, spanCentre - spanHalf, spanCentre + spanHalf,
                width, yHi, landingBack, corridorBackY, upperEdge, openingLo, openingHi, openingFront, pads, landings) {
                Centre = spanCentre,
                Half = spanHalf,
            };
            return description;
        }

        /// <summary>`exitLandingBack`: the street-side edge of the wellway, never past `upperLimit`
        /// and never nearer the street than half a block.</summary>
        public static double LandingBackOf(IReadOnlyList<StationExitRunOpening> runOpenings, double upperLimit) {
            double back = .5;
            if (runOpenings != null) {
                for (int i = 0; i < runOpenings.Count; i++) back = Math.Max(back, runOpenings[i].Row + .5);
            }
            return Math.Min(upperLimit, back);
        }

        /// <summary>`exitCoversCell`: the cell lies under the head-house's floor plate.</summary>
        public bool CoversCell(int x, int y) => Covers(exit, x, y);

        /// <summary>
        /// True when the cell is under the head-house's open wellway — the part of the plate that is
        /// **open** rather than floored: the six-metre middle band (widened for a wider run) between
        /// the mouth row's inner edge and the street-side landing. This is the cell the street plane
        /// and the pavers must leave open; the concrete fills beside it stay on the pavement, so the
        /// ground under them is not cut away. A centre on the edge stays ground, keeping the block
        /// under the concrete rim.
        /// </summary>
        public bool IsWellwayCell(int x, int y) {
            if (!IsHeadHouse || runs.Count == 0) return false;
            ExitLocal(x - exit.Facts.X, y - exit.Facts.Y, exit.Rotation, out var lx, out var ly);
            if (ly <= CorridorBack + 1e-9 || ly >= OpeningFront - 1e-9) return false;
            return lx > OpeningLo + 1e-9 && lx < OpeningHi - 1e-9;
        }

        /// <summary>Every wellway cell, in document order (`x`, then `y`).</summary>
        public List<StationCellKey> WellwayCells() {
            var cells = new List<StationCellKey>();
            var bounds = StationFootprints.ExitFloorBounds(exit);
            for (int x = (int)Math.Floor(bounds.X0); x < bounds.X1; x++) {
                for (int y = (int)Math.Floor(bounds.Y0); y < bounds.Y1; y++) {
                    if (IsWellwayCell(x, y)) cells.Add(new StationCellKey(x, y, exit.Facts.Z));
                }
            }
            return cells;
        }

        public override string ToString() {
            var text = "exit " + (exit?.Facts?.Id ?? "") + " " + runs.Count + " run(s)";
            for (int i = 0; i < runs.Count; i++) text += " " + runs[i];
            for (int i = 0; i < pads.Count; i++) text += " " + pads[i];
            return text;
        }

        static bool Covers(StationModuleRecord exitRecord, double x, double y) {
            var box = StationFootprints.ExitFloorBounds(exitRecord);
            return x + 1 > box.X0 && x < box.X1 && y + 1 > box.Y0 && y < box.Y1;
        }

        /// <summary>
        /// Port of `exitLocal`: a world plan offset in the exit's own frame. `StationFootprints`
        /// keeps `exitRotate` private, so the inverse is spelled here beside its caller; both match
        /// the source's `group.rotation.z = rot·π/2`.
        /// </summary>
        static void ExitLocal(double wx, double wy, int rot, out double lx, out double ly) {
            switch (StationRunGeometry.NormRot(rot)) {
                case 1: lx = wy; ly = -wx; break;
                case 2: lx = -wx; ly = -wy; break;
                case 3: lx = -wy; ly = wx; break;
                default: lx = wx; ly = wy; break;
            }
        }
    }
}

using System;
using System.Collections.Generic;

namespace Metro.Build {
    /// <summary>
    /// The ramp corridor (plan 27 §5): the port of `sim/openings.ts`'s `rampEnvelope` for the
    /// **straight** runs this port creates — one flight per stair, one escalator/walkway band —
    /// with the body, corridor and lane halves `rampBodyHalf`/`rampCorridorHalf`/`rampLaneHalf`
    /// read. A turning stair's multi-flight envelope (`stairSegments` + `stairFlightSlides`) is
    /// not ported: <see cref="TryEnvelope"/> refuses it with a stable code instead of guessing.
    ///
    /// The envelope is the reservation: `RAMP_FOOT` (0.5 m) below the walking line for the body,
    /// `RAMP_HEADROOM` (1.2 m) above it for the balustrade, and `RAMP_CLEAR` (0.15 m) of padding
    /// on each side. The **carve** (`rampSlopeCuts`/`carveRampOpenings`) is a separate rule: a
    /// run may only be laid where this envelope is already open — see
    /// <see cref="CorridorClear"/> — and a run that would need its blocks cut is refused with
    /// `ramp-carve-required` rather than silently carving the player's work.
    /// </summary>
    public static class StationRampRules {
        /// <summary>How deep a run's body hangs under its walking line (`RAMP_FOOT`).</summary>
        public const double Foot = 0.5;
        /// <summary>How deep a stair's stringers and soffit hang below its trimmed tread line (`STAIR_BODY_DROP`).</summary>
        public const double StairBodyDrop = 0.36;
        /// <summary>Half-width a one-lane run reserves (`RAMP_TILE_HALF`).</summary>
        public const double TileHalf = 0.5;
        /// <summary>Balustrade height above the walking line (`RAMP_HEADROOM`).</summary>
        public const double Headroom = 1.2;
        /// <summary>Vertical padding so a run never reads as touching the storey above/below.</summary>
        public const double Clear = 0.15;
        /// <summary>The clear step band between an escalator's balustrades (`ESCALATOR_BAND`).</summary>
        public const double Band = 0.68;
        /// <summary>The spacing between an escalator's balustrades (`ESCALATOR_BALUSTRADE`).</summary>
        public const double Balustrade = 0.82;
        /// <summary>Skirt inset inside an escalator's balustrade (`ESCALATOR_SKIRT_INSET`).</summary>
        public const double SkirtInset = 0.08;
        /// <summary>Heavy-duty outer shell offsets for 2 m / 3 m escalators (`sim/constants.ts`).</summary>
        public const double WideBodyInset = 0.08;
        public const double WideBandInset = 0.84;
        public const double TripleBandInset = 1.26;
        /// <summary>How far an escalator's casing stands proud of its body (`ESCALATOR_CASING_PROUD`).</summary>
        public const double CasingProud = 0.08;
        /// <summary>A stair handrail's proud run (`STAIR_RAIL_PROUD`).</summary>
        public const double StairRailProud = 0.105;
        /// <summary>The three catalogue stair widths, in metres (`STAIR_WIDTHS`).</summary>
        static readonly double[] StairWidths = { Band, 2 * Band, 3 * Band };

        /// <summary>True for a run piece: a flight, an escalator or a 自动步道 (never a 楼梯块).</summary>
        public static bool IsRun(StationModuleRecord m) =>
            m != null && !(m.Type == "stair" && m.Config.Bool("block")) &&
            (m.Type == "stair" || m.Type == "escalator" || m.Type == "walkway");

        /// <summary>`stairTreadWidth`: a catalogue straight stair fills the blocks it stands in.</summary>
        public static double StairTreadWidth(StationModuleRecord m) {
            double width = m.Config.Number("width", Band);
            int size = Array.FindIndex(StairWidths, w => Math.Abs(width - w) < 1e-6);
            bool single = Flights(m) <= 1;
            return !m.Config.Bool("block") && single && size >= 0 ? size + 1 - 2 * StairRailProud : width;
        }

        /// <summary>The width a stair stores (`cfg.width`), the palette narrow width when none.</summary>
        public static double StairWidth(StationModuleRecord m) {
            double width = m.Config.Number("width", Band);
            return width > 0 ? width : Band;
        }

        /// <summary>How many lanes a stair width fills (`stairRunBlocks`, 1..3).</summary>
        public static int StairRunBlocks(double width) =>
            Math.Max(1, Math.Min(3, (int)Math.Round(width + 2 * StairRailProud)));

        /// <summary>`stairOnBlockGrid`: the width fills whole blocks, so its runs sit on the grid.</summary>
        public static bool StairOnBlockGrid(double width) =>
            Math.Abs(width + 2 * StairRailProud - StairRunBlocks(width)) < 1e-6;

        /// <summary>`rampBodyHalf`: half the drawn body, handrails excluded.</summary>
        public static double BodyHalf(StationModuleRecord m) {
            if (m.Type == "stair") return StairTreadWidth(m) / 2;
            if (m.Type == "escalator" || m.Type == "walkway") return EscalatorBodyWidth(Width(m), m.Type == "escalator") / 2;
            return Band / 2;
        }

        /// <summary>`rampCorridorHalf`: the body plus its handrail/casing proud.</summary>
        public static double CorridorHalf(StationModuleRecord m) {
            if (m.Type == "stair") return StairTreadWidth(m) / 2 + StairRailProud;
            if (m.Type == "escalator" || m.Type == "walkway") {
                int w = Width(m);
                return Math.Min(w * 0.5 - 0.01, EscalatorBodyWidth(w, m.Type == "escalator") / 2 + CasingProud);
            }
            return Band / 2 + CasingProud;
        }

        /// <summary>`escalatorBodyWidth`: the casing's width for a lane count.</summary>
        public static double EscalatorBodyWidth(int width, bool escalator = true) {
            int w = Math.Max(1, width);
            return escalator && w >= 2 ? w - WideBodyInset : Balustrade + (w - 1);
        }

        /// <summary>`escalatorBandWidth`: the clear step band width for a lane count.</summary>
        public static double EscalatorBandWidth(int width, bool escalator = true) {
            int w = Math.Max(1, width);
            return escalator && w >= 2 ? w - (w == 3 ? TripleBandInset : WideBandInset) : Band + (w - 1) - 2 * SkirtInset;
        }

        /// <summary>`stairTreadTrim`: half a landing cell trim at each end of a stair flight.</summary>
        public static double StairTreadTrim(double run) => Math.Min(0.5, Math.Max(0.0, (run - 0.4) / 2.0));

        /// <summary>`rampBodyHalf`: half-width of the physical tread/step band, without handrails.</summary>
        public static double PhysicalBodyHalf(StationModuleRecord m) {
            if (m == null) return Band / 2;
            if (m.Type == "stair") return StairTreadWidth(m) / 2;
            if (m.Type == "escalator" || m.Type == "walkway") return EscalatorBandWidth(Width(m), m.Type == "escalator") / 2;
            return Band / 2;
        }

        /// <summary>
        /// Port of <c>sim/openings.ts:rampBodyBoxes</c>: per-tile sloped body boxes for a stair,
        /// escalator, or moving walkway. Each tile spans the run's walking line across that tile
        /// down by <see cref="StairBodyDrop"/> / <see cref="Foot"/> + <see cref="Clear"/> and up by
        /// <see cref="Headroom"/> + <see cref="Clear"/>, leaving the space underneath an elevated
        /// section and above a lower section free (so stacked escalators on adjacent floors and
        /// equipment beneath the upper slope do not collide). Returns an empty list for oblique or
        /// degenerate runs so callers fall back to <see cref="TryEnvelope"/>.
        /// </summary>
        static StationBox OrientRampBox(StationModuleRecord m, StationBox box) {
            if (m == null || (m.Axis == 0 && !m.HasRailOffset)) return box;
            double lcx = (box.X0 + box.X1) * 0.5;
            double lcy = (box.Y0 + box.Y1) * 0.5;
            double hw = (box.X1 - box.X0) * 0.5;
            double hd = (box.Y1 - box.Y0) * 0.5;
            Metro.Sim.StationBlockAxis.OrientedModulePoint(m.X, m.Y, m.Axis, m.RailOffsetX, m.RailOffsetY, lcx, lcy, out double cx, out double cy);
            if (m.Axis == 0) {
                return new StationBox(cx - hw, cy - hd, box.Z0, cx + hw, cy + hd, box.Z1);
            }
            return StationFootprints.OrientedBox(cx, cy, hw, hd, box.Z0, box.Z1, m.Axis / 90.0);
        }

        public static List<StationBox> BodyBoxes(StationModuleRecord m) {
            var boxes = new List<StationBox>();
            if (!IsRun(m)) return boxes;
            bool isStair = string.Equals(m.Type, "stair", StringComparison.Ordinal);
            double extra = Math.Max(0.0, PhysicalBodyHalf(m) - TileHalf);
            double drop = isStair ? StairBodyDrop : Foot;

            if (isStair) {
                var flights = FlightsOf(m);
                if (flights.Count == 0) return boxes;
                var slides = StationStairSlides.Slides(m);
                for (int i = 0; i < flights.Count; i++) {
                    var slide = i < slides.Count ? slides[i] : (Dx: 0.0, Dy: 0.0);
                    if (!AppendFlightBodyBoxes(flights[i].From, flights[i].To, slide.Dx, slide.Dy,
                            trimLandings: true, extra, drop, boxes)) {
                        boxes.Clear();
                        return boxes;
                    }
                }
                if (m.Axis != 0 || m.HasRailOffset) {
                    for (int i = 0; i < boxes.Count; i++) boxes[i] = OrientRampBox(m, boxes[i]);
                }
                return boxes;
            }

            if (!m.From.HasValue || !m.To.HasValue) return boxes;
            var from = m.From.Value;
            var to = m.To.Value;
            int width = Width(m);
            if (width > 1) {
                bool lowerFirst = from.Z != to.Z
                    ? from.Z < to.Z
                    : from.X != to.X
                        ? from.X < to.X
                        : from.Y < to.Y;
                var lower = lowerFirst ? from : to;
                var upper = lowerFirst ? to : from;
                double ux = upper.X - lower.X, uy = upper.Y - lower.Y;
                double len = Math.Sqrt(ux * ux + uy * uy);
                if (len > 0) {
                    double k = (width - 1) * 0.5 / len;
                    double shiftX = uy * k;
                    double shiftY = -ux * k;
                    from = new StationPoint(from.X + shiftX, from.Y + shiftY, from.Z);
                    to = new StationPoint(to.X + shiftX, to.Y + shiftY, to.Z);
                }
            }
            if (!AppendFlightBodyBoxes(from, to, 0.0, 0.0, trimLandings: false, extra, drop, boxes)) {
                boxes.Clear();
            } else if (m.Axis != 0 || m.HasRailOffset) {
                for (int i = 0; i < boxes.Count; i++) boxes[i] = OrientRampBox(m, boxes[i]);
            }
            return boxes;
        }

        static bool AppendFlightBodyBoxes(StationPoint from, StationPoint to, double slideX, double slideY,
            bool trimLandings, double extra, double drop, List<StationBox> outBoxes) {
            double dx = to.X - from.X;
            double dy = to.Y - from.Y;
            // Every catalogue flight is axis-aligned; oblique runs fall back to TryEnvelope.
            if (Math.Abs(dx) > 1e-9 && Math.Abs(dy) > 1e-9) return false;
            double len = Math.Sqrt(dx * dx + dy * dy);
            if (len < 1e-6) return false;
            double trim = trimLandings ? StairTreadTrim(len) : 0.0;
            bool alongX = Math.Abs(dx) > 1e-9;
            double start = (alongX ? from.X : from.Y) + 0.5;
            double end = (alongX ? to.X : to.Y) + 0.5;
            double forward = end > start ? 1.0 : -1.0;
            int first = (int)Math.Floor(Math.Min(start, end) + trim + 1e-9);
            int last = (int)Math.Ceiling(Math.Max(start, end) - trim - 1e-9) - 1;
            double az = from.Z + 1.0;
            double bz = to.Z + 1.0;
            double span = len - trim * 2.0;
            int fixedX = (int)Math.Floor(from.X);
            int fixedY = (int)Math.Floor(from.Y);
            double tileSx = slideX + (alongX ? 0.0 : from.X - fixedX);
            double tileSy = slideY + (alongX ? from.Y - fixedY : 0.0);
            for (int i = first; i <= last; i++) {
                int tx = alongX ? i : fixedX;
                int ty = alongX ? fixedY : i;
                double ua = (i - start) * forward;
                double ub = (i + 1 - start) * forward;
                double a = trimLandings ? az + (bz - az) * ((ua - trim) / span) : az + (bz - az) * (ua / len);
                double b = trimLandings ? az + (bz - az) * ((ub - trim) / span) : az + (bz - az) * (ub / len);
                double lo = Math.Min(a, b);
                double hi = Math.Max(a, b);
                outBoxes.Add(new StationBox(
                    tx - (alongX ? 0.0 : extra) + (alongX ? 0.0 : tileSx),
                    ty - (alongX ? extra : 0.0) + (alongX ? tileSy : 0.0),
                    lo - drop - Clear,
                    tx + 1.0 + (alongX ? 0.0 : extra) + (alongX ? 0.0 : tileSx),
                    ty + 1.0 + (alongX ? extra : 0.0) + (alongX ? tileSy : 0.0),
                    hi + Headroom + Clear));
            }
            return true;
        }

        /// <summary>`cfg.width`, the lane count a wide escalator/walkway fills.</summary>
        public static int Width(StationModuleRecord m) =>
            Math.Max(1, Math.Min(3, (int)Math.Round(m.Config.Number("width", 1))));

        /// <summary>`cfg.flights` length: 1 for a straight run, more for a turning one.</summary>
        /// <summary>
        /// The saved flights of a stair, in the order they were built (`stairFlights`): the one
        /// `from`/`to` pair when the piece carries none, one entry per flight otherwise.
        /// </summary>
        public static List<(StationPoint From, StationPoint To)> FlightsOf(StationModuleRecord m) {
            var flights = new List<(StationPoint From, StationPoint To)>();
            if (m == null) return flights;
            var text = m.Config.Text("flights");
            if (!string.IsNullOrEmpty(text)) {
                try {
                    var array = Newtonsoft.Json.Linq.JArray.Parse(text);
                    foreach (var token in array) {
                        if (!(token is Newtonsoft.Json.Linq.JObject entry)) continue;
                        var from = PointOf(entry["from"]);
                        var to = PointOf(entry["to"]);
                        if (from.HasValue && to.HasValue) flights.Add((from.Value, to.Value));
                    }
                } catch (Newtonsoft.Json.JsonException) {
                    flights.Clear();
                }
            }
            if (flights.Count == 0 && m.From.HasValue && m.To.HasValue) flights.Add((m.From.Value, m.To.Value));
            return flights;
        }

        static StationPoint? PointOf(Newtonsoft.Json.Linq.JToken token) {
            if (!(token is Newtonsoft.Json.Linq.JObject point)) return null;
            return new StationPoint((double)point["x"], (double)point["y"], (double)point["z"]);
        }

        public static int Flights(StationModuleRecord m) {
            var text = m.Config.Text("flights");
            if (string.IsNullOrEmpty(text) || text == "[]") return 0;
            int count = 0, at = 0;
            while ((at = text.IndexOf("\"from\"", at, StringComparison.Ordinal)) >= 0) { count++; at += 6; }
            return count;
        }

        /// <summary>
        /// The straight-run corridor (`rampEnvelope` with one segment). A turning stair or an
        /// endpoint-less run is refused with a stable code.
        /// </summary>
        public static bool TryEnvelope(StationModuleRecord m, out StationBox box, out string unsupported) {
            box = default;
            unsupported = "";
            if (m == null) { unsupported = "no module"; return false; }
            if (!IsRun(m)) { unsupported = "not a run"; return false; }
            if (!m.From.HasValue || !m.To.HasValue) { unsupported = m.Type + " has no saved endpoints"; return false; }
            // A multi-flight stair is the union of its flights' corridors (`rampEnvelope` folds
            // every segment): each leg is boxed on its own slid centreline, so a turning stair
            // reserves the blocks it really climbs through. The union of the boxes is coarser
            // than the reference's per-segment list, which over-reserves a switchback's empty
            // corner — a reservation, never a placement rule.
            if (m.Type == "stair" && Flights(m) > 1) return TryFlightUnion(m, out box, out unsupported);
            // An oblique run is still one straightened segment: `rampEnvelope` boxes the swept
            // line between its endpoints, widened by the run's own half-width on both axes.
            // The AABB over-reserves the corners of a 45° run — a reservation, never a
            // placement rule.
            bool diagonal = m.From.Value.X != m.To.Value.X && m.From.Value.Y != m.To.Value.Y;
            int width = (m.Type == "escalator" || m.Type == "walkway") ? Width(m) : 1;
            double half = width > 1 ? width / 2.0 : Math.Max(0.5, BodyHalf(m));
            double shiftX = 0, shiftY = 0;
            bool wide = (m.Type == "escalator" || m.Type == "walkway") && width > 1;
            if (wide) {
                // Port of `sim/escalators.ts:escalatorRun`: centre wide escalators/walkways across
                // their plan blocks from low->high order so 2- and 3-block pieces align with the grid.
                bool lowerFirst = m.From.Value.Z != m.To.Value.Z
                    ? m.From.Value.Z < m.To.Value.Z
                    : m.From.Value.X != m.To.Value.X
                        ? m.From.Value.X < m.To.Value.X
                        : m.From.Value.Y < m.To.Value.Y;
                var lower = lowerFirst ? m.From.Value : m.To.Value;
                var upper = lowerFirst ? m.To.Value : m.From.Value;
                double ux = upper.X - lower.X, uy = upper.Y - lower.Y;
                double len = Math.Sqrt(ux * ux + uy * uy);
                if (len > 0) {
                    double k = (width - 1) * 0.5 / len;
                    shiftX = uy * k;
                    shiftY = -ux * k;
                }
            }
            double ax = m.From.Value.X + 0.5 + shiftX, ay = m.From.Value.Y + 0.5 + shiftY;
            double bx = m.To.Value.X + 0.5 + shiftX, by = m.To.Value.Y + 0.5 + shiftY;
            double hx = diagonal ? half : (wide && m.From.Value.X != m.To.Value.X ? 0.5 : half);
            double hy = diagonal ? half : (wide && m.From.Value.Y != m.To.Value.Y ? 0.5 : half);
            double lo = Math.Min(m.From.Value.Z, m.To.Value.Z);
            double hi = Math.Max(m.From.Value.Z, m.To.Value.Z);
            box = OrientRampBox(m, new StationBox(
                Math.Min(ax, bx) - hx, Math.Min(ay, by) - hy, lo + 1 - Foot - Clear,
                Math.Max(ax, bx) + hx, Math.Max(ay, by) + hy, hi + 1 + Headroom + Clear));
            return true;
        }

        /// <summary>True when the run is the catalogue's straight single flight (the carved case).</summary>
        /// <summary>
        /// The union of one corridor box per flight, each on its own slid centreline, including an
        /// oblique leg (boxed by its half-width on both axes).
        /// </summary>
        static bool TryFlightUnion(StationModuleRecord m, out StationBox box, out string unsupported) {
            box = default;
            unsupported = "";
            var flights = FlightsOf(m);
            var slides = StationStairSlides.Slides(m);
            double half = Math.Max(0.5, BodyHalf(m));
            bool any = false;
            double x0 = 0, y0 = 0, x1 = 0, y1 = 0, lo = 0, hi = 0;
            for (int i = 0; i < flights.Count; i++) {
                var flight = flights[i];
                // An oblique leg is boxed on both axes by its half-width (see the single-run
                // note): the union stays a reservation, not a placement rule.
                var slide = i < slides.Count ? slides[i] : (Dx: 0.0, Dy: 0.0);
                double ax = flight.From.X + 0.5 + slide.Dx, ay = flight.From.Y + 0.5 + slide.Dy;
                double bx = flight.To.X + 0.5 + slide.Dx, by = flight.To.Y + 0.5 + slide.Dy;
                double flightLo = Math.Min(flight.From.Z, flight.To.Z);
                double flightHi = Math.Max(flight.From.Z, flight.To.Z);
                double fx0 = Math.Min(ax, bx) - half, fy0 = Math.Min(ay, by) - half;
                double fx1 = Math.Max(ax, bx) + half, fy1 = Math.Max(ay, by) + half;
                double fz0 = flightLo + 1 - Foot - Clear, fz1 = flightHi + 1 + Headroom + Clear;
                if (!any) {
                    x0 = fx0; y0 = fy0; x1 = fx1; y1 = fy1; lo = fz0; hi = fz1; any = true;
                } else {
                    x0 = Math.Min(x0, fx0); y0 = Math.Min(y0, fy0);
                    x1 = Math.Max(x1, fx1); y1 = Math.Max(y1, fy1);
                    lo = Math.Min(lo, fz0); hi = Math.Max(hi, fz1);
                }
            }
            if (!any) { unsupported = "stair has no flights"; return false; }
            box = OrientRampBox(m, new StationBox(x0, y0, lo, x1, y1, hi));
            return true;
        }

        public static bool IsStraightRun(StationModuleRecord m) => TryEnvelope(m, out _, out _);

        // ------------------------------------------------------------- ramp lengths, spans, flights & landings

        /// <summary>Port of <c>sim/rampLengths.ts</c> + <c>escalatorLengthSpec</c> (5 rungs × 3 spans).</summary>
        public static void RampSpecFor(string span, string lengthId, bool escalator, out int run, out int rise) {
            string normSpan = span == "triple" ? "triple" : span == "double" ? "double" : "single";
            string id = string.IsNullOrEmpty(lengthId) ? "long" : lengthId;
            if (normSpan == "single") {
                switch (id) {
                    case "ultra-short": rise = 2; run = 3; break;
                    case "short": rise = 3; run = 5; break;
                    case "medium": rise = 4; run = 6; break;
                    case "ultra-long": rise = 6; run = 9; break;
                    default: rise = 5; run = 8; break;
                }
            } else if (normSpan == "double") {
                switch (id) {
                    case "ultra-short": rise = 7; run = 11; break;
                    case "short": rise = 8; run = 12; break;
                    case "medium": rise = 9; run = 14; break;
                    case "ultra-long": rise = 11; run = 17; break;
                    default: rise = 10; run = 15; break;
                }
            } else {
                switch (id) {
                    case "ultra-short": rise = 12; break;
                    case "short": rise = 13; break;
                    case "medium": rise = 14; break;
                    case "ultra-long": rise = 16; break;
                    default: rise = 15; break;
                }
                run = (int)Math.Ceiling(rise * 1.5);
            }
            if (escalator) {
                run = (int)Math.Ceiling(rise / Math.Tan(Math.PI / 6.0));
            }
        }

        public static int StairLanes(double width) {
            if (width <= 0) return 1;
            if (StairOnBlockGrid(width)) return StairRunBlocks(width);
            int lanes = (int)Math.Round(width / Band, MidpointRounding.AwayFromZero);
            return Math.Max(1, Math.Min(3, lanes));
        }

        public static double StairSwitchbackRunWidth(double width) =>
            StairLanes(width) - 2.0 * StairRailProud;

        public static double StairBuildWidth(string style, double width) {
            double w = width > 0 ? width : Band;
            return string.IsNullOrEmpty(style) || style == "straight" ? w : StairSwitchbackRunWidth(w);
        }

        public static void StairRight(int rot, out int rx, out int ry) {
            StationExitSnapping.StairFacing(rot, out int fx, out int fy);
            rx = fy;
            ry = -fx;
        }

        static int StairStories(int rise) {
            if (rise > 11) return 3;
            if (rise > 6) return 2;
            return 1;
        }

        /// <summary>
        /// Port of <c>sim/stairs.ts:stairRunLevels</c>: half-metre run end heights, bottom to top —
        /// a platform at each storey middle and storey floor, more runs until none exceeds 18 risers.
        /// </summary>
        static int[] StairRunLevels(int rise) {
            int stories = StairStories(rise);
            int halfUnits = (int)Math.Round(rise * 2.0);
            int divisions = 2 * stories;
            int[] levels;
            while (true) {
                levels = new int[divisions + 1];
                for (int j = 1; j < divisions; j++) {
                    levels[j] = (int)Math.Round(halfUnits * j / (double)divisions, MidpointRounding.AwayFromZero);
                }
                levels[divisions] = halfUnits;
                bool tooTall = false;
                for (int i = 1; i <= divisions; i++) if ((levels[i] - levels[i - 1]) / 2.0 > 3.0 + 1e-9) tooTall = true;
                if (!tooTall || divisions >= 64) break;
                divisions++;
            }
            return levels;
        }

        /// <summary>
        /// Port of <c>sim/stairs.ts:stairFlightsFor</c> for all 8 stair styles and 3 spans. Every
        /// multi-run style repeats its turn at each platform: 90s keep turning the same way,
        /// 180s switch back each time, forward stairs side-step the same way before every run.
        /// </summary>
        public static List<(StationPoint From, StationPoint To)> StairFlightsFor(
            StationPoint basePt, int rot, string style, double width, string lengthId, string span) {
            RampSpecFor(span, lengthId, escalator: false, out int run, out int rise);
            StationExitSnapping.StairFacing(rot, out int fx, out int fy);
            StairRight(rot, out int rx, out int ry);
            StationPoint At(double df, double dr, double z) =>
                new StationPoint(basePt.X + fx * df + rx * dr, basePt.Y + fy * df + ry * dr, z);

            int switchbackSpan = StairLanes(width > 0 ? width : Band);
            int quarterStep = switchbackSpan - 1;
            var flights = new List<(StationPoint From, StationPoint To)>(4);
            style = style ?? "straight";
            if (style == "straight" || string.IsNullOrEmpty(style)) {
                flights.Add((basePt, At(run, 0, basePt.Z + rise)));
                return flights;
            }

            int[] levels = StairRunLevels(rise);
            int hf = 1, hr = 0; // heading in the (forward, right) frame
            double df = 0, dr = 0;
            for (int i = 0; i < levels.Length - 1; i++) {
                double climb = (levels[i + 1] - levels[i]) / 2.0;
                int cells = Math.Max(1, (int)Math.Ceiling(climb / rise * run));
                if (i > 0) {
                    switch (style) {
                        case "right90": {
                            int nf = -hr, nr = hf; hf = nf; hr = nr;
                            df += hf * (i == 1 ? quarterStep : 0); dr += hr * (i == 1 ? quarterStep : 0);
                            break;
                        }
                        case "left90": {
                            int nf = hr, nr = -hf; hf = nf; hr = nr;
                            df += hf * (i == 1 ? quarterStep : 0); dr += hr * (i == 1 ? quarterStep : 0);
                            break;
                        }
                        case "right180": hf = -hf; hr = -hr; dr += i % 2 == 1 ? switchbackSpan : -switchbackSpan; break;
                        case "left180": hf = -hf; hr = -hr; dr += i % 2 == 1 ? -switchbackSpan : switchbackSpan; break;
                        case "rightForward": dr += i % 2 == 1 ? switchbackSpan : -switchbackSpan; break;
                        case "leftForward": dr += i % 2 == 1 ? -switchbackSpan : switchbackSpan; break;
                    }
                }
                var from = At(df, dr, basePt.Z + levels[i] / 2.0);
                df += hf * cells;
                dr += hr * cells;
                flights.Add((from, At(df, dr, basePt.Z + levels[i + 1] / 2.0)));
            }
            return flights;
        }
        /// <summary>Port of <c>sim/escalators.ts:escalatorLandings</c>.</summary>
        public static List<StationCellKey> EscalatorLandings(StationModuleRecord m) {
            var outCells = new List<StationCellKey>();
            if (m == null || !m.From.HasValue || !m.To.HasValue) return outCells;
            var f = m.From.Value;
            var t = m.To.Value;
            outCells.Add(new StationCellKey((int)Math.Round(f.X), (int)Math.Round(f.Y), (int)Math.Round(f.Z)));
            outCells.Add(new StationCellKey((int)Math.Round(t.X), (int)Math.Round(t.Y), (int)Math.Round(t.Z)));
            int w = Width(m);
            if (w <= 1) return outCells;
            bool lowerFirst = f.Z != t.Z ? f.Z < t.Z : (f.X != t.X ? f.X < t.X : f.Y < t.Y);
            var low = lowerFirst ? f : t;
            var high = lowerFirst ? t : f;
            double ux = high.X - low.X, uy = high.Y - low.Y;
            double len = Math.Sqrt(ux * ux + uy * uy);
            if (len < 1e-6) return outCells;
            double dx = uy / len;
            double dy = -ux / len;
            for (int lane = 1; lane < w; lane++) {
                outCells.Add(new StationCellKey((int)Math.Round(f.X + dx * lane), (int)Math.Round(f.Y + dy * lane), (int)Math.Round(f.Z)));
                outCells.Add(new StationCellKey((int)Math.Round(t.X + dx * lane), (int)Math.Round(t.Y + dy * lane), (int)Math.Round(t.Z)));
            }
            return outCells;
        }

        /// <summary>Port of <c>sim/stairs.ts:stairLandings</c>.</summary>
        public static List<StationCellKey> StairLandings(StationModuleRecord m) {
            var outCells = new List<StationCellKey>();
            if (m == null) return outCells;
            var seen = new HashSet<StationCellKey>();
            var flights = FlightsOf(m);
            for (int i = 0; i < flights.Count; i++) {
                var a = flights[i].From;
                var b = flights[i].To;
                if (Math.Abs(a.Z - Math.Round(a.Z)) < 1e-6) {
                    var ka = new StationCellKey((int)Math.Round(a.X), (int)Math.Round(a.Y), (int)Math.Round(a.Z));
                    if (seen.Add(ka)) outCells.Add(ka);
                }
                if (Math.Abs(b.Z - Math.Round(b.Z)) < 1e-6) {
                    var kb = new StationCellKey((int)Math.Round(b.X), (int)Math.Round(b.Y), (int)Math.Round(b.Z));
                    if (seen.Add(kb)) outCells.Add(kb);
                }
            }
            return outCells;
        }

        /// <summary>Whether a fence can meet any lane of a rendered stair landing.</summary>
        public static bool StairLandingBandContains(StationModuleRecord stair, StationCellKey cell) {
            if (stair.Config.Bool("block")) return false;
            var flights = FlightsOf(stair);
            var slides = StationStairSlides.Slides(stair);
            double halfWidth = StairTreadWidth(stair) / 2;
            for (int i = 0; i < flights.Count; i++) {
                var (from, to) = flights[i];
                double dx = to.X - from.X, dy = to.Y - from.Y;
                if (dx == 0 && dy == 0) {
                    if (from.X == cell.X && from.Y == cell.Y && from.Z == cell.Z) return true;
                    continue;
                }
                bool acrossX = Math.Abs(dx) < Math.Abs(dy);
                bool InBand(StationPoint end) {
                    if (end.Z != cell.Z || (acrossX ? end.Y != cell.Y : end.X != cell.X)) return false;
                    double centre = (acrossX ? end.X + slides[i].Dx : end.Y + slides[i].Dy) + 0.5;
                    int lane = acrossX ? cell.X : cell.Y;
                    return lane >= Math.Floor(centre - halfWidth + 1e-9) &&
                        lane < Math.Ceiling(centre + halfWidth - 1e-9);
                }
                if (InBand(from) || InBand(to)) return true;
            }
            return false;
        }

        /// <summary>Port of <c>sim/stairs.ts:stairQuarterTurn</c>.</summary>
        public static bool StairQuarterTurn(StationModuleRecord m) {
            var flights = FlightsOf(m);
            return flights.Count == 2 && StairQuarterTurnAt(flights, 0);
        }

        /// <summary>True when the landing between flights <paramref name="i"/> and <c>i + 1</c> is a 90° corner.</summary>
        static bool StairQuarterTurnAt(IReadOnlyList<(StationPoint From, StationPoint To)> flights, int i) {
            if (flights == null || i < 0 || i + 1 >= flights.Count) return false;
            var first = flights[i];
            var second = flights[i + 1];
            double dot = (first.To.X - first.From.X) * (second.To.X - second.From.X)
                + (first.To.Y - first.From.Y) * (second.To.Y - second.From.Y);
            return Math.Abs(dot) < 1e-9;
        }

        /// <summary>Port of <c>sim/stairs.ts:stairQuarterTurnCells</c>.</summary>
        public static List<StationPoint> StairQuarterTurnCells(StationModuleRecord m, int i = 0) {
            var outCells = new List<StationPoint>();
            var flights = FlightsOf(m);
            if (i < 0 || i + 1 >= flights.Count) return outCells;
            var corner = flights[i].To;
            double width = StairWidth(m);
            int lanes = StairOnBlockGrid(width) ? StairRunBlocks(width) : 1;
            var slide = StationStairSlides.Slides(m)[i + 1];
            var out2 = flights[i + 1];
            bool alongX = Math.Abs(out2.To.X - out2.From.X) > 1e-9;
            int ux = Math.Sign(out2.To.X - out2.From.X);
            int uy = Math.Sign(out2.To.Y - out2.From.Y);
            int reach = (int)Math.Round(alongX
                ? Math.Abs(out2.From.X - corner.X)
                : Math.Abs(out2.From.Y - corner.Y)) + 1;
            int depth = i == 0 ? reach : Math.Max(reach, lanes);
            int dir = i == 0 ? 1 : -1;
            double centre = (alongX ? corner.Y : corner.X) + 0.5 + (alongX ? slide.Dy : slide.Dx);
            int first = (int)Math.Floor(centre - lanes / 2.0 + 0.5);
            for (int across = 0; across < lanes; across++) {
                for (int along = 0; along < depth; along++) {
                    outCells.Add(alongX
                        ? new StationPoint(corner.X + dir * ux * along, first + across, corner.Z)
                        : new StationPoint(first + across, corner.Y + dir * uy * along, corner.Z));
                }
            }
            return outCells;
        }

        /// <summary>
        /// Port of <c>sim/stairs.ts:stairTurnCells</c>: every cell an interior turn landing covers.
        /// Virtual on modern builds, and cleaned up on move/remove when a legacy save authored blocks there.
        /// </summary>
        public static List<StationPoint> StairTurnCells(StationModuleRecord m) {
            var outCells = new List<StationPoint>();
            if (m == null || !string.Equals(m.Type, "stair", StringComparison.Ordinal) || m.Config.Bool("block")) {
                return outCells;
            }
            var flights = FlightsOf(m);
            if (flights.Count < 2) return outCells;
            var slides = StationStairSlides.Slides(m);
            double width = StairWidth(m);
            double half = Math.Max(0.5, width / 2.0);
            var style = m.Config.Text("style");
            var seen = new HashSet<string>(StringComparer.Ordinal);
            for (int i = 0; i + 1 < flights.Count; i++) {
                if (StairQuarterTurnAt(flights, i)) {
                    var qCells = StairQuarterTurnCells(m, i);
                    for (int q = 0; q < qCells.Count; q++) {
                        var c = qCells[q];
                        string qk = ((int)Math.Round(c.X)) + "," + ((int)Math.Round(c.Y)) + "," + c.Z.ToString(System.Globalization.CultureInfo.InvariantCulture);
                        if (!seen.Add(qk)) continue;
                        outCells.Add(c);
                    }
                    continue;
                }
                var a = flights[i].To;
                var b = flights[i + 1].From;
                double acx = a.X + 0.5 + slides[i].Dx;
                double acy = a.Y + 0.5 + slides[i].Dy;
                double bcx = b.X + 0.5 + slides[i + 1].Dx;
                double bcy = b.Y + 0.5 + slides[i + 1].Dy;
                bool alignedForward = string.Equals(style, "centerForward", StringComparison.Ordinal);
                bool acrossIsX = Math.Abs(a.X - b.X) > 1e-9 || (alignedForward && Math.Abs(flights[i].From.X - a.X) < 1e-9);
                bool acrossIsY = Math.Abs(a.Y - b.Y) > 1e-9 || (alignedForward && Math.Abs(flights[i].From.Y - a.Y) < 1e-9);
                int x0 = acrossIsX ? (int)Math.Floor(Math.Min(acx, bcx) - half + 1e-9) : (int)Math.Round(Math.Min(a.X, b.X));
                int x1 = acrossIsX ? (int)Math.Ceiling(Math.Max(acx, bcx) + half - 1e-9) - 1 : (int)Math.Round(Math.Max(a.X, b.X));
                int y0 = acrossIsY ? (int)Math.Floor(Math.Min(acy, bcy) - half + 1e-9) : (int)Math.Round(Math.Min(a.Y, b.Y));
                int y1 = acrossIsY ? (int)Math.Ceiling(Math.Max(acy, bcy) + half - 1e-9) - 1 : (int)Math.Round(Math.Max(a.Y, b.Y));
                for (int x = x0; x <= x1; x++) {
                    for (int y = y0; y <= y1; y++) {
                        string k = x + "," + y + "," + a.Z.ToString(System.Globalization.CultureInfo.InvariantCulture);
                        if (!seen.Add(k)) continue;
                        outCells.Add(new StationPoint(x, y, a.Z));
                    }
                }
            }
            return outCells;
        }
    }
}

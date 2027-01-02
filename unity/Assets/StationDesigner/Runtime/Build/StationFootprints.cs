using System;
using System.Linq;
using System.Collections.Generic;
using System.Globalization;
using System.Runtime.CompilerServices;
using System.Text;
using Metro.Sim;

namespace Metro.Build {
    /// <summary>Where a module is carried: floor, wall, ceiling, track bed or a run.</summary>
    public enum StationMount { Floor, Wall, Ceiling, Track, Run }

    /// <summary>
    /// An axis-aligned world-space box in **document axes**, half-open:
    /// <c>[X0,X1) × [Y0,Y1) × [Z0,Z1)</c>, with an optional 2D OBB for rotated
    /// modules and oriented cells (port of <c>sim/placement.ts:ModuleBox</c>).
    /// Elevation <c>Z</c> is the save's elevation; the view converts the box once at its boundary.
    /// </summary>
    public readonly struct StationBox {
        public StationBox(double x0, double y0, double z0, double x1, double y1, double z1)
            : this(x0, y0, z0, x1, y1, z1, false, 0, 0, 0, 0, 1, 0) { }

        public StationBox(double x0, double y0, double z0, double x1, double y1, double z1,
            bool hasObb, double obbCx, double obbCy, double obbHw, double obbHd, double obbUx, double obbUy) {
            X0 = x0; Y0 = y0; Z0 = z0; X1 = x1; Y1 = y1; Z1 = z1;
            HasObb = hasObb;
            ObbCx = obbCx; ObbCy = obbCy;
            ObbHw = obbHw; ObbHd = obbHd;
            ObbUx = obbUx; ObbUy = obbUy;
        }
        public double X0 { get; }
        public double Y0 { get; }
        public double Z0 { get; }
        public double X1 { get; }
        public double Y1 { get; }
        public double Z1 { get; }
        public bool HasObb { get; }
        public double ObbCx { get; }
        public double ObbCy { get; }
        public double ObbHw { get; }
        public double ObbHd { get; }
        public double ObbUx { get; }
        public double ObbUy { get; }
        public double Width => X1 - X0;
        public double Depth => Y1 - Y0;
        public double Height => Z1 - Z0;
        public bool IsEmpty => X1 <= X0 || Y1 <= Y0 || Z1 <= Z0;

        public StationBox WithZ(double z0, double z1) =>
            new StationBox(X0, Y0, z0, X1, Y1, z1, HasObb, ObbCx, ObbCy, ObbHw, ObbHd, ObbUx, ObbUy);

        public static StationBox FromCells(IEnumerable<StationPoint> cells, double z0, double z1) {
            double x0 = double.PositiveInfinity, y0 = double.PositiveInfinity;
            double x1 = double.NegativeInfinity, y1 = double.NegativeInfinity;
            foreach (var cell in cells) {
                if (cell.X < x0) x0 = cell.X;
                if (cell.Y < y0) y0 = cell.Y;
                if (cell.X + 1 > x1) x1 = cell.X + 1;
                if (cell.Y + 1 > y1) y1 = cell.Y + 1;
            }
            return double.IsInfinity(x0) ? new StationBox(0, 0, z0, 0, 0, z1) : new StationBox(x0, y0, z0, x1, y1, z1);
        }

        public bool Overlaps(StationBox other) => Overlaps(other, 0.0);

        public bool Overlaps(StationBox other, double epsilon) {
            if (!(X0 < other.X1 - epsilon && X1 > other.X0 + epsilon &&
                  Y0 < other.Y1 - epsilon && Y1 > other.Y0 + epsilon &&
                  Z0 < other.Z1 - epsilon && Z1 > other.Z0 + epsilon))
                return false;
            if (!HasObb && !other.HasObb) return true;
            double acx = HasObb ? ObbCx : (X0 + X1) * 0.5;
            double acy = HasObb ? ObbCy : (Y0 + Y1) * 0.5;
            double ahw = HasObb ? ObbHw : (X1 - X0) * 0.5;
            double ahd = HasObb ? ObbHd : (Y1 - Y0) * 0.5;
            double aux = HasObb ? ObbUx : 1.0;
            double auy = HasObb ? ObbUy : 0.0;

            double bcx = other.HasObb ? other.ObbCx : (other.X0 + other.X1) * 0.5;
            double bcy = other.HasObb ? other.ObbCy : (other.Y0 + other.Y1) * 0.5;
            double bhw = other.HasObb ? other.ObbHw : (other.X1 - other.X0) * 0.5;
            double bhd = other.HasObb ? other.ObbHd : (other.Y1 - other.Y0) * 0.5;
            double bux = other.HasObb ? other.ObbUx : 1.0;
            double buy = other.HasObb ? other.ObbUy : 0.0;

            double dx = bcx - acx;
            double dy = bcy - acy;
            double tol = Math.Max(1e-4, epsilon);
            if (SatSeparated(dx, dy, aux, auy, ahw, ahd, aux, auy, bhw, bhd, bux, buy, tol)) return false;
            if (SatSeparated(dx, dy, -auy, aux, ahw, ahd, aux, auy, bhw, bhd, bux, buy, tol)) return false;
            if (SatSeparated(dx, dy, bux, buy, ahw, ahd, aux, auy, bhw, bhd, bux, buy, tol)) return false;
            if (SatSeparated(dx, dy, -buy, bux, ahw, ahd, aux, auy, bhw, bhd, bux, buy, tol)) return false;
            return true;
        }

        static bool SatSeparated(double dx, double dy, double ax, double ay,
            double ahw, double ahd, double aux, double auy,
            double bhw, double bhd, double bux, double buy, double tol) {
            double dist = Math.Abs(dx * ax + dy * ay);
            double ra = ahw * Math.Abs(aux * ax + auy * ay) + ahd * Math.Abs(-auy * ax + aux * ay);
            double rb = bhw * Math.Abs(bux * ax + buy * ay) + bhd * Math.Abs(-buy * ax + bux * ay);
            return dist >= ra + rb - tol;
        }

        public bool Contains(double x, double y, double z) {
            if (!(x >= X0 && x < X1 && y >= Y0 && y < Y1 && z >= Z0 && z < Z1)) return false;
            if (!HasObb) return true;
            double dx = x - ObbCx;
            double dy = y - ObbCy;
            double u = dx * ObbUx + dy * ObbUy;
            double v = -dx * ObbUy + dy * ObbUx;
            return Math.Abs(u) <= ObbHw + 1e-9 && Math.Abs(v) <= ObbHd + 1e-9;
        }
        public override string ToString() =>
            "[" + X0 + "," + X1 + ") × [" + Y0 + "," + Y1 + ") × [" + Z0 + "," + Z1 + ")";
    }

    /// <summary>
    /// The plan footprint, mount and clearance of a saved module, ported from
    /// <c>sim/placement.ts</c> (<c>moduleFootprint</c>, <c>flatEnvelope</c>,
    /// <c>isWallMounted</c>, <c>isCeilingHung</c>, <c>wallSide</c>,
    /// <c>wallCourses</c>), <c>sim/exits.ts</c> and the run helpers in
    /// <c>sim/{track,lifts,escalators,walkways}.ts</c>.
    ///
    /// Document facts only: no <c>ZooLayout</c>, no bounds from an instantiated
    /// object, no engine types. A family this packet has not ported says so through
    /// <see cref="TryClearance"/>'s <c>unsupported</c> reason instead of returning a
    /// stand-in box.
    /// </summary>
    public static class StationFootprints {
        public static bool IsWallLight(string type, ModuleConfig config) =>
            type == "light" && (config?.Text("variant") is "wall" or "spot");

        public const double ExitLightWallWidth = 0.36;
        public const double ExitLightWallHeight = 0.16;
        public const double ExitLightWallDepth = 0.024;
        public const double ExitLightWallCenterZ = 0.5;
        public const double ExitLightFloorRadius = 0.09;
        public const double ExitLightFloorInnerRadius = 0.072;
        public const double ExitLightFloorHeight = 0.004;

        public static string ExitLightArrowOf(string arrow) =>
            arrow is "right" or "both" ? arrow : "left";

        public static string ExitLightVariantFor(string mount, string arrow) =>
            (mount == "floor" ? "floor" : "wall") + "-" + ExitLightArrowOf(arrow);

        public static string ExitLightVariant(ModuleConfig config) {
            var v = config?.Text("variant") ?? "";
            return v is "wall-left" or "wall-right" or "wall-both" or "floor-left" or "floor-right" or "floor-both"
                ? v : "wall-left";
        }

        public static bool IsWallExitLight(string type, ModuleConfig config) =>
            type == "exit-light" && ExitLightVariant(config).StartsWith("wall-", StringComparison.Ordinal);

        public static bool IsFloorExitLight(string type, ModuleConfig config) =>
            type == "exit-light" && ExitLightVariant(config).StartsWith("floor-", StringComparison.Ordinal);

        public static string ExitLightMountPaletteId(ModuleConfig config) =>
            IsFloorExitLight("exit-light", config) ? "exit-light-floor" : "exit-light-wall";

        public static string ExitLightPaletteId(ModuleConfig config) =>
            "exit-light-" + ExitLightVariant(config);

        public static bool TryParseExitLightPaletteId(string id, out string variant) {
            variant = "";
            if (string.IsNullOrEmpty(id)) return false;
            if (id == "exit-light" || id == "exit-light-wall") { variant = "wall"; return true; }
            if (id == "exit-light-floor") { variant = "floor"; return true; }
            if (!id.StartsWith("exit-light-", StringComparison.Ordinal)) return false;
            var suffix = id.Substring("exit-light-".Length);
            if (suffix is "wall-left" or "wall-right" or "wall-both" or "floor-left" or "floor-right" or "floor-both") {
                variant = suffix;
                return true;
            }
            return false;
        }

        public static string ElectricalCabinetPaletteId(string variant) =>
            variant == "regulated" || variant == "automation" || variant == "distribution"
                ? "electrical-cabinet-" + variant : "electrical-cabinet";

        public static string TrafficLightVariant(string variant) =>
            variant == "arm-3" || variant == "arm-6" || variant == "arm-9" ||
            variant == "arm-12" || variant == "pedestrian"
                ? variant : "pole";

        public static string TrafficLightPaletteId(string variant) {
            var resolved = TrafficLightVariant(variant);
            return resolved == "pole" ? "traffic-light" : "traffic-light-" + resolved;
        }

        public static double TrafficLightHeight(string variant) {
            switch (TrafficLightVariant(variant)) {
                case "arm-3": return 6.3;
                case "arm-6": return 6.4;
                case "arm-9": return 6.6;
                case "arm-12": return 6.9;
                case "pedestrian": return 3.1;
                default: return 3.5;
            }
        }

        public static double TrafficLightArmLength(string variant) {
            switch (TrafficLightVariant(variant)) {
                case "arm-3": return 3.0;
                case "arm-6": return 6.0;
                case "arm-9": return 9.0;
                case "arm-12": return 12.0;
                default: return 0.0;
            }
        }

        public const double StoreyHeight = 5;
        public const double GroundZ = 0;
        public const double OutdoorSurfaceHeight = 0.1;
        public const double OutdoorSurfaceFlatHeight = 0.004;
        public const double PsdFullHeight = 3;
        public const double PsdHalfHeight = 1.45;
        public const double DeskHeight = 1.22;
        public const double CheckoutHeight = 1.42;
        public const double RailSignalHeight = 1;
        public const double RailSignalScale = RailSignalHeight / 2.59;
        public const double StreetLampHeight = 6.8;
        public static readonly double[] InternalLevels = { -8, -7, -6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6 };

        // ------------------------------------------------------------ rotation

        /// <summary>A saved quarter turn normalized to 0–3.</summary>
        public static int NormRot(int rot) => ((rot % 4) + 4) % 4;

        static readonly (int X, int Y)[] LightPositions = {
            (0, 0), (-1, 1), (0, 1), (1, 1), (-1, 0), (1, 0), (-1, -1), (0, -1), (1, -1),
        };

        /// <summary>The rectangular light's world-aligned plan and in-cell offset.</summary>
        public static (double Width, double Depth, double OffsetX, double OffsetY) LightPlan(int rotation, ModuleConfig config) {
            if (config.Text("variant") != "rectangular") return (0.5, 0.5, 0, 0);
            bool turned = NormRot(rotation) % 2 == 1;
            double width = turned ? 0.12 : 0.8;
            double depth = turned ? 0.8 : 0.12;
            int position = config.Int("position");
            var spot = LightPositions[((position % 9) + 9) % 9];
            return (width, depth, spot.X * (1 - width) / 2, spot.Y * (1 - depth) / 2);
        }

        /// <summary>
        /// Local run offset <c>(i along +x, j across +y)</c> → document offset, turning
        /// counter-clockwise (port of <c>track.rotateLocal</c>).
        /// </summary>
        public static void RotateLocal(int rot, double i, double j, out double x, out double y) {
            switch (NormRot(rot)) {
                case 1: x = -j; y = i; break;
                case 2: x = -i; y = -j; break;
                case 3: x = j; y = -i; break;
                default: x = i; y = j; break;
            }
        }

        /// <summary>
        /// The cell step from a wall-mounted module to the wall it hangs on: local
        /// (0,−1) rotated by <c>rot</c>, with −0 normalized to 0.
        /// </summary>
        public static void WallSide(int rot, out int dx, out int dy) {
            RotateLocal(rot, 0, -1, out var x, out var y);
            dx = x == 0 ? 0 : (int)Math.Round(x);
            dy = y == 0 ? 0 : (int)Math.Round(y);
        }

        static StationPoint[] Run(StationModuleRecord m) {
            var outCells = new List<StationPoint>();
            int w = m.Width > 0 ? m.Width : 1;
            for (int i = 0; i < w; i++) {
                RotateLocal(m.Rotation, i, 0, out var dx, out var dy);
                StationBlockAxis.AxisStep(m.X, m.Y, m.Z, m.Axis, (int)Math.Round(dx), (int)Math.Round(dy), out int nx, out int ny);
                outCells.Add(new StationPoint(nx, ny, m.Z));
            }
            return outCells.ToArray();
        }

        /// <summary>Port of <c>sim/track.ts:edgeCells</c>: platform-edge cells, moving inward for angled runs.</summary>
        public static StationPoint[] EdgeCells(StationModuleRecord m) {
            if (m == null) return Array.Empty<StationPoint>();
            if (StationBlockAxis.IsInteger(m.ExactRotation) && !m.HasRailOffset && m.Axis == 0) return Run(m);
            var raw = new List<AxisGridTile>(Math.Max(1, m.Width));
            StationBlockAxis.EdgeCells(m.X, m.Y, m.Z, Math.Max(1, m.Width), m.EffectiveRotation,
                m.RailOffsetX, m.RailOffsetY, string.Equals(m.Config.Text("side"), "left", StringComparison.Ordinal), raw);
            var outCells = new StationPoint[raw.Count];
            for (int i = 0; i < raw.Count; i++) outCells[i] = new StationPoint(raw[i].X, raw[i].Y, raw[i].Z);
            return outCells;
        }

        /// <summary>Build a rotated world-space box with exact 2D OBB metadata when non-axis-aligned.</summary>
        public static StationBox OrientedBox(double cx, double cy, double hw, double hd, double z0, double z1, double rotQuarterTurns) {
            double angle = rotQuarterTurns * Math.PI * 0.5;
            double ux = Math.Cos(angle);
            double uy = Math.Sin(angle);
            double rx = Math.Abs(ux) * hw + Math.Abs(uy) * hd;
            double ry = Math.Abs(uy) * hw + Math.Abs(ux) * hd;
            bool angled = Math.Abs(Math.Sin(angle * 2.0)) > 1e-4;
            return angled
                ? new StationBox(cx - rx, cy - ry, z0, cx + rx, cy + ry, z1, true, cx, cy, hw, hd, ux, uy)
                : new StationBox(cx - rx, cy - ry, z0, cx + rx, cy + ry, z1);
        }

        /// <summary>Port of <c>sim/placement.ts:orientedRectBox</c>.</summary>
        public static StationBox OrientedRectBox(StationModuleRecord m, double w, double d, double z0, double z1) =>
            OrientedRectBox(m, w, d, z0, z1, (w - 1.0) * 0.5, (d - 1.0) * 0.5);

        public static StationBox OrientedRectBox(StationModuleRecord m, double w, double d, double z0, double z1,
            double localCx, double localCy) {
            double rot = m.EffectiveRotation;
            StationBlockAxis.RotateLocal(rot, localCx, localCy, out double cx, out double cy);
            double ox = m.X + 0.5 + m.RailOffsetX + cx;
            double oy = m.Y + 0.5 + m.RailOffsetY + cy;
            return OrientedBox(ox, oy, w * 0.5, d * 0.5, z0, z1, rot);
        }

        /// <summary>Port of <c>sim/placement.ts:cellCollisionBox</c>.</summary>
        public static StationBox CellCollisionBox(StationCellRecord c) {
            if (c == null) return default;
            if (!c.HasPlan) return new StationBox(c.X, c.Y, c.Z, c.X + 1, c.Y + 1, c.Z + 1);
            if (c.Axis != 0 && !c.HasPatches && c.Plan.Length >= 8) {
                double cx = c.X + (c.Plan[0] + c.Plan[4]) * 0.5;
                double cy = c.Y + (c.Plan[1] + c.Plan[5]) * 0.5;
                return OrientedBox(cx, cy, 0.5, 0.5, c.Z, c.Z + 1, c.Axis / 90.0);
            }
            var paths = c.HasPatches ? c.Patches : new[] { c.Plan };
            double x0 = double.PositiveInfinity, y0 = double.PositiveInfinity;
            double x1 = double.NegativeInfinity, y1 = double.NegativeInfinity;
            for (int pi = 0; pi < paths.Length; pi++) {
                var path = paths[pi];
                if (path == null) continue;
                for (int i = 0; i + 1 < path.Length; i += 2) {
                    double px = c.X + path[i];
                    double py = c.Y + path[i + 1];
                    if (px < x0) x0 = px;
                    if (px > x1) x1 = px;
                    if (py < y0) y0 = py;
                    if (py > y1) y1 = py;
                }
            }
            if (double.IsInfinity(x0)) return new StationBox(c.X, c.Y, c.Z, c.X, c.Y, c.Z);
            return new StationBox(x0, y0, c.Z, x1, y1, c.Z + 1);
        }

        static StationPoint[] Grid(StationModuleRecord m) {
            var outCells = new List<StationPoint>(m.Width * m.Depth);
            for (int i = 0; i < m.Width; i++) {
                for (int j = 0; j < m.Depth; j++) {
                    RotateLocal(m.Rotation, i, j, out var dx, out var dy);
                    outCells.Add(new StationPoint(m.X + (int)Math.Round(dx), m.Y + (int)Math.Round(dy), m.Z));
                }
            }
            return outCells.ToArray();
        }

        // ----------------------------------------------------------- footprints

        /// <summary>
        /// The **public footprint**: the floor cells a module stands on, ported from
        /// <c>moduleFootprint</c>. A room covers its whole <c>w × h</c>; a lift its 2×2
        /// or 3×3 cells; a rail its bed; a 站台门 its screened strip; a run its two
        /// landings; a hung piece is anchored by its single cell.
        /// </summary>
        public static StationPoint[] Footprint(StationModuleRecord m) {
            if (!TryFootprint(m, out var cells, out var unsupported))
                throw new NotSupportedException(unsupported);
            return cells;
        }

        /// <summary>The footprint, or false with a reason for a family this packet has not ported.</summary>
        public static bool TryFootprint(StationModuleRecord m, out StationPoint[] cells, out string unsupported) {
            unsupported = "";
            cells = Array.Empty<StationPoint>();
            if (m == null) { unsupported = "no module"; return false; }
            switch (m.Type) {
                case "road": {
                    var road = StationRoadRecord.FromFacts(m.Facts);
                    cells = StationRoadLayout.FootprintCells(road).ToArray();
                    return true;
                }
                case "extinguisher": cells = ExtinguisherRun(m); return true;
                case "hanger": cells = Run(m); return true;
                case "court":
                case "building":
                case "ac-unit":
                case "electrical-cabinet":
                case "desk":
                case "xray-scanner":
                case "metal-detector":
                case "tactile":
                case "floor-mark": cells = FloorDecorCells(m); return true;
                case "retail":
                case "shop":
                case "booth": {
                    var outCells = new List<StationPoint>(m.Width * m.Height);
                    for (int dx = 0; dx < m.Width; dx++) {
                        for (int dy = 0; dy < m.Height; dy++) {
                            StationBlockAxis.AxisStep(m.X, m.Y, m.Z, m.Axis, dx, dy, out int nx, out int ny);
                            outCells.Add(new StationPoint(nx, ny, m.Z));
                        }
                    }
                    cells = outCells.ToArray();
                    return true;
                }
                case "platform-edge": cells = EdgeCells(m); return true;
                case "billboard": cells = Run(m); return true;
                case "glass": cells = Run(m); return true;
                case "mirror": cells = Run(m); return true;
                case "door": cells = Run(m); return true;
                case "calligraphy": cells = Run(m); return true;
                case "monitor": cells = MonitorCells(m); return true;
                case "linemap": cells = Run(m); return true;
                case "shelf": cells = ShelfCells(m); return true;
                case "vending": cells = VendingCells(m); return true;
                case "checkout": cells = CheckoutCells(m); return true;
                case "bench": cells = Run(m); return true;
                case "parked-vehicle":
                case "parking-lot":
                case "parking-gate":
                case "busstop":
                case "roof":
                case "track": cells = TrackCells(m); return true;
                case "lift": cells = LiftFootprint(m); return true;
                case "stair": {
                    if (m.Config.Bool("block")) { cells = new[] { m.Point }; return true; }
                    if (!m.From.HasValue || !m.To.HasValue) {
                        unsupported = "stair has no saved endpoints";
                        return false;
                    }
                    if (m.Axis == 0) {
                        cells = new[] { m.From.Value, m.To.Value };
                    } else {
                        var f = m.From.Value; var t = m.To.Value;
                        StationBlockAxis.OrientedModuleCell(m.X, m.Y, m.Axis, (int)Math.Round(f.X), (int)Math.Round(f.Y), (int)Math.Round(f.Z), out int fx, out int fy);
                        StationBlockAxis.OrientedModuleCell(m.X, m.Y, m.Axis, (int)Math.Round(t.X), (int)Math.Round(t.Y), (int)Math.Round(t.Z), out int tx, out int ty);
                        cells = new[] { new StationPoint(fx, fy, f.Z), new StationPoint(tx, ty, t.Z) };
                    }
                    return true;
                }
                case "escalator":
                case "walkway": cells = EscalatorLandings(m); return true;
                default:
                    cells = new[] { m.Point };
                    return true;
            }
        }

        /// <summary>Every floor cell an exit head-house covers on its own level (port of <c>exitFootprintCells</c>).</summary>
        public static StationPoint[] ExitFootprint(StationModuleRecord m) {
            var b = ExitFloorBounds(m);
            var outCells = new List<StationPoint>();
            for (int x = (int)Math.Floor(b.X0); x < b.X1; x++)
                for (int y = (int)Math.Floor(b.Y0); y < b.Y1; y++)
                    outCells.Add(new StationPoint(x, y, m.Z));
            return outCells.ToArray();
        }

        /// <summary>The plan bounds an exit head-house lays floor over (world, half-open), ported from <c>exitFloorBounds</c>.</summary>
        public static StationBox ExitFloorBounds(StationModuleRecord m) {
            if (m.Config.Text("style") == "virtual") return new StationBox(m.X, m.Y, m.Z, m.X + 1, m.Y + 1, m.Z + 1);
            double cx = m.X + 0.5, cy = m.Y + 0.5;
            var span = ExitSpan(m);
            bool doorway = m.Config.Text("style") == "doorway";
            double lo = span.Centre - span.Half, hi = span.Centre + span.Half;
            var length = ExitLengthMetrics(m);
            double backY = doorway ? -0.5 : length.BackY;
            double frontY = doorway ? 0.5 : length.Back;
            double x0 = double.PositiveInfinity, y0 = double.PositiveInfinity;
            double x1 = double.NegativeInfinity, y1 = double.NegativeInfinity;
            var corners = new[] { new[] { lo, backY }, new[] { hi, backY }, new[] { lo, frontY }, new[] { hi, frontY } };
            foreach (var corner in corners) {
                ExitRotate(corner[0], corner[1], m.Rotation, out var wx, out var wy);
                x0 = Math.Min(x0, cx + wx); x1 = Math.Max(x1, cx + wx);
                y0 = Math.Min(y0, cy + wy); y1 = Math.Max(y1, cy + wy);
            }
            return new StationBox(x0, y0, m.Z, x1, y1, m.Z + 1);
        }

        /// <summary>The exit's street-opening cell — the graph node the crowd crosses (port of <c>exitDoorCell</c>).</summary>
        public static StationPoint ExitDoorCell(StationModuleRecord m) {
            var span = ExitSpan(m);
            var style = m.Config.Text("style");
            int doorY = style == "doorway" || style == "virtual" ? 0 : 2;
            ExitRotate(Math.Floor(span.Centre + .5), doorY, m.Rotation, out var dx, out var dy);
            return new StationPoint(m.X + (int)Math.Round(dx), m.Y + (int)Math.Round(dy), m.Z);
        }

        /// <summary>The bay span of an exit: centre and half-width, in metres (port of <c>exitSpan</c>).</summary>
        public readonly struct ExitSpanValue {
            public ExitSpanValue(double centre, double half) { Centre = centre; Half = half; }
            public double Centre { get; }
            public double Half { get; }
        }

        public static ExitSpanValue ExitSpan(StationModuleRecord m) => ExitSpan(m.Config);

        public static ExitSpanValue ExitSpan(ModuleConfig config) {
            int bays = ExitBays(config);
            int width = config.Int("width", 0);
            if (width >= 1 && width <= 8)
                return new ExitSpanValue((width < 3 ? width - 1 : bays - 1) / 2.0, width / 2.0);
            return new ExitSpanValue((bays - 1) / 2.0, (bays + 2) / 2.0);
        }

        /// <summary>`EXIT_W` (`sim/exits.ts`): the reference 4 m head-house width.</summary>
        public const double ExitReferenceWidth = 4.0;
        /// <summary>`EXIT_LENGTH_PIVOT` / `EXIT_DOOR_Y`: local y the length stretch pivots around.</summary>
        public const double ExitLengthPivot = 2.0;
        /// <summary>`EXIT_LENGTH_GROWTH`: added length per metre of width above the reference.</summary>
        public const double ExitLengthGrowth = 0.5;
        public const double ExitWellwayEdge = .24;
        public const double ExitWellwayWidth = 6;
        /// <summary>`EXIT_BACK + EXIT_REACH`: the authored span the growth rate is measured against.</summary>
        public const double ExitReferenceLength = 7.9;

        /// <summary>Port of `ExitLengthMetrics`: the authored length/stretch of a head-house.</summary>
        public readonly struct ExitLengthValue {
            public ExitLengthValue(double scale, double back, double backY, double glassY0, double glassY1,
                double reach, double streetEdge) {
                Scale = scale; Back = back; BackY = backY; GlassY0 = glassY0; GlassY1 = glassY1;
                Reach = reach; StreetEdge = streetEdge;
            }
            /// <summary>1 for the 3 m and 4 m houses, growing with width above 4 m.</summary>
            public double Scale { get; }
            /// <summary>Local y of the canopy's street edge.</summary>
            public double Back { get; }
            /// <summary>Local y of the back wall.</summary>
            public double BackY { get; }
            /// <summary>The glass side's mouth-most y.</summary>
            public double GlassY0 { get; }
            /// <summary>The glass side's street-most y.</summary>
            public double GlassY1 { get; }
            /// <summary>Local y of the canopy reach over the run (negative).</summary>
            public double Reach { get; }
            /// <summary>The cell-aligned street edge the floor plate stops at.</summary>
            public double StreetEdge { get; }
            /// <summary>The cell edge of the removed ground block at the mouth.</summary>
            public double MouthEdge => Math.Floor(BackY + 0.5) - 0.5;
        }

        public static ExitLengthValue ExitLengthMetrics(StationModuleRecord m) => ExitLengthMetrics(m.Config);

        public static ExitLengthValue ExitLengthMetrics(ModuleConfig config) {
            var span = ExitSpan(config);
            double extraWidth = Math.Max(0, span.Half * 2 - ExitReferenceWidth);
            double scale = 1 + extraWidth * ExitLengthGrowth / ExitReferenceLength;
            double Map(double y) => ExitLengthPivot + scale * (y - ExitLengthPivot);
            double streetCellEdge = Math.Ceiling(2.3 + 0.5) - 0.5;
            return new ExitLengthValue(scale, Map(2.3), Map(-5.5), Map(-5.5), Map(1.8),
                Map(-5.6), Map(streetCellEdge));
        }

        /// <summary>Port of <c>exitBays</c>: 1–6 are valid, anything else reads two.</summary>
        public static int ExitBays(StationModuleRecord m) => ExitBays(m.Config);

        static int ExitBays(ModuleConfig config) {
            var bays = (int)Math.Round(config.Number("bays", 2));
            return bays >= 1 && bays <= 6 ? bays : 2;
        }

        static void ExitRotate(double lx, double ly, int rot, out double x, out double y) {
            switch (NormRot(rot)) {
                case 1: x = -ly; y = lx; break;
                case 2: x = -lx; y = -ly; break;
                case 3: x = ly; y = -lx; break;
                default: x = lx; y = ly; break;
            }
        }

        // ------------------------------------------------------------- run cells

        /// <summary>The bed cells of a track/roof/busstop run (port of <c>trackCells</c>).</summary>
        public static StationPoint[] TrackCells(StationModuleRecord m) {
            if (m == null) return Array.Empty<StationPoint>();
            if (m.Diversion.HasValue || !StationBlockAxis.IsInteger(m.ExactRotation)) {
                var raw = new List<AxisGridTile>(Math.Max(1, m.Width) * Math.Max(1, m.Depth));
                StationBlockAxis.TrackCells(m.X, m.Y, m.Z, Math.Max(1, m.Width), Math.Max(1, m.Depth), m.EffectiveRotation,
                    m.RailOffsetX, m.RailOffsetY, m.Diversion, raw);
                var angled = new StationPoint[raw.Count];
                for (int i = 0; i < raw.Count; i++) angled[i] = new StationPoint(raw[i].X, raw[i].Y, raw[i].Z);
                return angled;
            }
            var outCells = new List<StationPoint>(m.Width * m.Depth);
            for (int i = 0; i < m.Width; i++) {
                for (int j = 0; j < m.Depth; j++) {
                    RotateLocal(m.Rotation, i, j, out var dx, out var dy);
                    StationBlockAxis.AxisStep(m.X, m.Y, m.Z, m.Axis, (int)Math.Round(dx), (int)Math.Round(dy), out int nx, out int ny);
                    outCells.Add(new StationPoint(nx, ny, m.Z));
                }
            }
            return outCells.ToArray();
        }

        /// <summary>The 2×2 or 3×3 plan of a lift shaft (port of <c>liftFootprintCells</c>).</summary>
        public static StationPoint[] LiftFootprint(StationModuleRecord m) {
            int size = LiftSize(m);
            var outCells = new List<StationPoint>(size * size);
            for (int x = 0; x < size; x++) {
                for (int y = 0; y < size; y++) {
                    StationBlockAxis.AxisStep(m.X, m.Y, m.Z, m.Axis, x, y, out int nx, out int ny);
                    outCells.Add(new StationPoint(nx, ny, m.Z));
                }
            }
            return outCells.ToArray();
        }

        /// <summary>Port of <c>liftSizeOf</c>: 3 for the large shaft, 2 otherwise.</summary>
        public static int LiftSize(StationModuleRecord m) {
            var size = (int)Math.Round(m.Config.Number("size", 2));
            return size == 3 ? 3 : 2;
        }

        /// <summary>Port of <c>escalatorWidthOf</c>.</summary>
        public static int EscalatorWidth(StationModuleRecord m) {
            var width = (int)Math.Round(m.Config.Number("width", 1));
            return width == 3 ? 3 : width == 2 ? 2 : 1;
        }

        /// <summary>
        /// The landing cells of an escalator/walkway run (port of
        /// <c>escalatorLandings</c>): one pair for a narrow run, one pair per extra
        /// lane shifted by the run's own centring offset.
        /// </summary>
        public static StationPoint[] EscalatorLandings(StationModuleRecord m) {
            if (!m.From.HasValue || !m.To.HasValue) return new[] { m.Point };
            var from = m.From.Value;
            var to = m.To.Value;
            StationPoint Orient(double lx, double ly, double lz) {
                if (m.Axis == 0) return new StationPoint(lx, ly, lz);
                StationBlockAxis.OrientedModuleCell(m.X, m.Y, m.Axis, (int)Math.Round(lx), (int)Math.Round(ly), (int)Math.Round(lz), out int ox, out int oy);
                return new StationPoint(ox, oy, lz);
            }
            int width = EscalatorWidth(m);
            if (width == 1) return new[] { Orient(from.X, from.Y, from.Z), Orient(to.X, to.Y, to.Z) };
            var run = EscalatorRun(m);
            double dx = 2.0 * (run.From.X - from.X) / (width - 1);
            double dy = 2.0 * (run.From.Y - from.Y) / (width - 1);
            var outCells = new List<StationPoint>(width * 2) { Orient(from.X, from.Y, from.Z), Orient(to.X, to.Y, to.Z) };
            for (int lane = 1; lane < width; lane++) {
                outCells.Add(Orient(from.X + dx * lane, from.Y + dy * lane, from.Z));
                outCells.Add(Orient(to.X + dx * lane, to.Y + dy * lane, to.Z));
            }
            return outCells.ToArray();
        }

        readonly struct RunValue {
            public RunValue(StationPoint from, StationPoint to) { From = from; To = to; }
            public StationPoint From { get; }
            public StationPoint To { get; }
        }

        /// <summary>Port of <c>escalatorRun</c>: the lane-1 endpoints shifted to the run's centre.</summary>
        static RunValue EscalatorRun(StationModuleRecord m) {
            var from = m.From.Value;
            var to = m.To.Value;
            bool lowerFirst = from.Z != to.Z ? from.Z < to.Z : from.X != to.X ? from.X < to.X : from.Y < to.Y;
            var lower = lowerFirst ? from : to;
            var upper = lowerFirst ? to : from;
            double len = Math.Sqrt(Math.Pow(upper.X - lower.X, 2) + Math.Pow(upper.Y - lower.Y, 2));
            double half = len > 0 ? (EscalatorWidth(m) - 1) * 0.5 / len : 0;
            double dx = (upper.Y - lower.Y) * half;
            double dy = -(upper.X - lower.X) * half;
            StationPoint Shift(StationPoint p) => new StationPoint(p.X + dx, p.Y + dy, p.Z);
            return new RunValue(Shift(from), Shift(to));
        }

        // ------------------------------------------------------- ground & support

        /// <summary>
        /// True when the street plane is open at <c>(x,y)</c>  a saved void at z=0, a
        /// ground-level rail bed, a run landing or an exit floor plate (port of
        /// <c>groundHoleAt</c>). The full ramp-corridor sweep is not ported here; a run
        /// **landing** is the conservative part of it a point query can answer without
        /// rebuilding the opening table, and the families that own the corridor use
        /// their own envelope.
        /// </summary>
        public static bool IsGroundHole(StationIndex index, int x, int y) {
            if (index == null) return false;
            var groundCell = index.GetCell(x, y, 0);
            if (groundCell != null && !groundCell.IsSolid) return true;
            var tracks = index.ModulesOfType("track");
            for (int i = 0; i < tracks.Count; i++) {
                var module = tracks[i];
                if (!TrackCutsGround(module)) continue;
                foreach (var cell in StationTunnelRules.Footprint(module))
                    if (cell.X == x && cell.Y == y) return true;
            }
            string[] runTypes = { "stair", "escalator", "walkway", "lift" };
            for (int t = 0; t < runTypes.Length; t++) {
                var runs = index.ModulesOfType(runTypes[t]);
                for (int i = 0; i < runs.Count; i++) {
                    var run = runs[i];
                    if (run == null) continue;
                    if (string.Equals(run.Type, "lift", StringComparison.Ordinal)) {
                        int lo = (int)Math.Round(Math.Min(run.From?.Z ?? run.Z, run.To?.Z ?? run.Z));
                        int hi = (int)Math.Round(Math.Max(run.From?.Z ?? run.Z, run.To?.Z ?? run.Z));
                        int size = LiftSize(run);
                        if (lo < 0 && hi > 0 && x >= run.X && x < run.X + size && y >= run.Y && y < run.Y + size)
                            return true;
                        continue;
                    }
                    foreach (var cell in Footprint(run))
                        if (cell.Z == 0 && cell.X == x && cell.Y == y) return true;
                }
            }
            var exits = index.ModulesOfType("exit");
            for (int i = 0; i < exits.Count; i++) {
                var module = exits[i];
                if (module.Z != 0) continue;
                var style = module.Config.Text("style");
                if (style == "doorway" || style == "virtual") continue;
                var box = ExitFloorBounds(module);
                if (x < box.X0 || x >= box.X1 || y < box.Y0 || y >= box.Y1) continue;
                if (IsExitOpeningCell(index, module, x, y)) return true;
            }
            return false;
        }

        /// <summary>
        /// Port of `exitOpeningCells`: the cells a head-house actually leaves open at
        /// grade. Only the span of the runs is cut, from one
        /// metre behind the runs to one metre short of the street; the concrete fills
        /// beside it sit on the pavement, so the block under them is not a hole.
        /// </summary>
        public static bool IsExitOpeningCell(IReadOnlyList<StationModuleRecord> modules, StationModuleRecord m, int x, int y) {
            if (!TryExitOpening(modules, m, 0, out double lo, out double hi, out double back, out double front)) return false;
            StationExitSnapping.ExitLocal(x - m.X, y - m.Y, m.Rotation, out double lx, out double ly);
            return lx > lo && lx < hi && ly > back && ly < front;
        }

        public static bool IsExitOpeningCell(StationIndex index, StationModuleRecord m, int x, int y) {
            if (!TryExitOpening(index, m, 0, out double lo, out double hi, out double back, out double front)) return false;
            StationExitSnapping.ExitLocal(x - m.X, y - m.Y, m.Rotation, out double lx, out double ly);
            return lx > lo && lx < hi && ly > back && ly < front;
        }

        public static IEnumerable<StationPoint> ExitOpeningCells(IReadOnlyList<StationModuleRecord> modules, StationModuleRecord exit, int groundZ) {
            if (!TryExitOpening(modules, exit, groundZ, out double lo, out double hi, out double back, out double front))
                yield break;
            var bounds = ExitFloorBounds(exit);
            for (int x = (int)Math.Floor(bounds.X0); x < bounds.X1; x++)
                for (int y = (int)Math.Floor(bounds.Y0); y < bounds.Y1; y++) {
                    StationExitSnapping.ExitLocal(x - exit.X, y - exit.Y, exit.Rotation, out double lx, out double ly);
                    if (lx > lo && lx < hi && ly > back && ly < front) yield return new StationPoint(x, y, exit.Z);
                }
        }

        static bool TryExitOpening(StationIndex index, StationModuleRecord m, int groundZ,
            out double lo, out double hi, out double back, out double front) {
            lo = hi = back = front = 0;
            if (index == null || m == null || m.Z != groundZ) return false;
            var style = m.Config.Text("style");
            if (style == "doorway" || style == "virtual") return false;
            var length = ExitLengthMetrics(m);
            double wellLo = double.PositiveInfinity, wellHi = double.NegativeInfinity;
            bool any = false;
            var box = ExitFloorBounds(m);
            ScanExitOpeningRuns(index.ModulesOfType("escalator"), m, box, ref wellLo, ref wellHi, ref any);
            ScanExitOpeningRuns(index.ModulesOfType("stair"), m, box, ref wellLo, ref wellHi, ref any);
            if (!any) return false;
            lo = wellLo;
            hi = wellHi;
            back = length.BackY + 1;
            front = length.StreetEdge - 1;
            return true;
        }

        static void ScanExitOpeningRuns(IReadOnlyList<StationModuleRecord> runs, StationModuleRecord m, in StationBox box,
            ref double wellLo, ref double wellHi, ref bool any) {
            if (runs == null) return;
            for (int i = 0; i < runs.Count; i++) {
                var run = runs[i];
                if (!StationExitSnapping.TryRunTop(run, out var top) || Math.Abs(top.Z - m.Z) > 1e-9) continue;
                if (!(top.X + 1 > box.X0 && top.X < box.X1 && top.Y + 1 > box.Y0 && top.Y < box.Y1)) continue;
                StationExitSnapping.ExitLocal(top.X - m.X, top.Y - m.Y, m.Rotation, out double lx, out _);
                double half = Math.Max(.5, StationRampRules.CorridorHalf(run));
                wellLo = Math.Min(wellLo, lx - half);
                wellHi = Math.Max(wellHi, lx + half);
                any = true;
            }
        }

        static bool TryExitOpening(IReadOnlyList<StationModuleRecord> modules, StationModuleRecord m, int groundZ,
            out double lo, out double hi, out double back, out double front) {
            lo = hi = back = front = 0;
            if (modules == null || m == null || m.Z != groundZ) return false;
            var style = m.Config.Text("style");
            if (style == "doorway" || style == "virtual") return false;
            var length = ExitLengthMetrics(m);
            double wellLo = double.PositiveInfinity, wellHi = double.NegativeInfinity;
            bool any = false;
            var box = ExitFloorBounds(m);
            ScanExitOpeningRuns(modules, m, box, ref wellLo, ref wellHi, ref any);
            if (!any) return false;
            lo = wellLo;
            hi = wellHi;
            back = length.BackY + 1;
            front = length.StreetEdge - 1;
            return true;
        }

        /// <summary>Any non-tunnel track at grade or 1 m recesses its bed into the street course, so it cuts ground.</summary>
        public static bool TrackCutsGround(StationModuleRecord track, int groundZ = 0) =>
            StationTunnelRules.IsRound(track.Config)
                ? track.Z + StationTunnelRules.Bottom <= groundZ && track.Z + StationTunnelRules.Top > groundZ
                : (!track.Config.Bool("tunnel") || StationTunnelRules.Lining(track.Config.Text("tunnelLining")) == "none") &&
                    (track.Z == groundZ || track.Z == groundZ + 1);

        /// <summary>
        /// True when a 自动步道's whole run lies on floor: the belt is a surface over solid
        /// ground, so every cell between its two landings must be solid (the street at grade
        /// counts, a dug hole does not). Port of `escalatorBasesSolid`'s walkway half.
        /// </summary>
        public static bool WalkwayFloorOk(StationModuleRecord m, StationIndex index) {
            if (m == null || index == null || !m.From.HasValue || !m.To.HasValue) return false;
            int x0 = (int)Math.Round(m.From.Value.X), y0 = (int)Math.Round(m.From.Value.Y);
            int x1 = (int)Math.Round(m.To.Value.X), y1 = (int)Math.Round(m.To.Value.Y);
            int z = m.Z;
            int dx = Math.Sign(x1 - x0), dy = Math.Sign(y1 - y0);
            int x = x0, y = y0;
            var planIdx = index.PlanIndex;
            for (int guard = 0; guard <= Math.Abs(x1 - x0) + Math.Abs(y1 - y0) + 1; guard++) {
                int cx = x, cy = y;
                if (m.Axis != 0) {
                    StationBlockAxis.OrientedModuleCell(m.X, m.Y, m.Axis, x, y, z, out cx, out cy);
                }
                bool ok = IsSolidAt(index, cx, cy, z);
                if (!ok && (m.Axis != 0 || (planIdx != null && planIdx.HasPlans))) {
                    double wx, wy;
                    if (m.Axis != 0) {
                        StationBlockAxis.OrientedCellCenter(cx, cy, m.Axis, out wx, out wy);
                    } else {
                        wx = cx + 0.5 + m.RailOffsetX;
                        wy = cy + 0.5 + m.RailOffsetY;
                    }
                    if (planIdx != null && planIdx.HasPlans && planIdx.EntryAt(wx, wy, z, 1e-4) != null) {
                        ok = true;
                    } else {
                        int fx = (int)Math.Floor(wx), fy = (int)Math.Floor(wy);
                        if (planIdx == null || !planIdx.HasPlanAt(fx, fy, z)) ok = IsSolidAt(index, fx, fy, z);
                    }
                }
                if (!ok) return false;
                if (x == x1 && y == y1) return true;
                x += dx;
                y += dy;
            }
            return true;
        }

        static readonly ConditionalWeakTable<StationIndex, Dictionary<StationCellKey, double>> FlatRoofFloorCache =
            new ConditionalWeakTable<StationIndex, Dictionary<StationCellKey, double>>();

        /// <summary>Floor-support level Z for equipment standing on top of a flat thin roof.</summary>
        public static int FlatRoofFloorZ(StationModuleRecord roof) {
            if (roof == null) return 0;
            string snap = roof.Config.Text("plateSnap");
            if (string.Equals(snap, "upper", StringComparison.Ordinal)) return roof.Z;
            if (string.Equals(snap, "lower", StringComparison.Ordinal)) return roof.Z - 1;
            return roof.Z + 5;
        }

        /// <summary>Floor-support level Z for a raw <see cref="ModuleFacts"/> flat thin roof.</summary>
        public static int FlatRoofFloorZ(ModuleFacts roof) {
            if (roof == null) return 0;
            string snap = roof.Config.Text("plateSnap");
            if (string.Equals(snap, "upper", StringComparison.Ordinal)) return roof.Z;
            if (string.Equals(snap, "lower", StringComparison.Ordinal)) return roof.Z - 1;
            return roof.Z + 5;
        }

        static Dictionary<StationCellKey, double> FlatRoofFloorMap(StationIndex index) {
            if (index == null) return null;
            if (FlatRoofFloorCache.TryGetValue(index, out var cached)) return cached;
            var roofs = index.ModulesOfType("roof");
            var map = new Dictionary<StationCellKey, double>();
            for (int i = 0; i < roofs.Count; i++) {
                var m = roofs[i];
                if (m == null || StationRoofRules.IsVariant(m.Config.Text("variant"))) continue;
                int fz = FlatRoofFloorZ(m);
                double lift = string.Equals(m.Config.Text("plateSnap"), "upper", StringComparison.Ordinal) ? 0.0 : 0.25;
                if (m.Width <= 1 && m.Depth <= 1 && m.Axis == 0 && !m.HasRailOffset) {
                    var key = new StationCellKey(m.X, m.Y, fz);
                    if (!map.TryGetValue(key, out var prev) || lift > prev) map[key] = lift;
                } else {
                    foreach (var pt in StationRoofRules.RoofCells(m)) {
                        var key = new StationCellKey(pt.X, pt.Y, fz);
                        if (!map.TryGetValue(key, out var prev) || lift > prev) map[key] = lift;
                    }
                }
            }
            FlatRoofFloorCache.Add(index, map);
            return map;
        }

        /// <summary>Vertical lift (<c>0</c> for upper, <c>0.25</c> for lower/default) if a flat thin roof supports <c>(x, y, z)</c>, else <c>-1</c>.</summary>
        public static double FlatRoofFloorLift(StationIndex index, int x, int y, int z) {
            var map = FlatRoofFloorMap(index);
            if (map == null || map.Count == 0) return -1.0;
            return map.TryGetValue(new StationCellKey(x, y, z), out var lift) ? lift : -1.0;
        }

        /// <summary>True when a flat thin roof provides floor support for a piece anchored at <c>(x, y, z)</c>.</summary>
        public static bool IsFlatRoofFloorAt(StationIndex index, int x, int y, int z) =>
            FlatRoofFloorLift(index, x, y, z) >= 0.0;

        /// <summary>True when an exit head-house lays floor over the cell at its own level.</summary>
        public static bool IsExitFloorAt(StationIndex index, int x, int y, int z) {
            if (index == null) return false;
            foreach (var module in index.ModulesOfType("exit")) {
                if (module.Z != z) continue;
                var style = module.Config.Text("style");
                if (style == "doorway" || style == "virtual") continue;
                foreach (var cell in ExitFootprint(module))
                    if (cell.X == x && cell.Y == y) return true;
            }
            return false;
        }

        /// <summary>True when a block stands at the coordinate: an authored solid or the virtual street (port of <c>solidAt</c>).</summary>
        public static bool IsSolidAt(StationIndex index, int x, int y, int z) {
            if (index == null) return false;
            var cell = index.GetCell(x, y, z);
            if (cell != null) return cell.IsSolid;
            return z == 0 && !IsGroundHole(index, x, y);
        }

        /// <summary>
        /// Do all the floor cells a module stands on have support? Port of
        /// <c>moduleFloorOk</c> for the supported footprints: authored solid, exit floor
        /// or the street plane. A run is checked at its landings (not the corridor between
        /// them), and a walkway at its covered cells  the same rule as the source's
        /// footprint list.
        /// </summary>
        /// <summary>True when <paramref name="module"/> is a floor-standing 玻璃幕墙 (not wall cladding).</summary>
        public static bool IsFloorCurtain(StationModuleRecord module) =>
            module != null && string.Equals(module.Type, "glass", StringComparison.Ordinal) &&
            GlassStandsOnFloor(module.Config);

        /// <summary>True when a floor-standing 玻璃幕墙 may stack directly on top of <paramref name="module"/> (another curtain wall or a standing door).</summary>
        public static bool IsCurtainStackHost(StationModuleRecord module) =>
            IsFloorCurtain(module) || (module != null && string.Equals(module.Type, "door", StringComparison.Ordinal));

        /// <summary>Elevation <c>z</c> at which a floor-standing 玻璃幕墙 rests directly on top of <paramref name="host"/>.</summary>
        public static int CurtainStackHostTopZ(StationModuleRecord host) {
            if (host == null) return 0;
            if (string.Equals(host.Type, "door", StringComparison.Ordinal))
                return host.Z + DoorHeightCells(host.Config);
            return host.Z + GlassSpec(host.Config).H;
        }

        /// <summary>Run width in cells of a curtain stack host (floor-standing curtain or standing door).</summary>
        public static int CurtainStackHostWidth(StationModuleRecord host) {
            if (host == null) return 1;
            if (host.Width > 0) return host.Width;
            if (string.Equals(host.Type, "door", StringComparison.Ordinal))
                return host.Config != null && host.Config.Text("variant").EndsWith("-2", StringComparison.Ordinal) ? 2 : 1;
            return Math.Max(1, GlassSpec(host.Config).W);
        }

        /// <summary>
        /// The run cell of a curtain stack <paramref name="host"/> (floor-standing curtain or door) closest
        /// to world <paramref name="point"/>, projected onto <paramref name="host"/>'s local run axis so
        /// hits right on the exterior leading edge never round into the neighbouring tile.
        /// </summary>
        public static void CurtainStackCell(StationModuleRecord host, StationPoint? point, out int cellX, out int cellY) {
            int run = Math.Max(1, CurtainStackHostWidth(host));
            int idx = 0;
            if (point.HasValue && run > 1) {
                StationBlockAxis.RotateLocal(-host.EffectiveRotation,
                    point.Value.X - (host.X + 0.5 + host.RailOffsetX),
                    point.Value.Y - (host.Y + 0.5 + host.RailOffsetY),
                    out var along, out _);
                idx = Math.Max(0, Math.Min(run - 1, (int)Math.Round(along)));
            }
            RotateLocal(host.Rotation, idx, 0, out var dx, out var dy);
            StationBlockAxis.AxisStep(host.X, host.Y, host.Z, host.Axis, (int)Math.Round(dx), (int)Math.Round(dy), out cellX, out cellY);
        }

        /// <summary>
        /// Effective tile alignment (<c>"edge"</c> / <c>"center"</c> / <c>"front"</c>) of a
        /// floor-standing curtain or standing door module.
        /// </summary>
        public static string CurtainStackAlignOf(StationModuleRecord module) {
            if (module == null) return Metro.Sim.StationModuleAlign.Edge;
            return Metro.Sim.StationModuleAlign.EffectiveAlign(
                module.Type, module.Config.Text("variant"), module.Config.Text("mount"),
                module.Config.Text("style"), module.Config.Has("curtainHeight"), module.Config.Text("align"));
        }

        /// <summary>
        /// Alignment a floor-standing 玻璃幕墙 needs at <paramref name="targetRot"/> to sit on the
        /// exact same physical tile line as a coplanar lower host at (<paramref name="hostRot"/>, <paramref name="hostAlign"/>).
        /// </summary>
        public static string CurtainStackAlignForRot(int hostRot, string hostAlign, int targetRot) {
            string normalized = Metro.Sim.StationModuleAlign.Normalize(hostAlign) ?? Metro.Sim.StationModuleAlign.Edge;
            if (NormRot(targetRot) == NormRot(hostRot)) return normalized;
            if (string.Equals(normalized, Metro.Sim.StationModuleAlign.Center, StringComparison.Ordinal))
                return Metro.Sim.StationModuleAlign.Center;
            return string.Equals(normalized, Metro.Sim.StationModuleAlign.Front, StringComparison.Ordinal)
                ? Metro.Sim.StationModuleAlign.Edge
                : Metro.Sim.StationModuleAlign.Front;
        }

        /// <summary>
        /// True when (<paramref name="rot"/>, <paramref name="align"/>) sits on the exact same
        /// physical tile line as (<paramref name="hostRot"/>, <paramref name="hostAlign"/>).
        /// </summary>
        public static bool CurtainStackLineMatches(int hostRot, string hostAlign, int rot, string align) {
            int hRot = NormRot(hostRot);
            int tRot = NormRot(rot);
            if (hRot % 2 != tRot % 2) return false;
            string normalizedAlign = Metro.Sim.StationModuleAlign.Normalize(align) ?? Metro.Sim.StationModuleAlign.Edge;
            return string.Equals(normalizedAlign, CurtainStackAlignForRot(hRot, hostAlign, tRot), StringComparison.Ordinal);
        }

        /// <summary>
        /// True when a floor-standing curtain cell (<paramref name="bx"/>, <paramref name="by"/>)
        /// at elevation <paramref name="z"/>, facing <paramref name="rot"/>, and tile alignment
        /// <paramref name="align"/> rests directly on top of a coplanar lower floor-standing
        /// curtain wall or standing door whose top meets <paramref name="z"/>.
        /// </summary>
        public static bool CurtainStackSupportedCell(StationIndex index, int bx, int by, int z, int rot,
            string excludeId = null, string align = null, int axis = 0) {
            if (index == null) return false;
            int wantRot = NormRot(rot);
            string wantAlign = Metro.Sim.StationModuleAlign.Normalize(align) ?? Metro.Sim.StationModuleAlign.Edge;
            bool SupportedByList(IReadOnlyList<StationModuleRecord> list) {
                for (int i = 0; i < list.Count; i++) {
                    var other = list[i];
                    if (!IsCurtainStackHost(other)) continue;
                    if (!string.IsNullOrEmpty(excludeId) && string.Equals(other.Id, excludeId, StringComparison.Ordinal)) continue;
                    if (other.Axis != axis) continue;
                    if (!CurtainStackLineMatches(other.Rotation, CurtainStackAlignOf(other), wantRot, wantAlign)) continue;
                    if (CurtainStackHostTopZ(other) != z) continue;
                    int run = Math.Max(1, CurtainStackHostWidth(other));
                    for (int j = 0; j < run; j++) {
                        RotateLocal(other.Rotation, j, 0, out var dx, out var dy);
                        StationBlockAxis.AxisStep(other.X, other.Y, other.Z, other.Axis, (int)Math.Round(dx), (int)Math.Round(dy), out int nx, out int ny);
                        if (nx == bx && ny == by) return true;
                    }
                }
                return false;
            }
            return SupportedByList(index.ModulesOfType("glass")) || SupportedByList(index.ModulesOfType("door"));
        }

        public static bool ModuleFloorOk(StationModuleRecord module, StationIndex index) {
            if (module == null || index == null) return false;
            var footprint = module.Type == "hanger"
                ? (string.Equals(module.Config.Text("mount"), "post", StringComparison.Ordinal)
                    ? new[] { StationHangerRules.PostCell(module) }
                    : Array.Empty<StationPoint>())
                : module.Type == "roof"
                    ? new[] { module.Point }
                    : module.Type == "stair" && !module.Config.Bool("block")
                        ? new[] { module.Point }
                        : Footprint(module);
            bool floorCurtain = IsFloorCurtain(module);
            string curtainAlign = floorCurtain ? CurtainStackAlignOf(module) : null;
            var planIdx = index.PlanIndex;
            bool WorldFloorAt(double wx, double wy) {
                if (planIdx != null && planIdx.HasPlans && planIdx.EntryAt(wx, wy, module.Z, 1e-4) != null)
                    return true;
                int fx = (int)Math.Floor(wx), fy = (int)Math.Floor(wy);
                if (planIdx != null && planIdx.HasPlanAt(fx, fy, module.Z)) return false;
                return IsSolidAt(index, fx, fy, module.Z) ||
                       IsExitFloorAt(index, fx, fy, module.Z) ||
                       IsFlatRoofFloorAt(index, fx, fy, module.Z) ||
                       (module.Z == 0 && !IsGroundHole(index, fx, fy));
            }
            bool FloorAt(StationPoint cell) {
                int x = (int)Math.Round(cell.X), y = (int)Math.Round(cell.Y);
                if (module.Axis != 0 || (planIdx != null && planIdx.HasPlans)) {
                    double wx, wy;
                    if (module.Axis != 0) {
                        StationBlockAxis.OrientedCellCenter(x, y, module.Axis, out wx, out wy);
                    } else {
                        wx = x + 0.5 + module.RailOffsetX;
                        wy = y + 0.5 + module.RailOffsetY;
                    }
                    if (WorldFloorAt(wx, wy)) return true;
                }
                return IsSolidAt(index, x, y, module.Z) ||
                       IsExitFloorAt(index, x, y, module.Z) ||
                       IsFlatRoofFloorAt(index, x, y, module.Z) ||
                       (module.Z == 0 && !IsGroundHole(index, x, y)) ||
                       (floorCurtain && CurtainStackSupportedCell(index, x, y, module.Z, module.Rotation, module.Id, curtainAlign, module.Axis));
            }
            if (StationExitSnapping.IsHeadHouse(module))
                return FloorAt(module.Point) || FloorAt(ExitDoorCell(module));
            foreach (var cell in footprint) {
                if (!FloorAt(cell)) return false;
            }
            return true;
        }

        // ---------------------------------------------------------- floor decor

        /// <summary>The floor-decor footprint (port of <c>floorDecorCells</c>).</summary>
        public static StationPoint[] FloorDecorCells(StationModuleRecord m) {
            if (m.Type == "floor-mark") {
                var b = FloorDecorBounds(m);
                var outCells = new List<StationPoint>();
                for (int x = (int)Math.Floor(b.X0 + 1e-6); x < (int)Math.Ceiling(b.X1 - 1e-6); x++)
                    for (int y = (int)Math.Floor(b.Y0 + 1e-6); y < (int)Math.Ceiling(b.Y1 - 1e-6); y++)
                        outCells.Add(new StationPoint(x, y, m.Z));
                return outCells.ToArray();
            }
            var spec = FloorDecorSpec(m);
            int axis = m.EffectiveAxisDegrees;
            if (axis != 0) {
                if (spec.W == 1 && Math.Abs(spec.D - 1.0) < 1e-9) return new[] { new StationPoint(m.X, m.Y, m.Z) };
                var angled = new List<StationPoint>();
                StationBlockAxis.AngledCells(m.X, m.Y, m.EffectiveRotation, m.RailOffsetX, m.RailOffsetY, spec.W, (int)Math.Ceiling(spec.D),
                    (cx, cy) => angled.Add(new StationPoint(cx, cy, m.Z)));
                return angled.Count > 0 ? angled.ToArray() : new[] { new StationPoint(m.X, m.Y, m.Z) };
            }
            var cells = new List<StationPoint>();
            for (int x = 0; x < spec.W; x++) {
                for (int y = 0; y < spec.D; y++) {
                    RotateLocal(m.Rotation, x, y, out var dx, out var dy);
                    cells.Add(new StationPoint(m.X + (int)Math.Round(dx), m.Y + (int)Math.Round(dy), m.Z));
                }
            }
            return cells.ToArray();
        }

        /// <summary>
        /// Exact vinyl bounds (port of <c>floorDecorBounds</c>), including its
        /// sub-cell screen-door alignment. Elevation is the cell's top surface.
        /// </summary>
        public static StationBox FloorDecorBounds(StationModuleRecord m) {
            var spec = FloorDecorSpec(m);
            double cy = (Math.Ceiling((double)spec.D) - 1) / 2;
            double ox = m.OffsetX, oy = m.OffsetY;
            double rx = m.RailOffsetX, ry = m.RailOffsetY;
            double rot = m.EffectiveRotation;
            double minX = double.PositiveInfinity, minY = double.PositiveInfinity;
            double maxX = double.NegativeInfinity, maxY = double.NegativeInfinity;
            foreach (var cornerX in new[] { -spec.W / 2.0, spec.W / 2.0 }) {
                foreach (var cornerY in new[] { -spec.D / 2, spec.D / 2 }) {
                    StationBlockAxis.RotateLocal(rot, cornerX + (spec.W - 1) / 2.0, cornerY + cy, out var wx, out var wy);
                    minX = Math.Min(minX, wx); maxX = Math.Max(maxX, wx);
                    minY = Math.Min(minY, wy); maxY = Math.Max(maxY, wy);
                }
            }
            return new StationBox(m.X + 0.5 + rx + ox + minX, m.Y + 0.5 + ry + oy + minY, m.Z + 1,
                m.X + 0.5 + rx + ox + maxX, m.Y + 0.5 + ry + oy + maxY, m.Z + 1 + spec.H);
        }

        public const double CompactAcGroundHeight = 0.66;
        public const double CompactAcWallWidth = 0.94;
        public const double CompactAcWallDepth = 0.44;
        public const double CompactAcWallBottom = 0.06;
        public const double CompactAcWallTop = 0.94;

        public static bool IsCompactAcUnit(ModuleConfig config) =>
            config != null && string.Equals(config.Text("variant"), "compact", StringComparison.Ordinal);

        public static bool IsWallAcUnit(string type, ModuleConfig config) =>
            string.Equals(type, "ac-unit", StringComparison.Ordinal) &&
            IsCompactAcUnit(config) &&
            string.Equals(config.Text("mount"), "wall", StringComparison.Ordinal);

        public static string AcUnitPaletteId(ModuleConfig config) =>
            IsCompactAcUnit(config) ? "ac-unit-compact" : "ac-unit";

        // Mirror game/src/sim/buildings.ts for placement, collision and surface lift.
        static readonly Dictionary<string, (int W, int D, int H)> Buildings = new(StringComparer.Ordinal) {
            ["short"] = (24, 18, 20), ["tall"] = (27, 25, 45),
            ["village"] = (8, 11, 14), ["apartments"] = (36, 14, 25),
            ["residence"] = (24, 21, 68), ["qilou"] = (12, 16, 14),
            ["store"] = (9, 10, 5), ["shopfront"] = (14, 12, 9),
            ["mall"] = (44, 32, 23), ["office"] = (30, 28, 96),
        };

        public static bool IsBuildingVariant(string variant) => variant != null && Buildings.ContainsKey(variant);
        public static (int W, int D, int H) BuildingSpec(string variant) =>
            Buildings.TryGetValue(variant ?? "", out var spec) ? spec : Buildings["short"];

        /// <summary>Port of <c>floorDecorSpec</c>.</summary>
        public static (int W, double D, double H) FloorDecorSpec(StationModuleRecord m) {
            var variant = m.Config.Text("variant");
            switch (m.Type) {
                case "court": return variant == "divider" ? (2, 1, 1) : (14, 7, variant == "badminton" ? 1.6 : 0.97);
                case "building": return BuildingSpec(variant);
                case "ac-unit": return IsCompactAcUnit(m.Config) ? (1, 1, CompactAcGroundHeight) : (3, 2, 2.7);
                case "electrical-cabinet": return (3, 1, 2.2);
                case "desk": return variant == "screening" ? (3, 1, 1.2) : (1, 1, DeskHeight);
                case "xray-scanner": return (3, 1, 1.62);
                case "metal-detector": return (1, 1, 2.32);
                case "tactile": return (1, 1, 0.012);
                case "floor-mark": return variant == "direction" ? (1, 2, 0.006) : (3, variant == "waiting" ? 1.5 : 0.25, 0.006);
                default: return (1, 1, 0.012);
            }
        }

        // ---------------------------------------------------------------- small

        static StationPoint[] MonitorCells(StationModuleRecord m) {
            int count = m.Config.Text("mount") == "wall" ? 3 : 1;
            var cells = new List<StationPoint>(count);
            for (int i = 0; i < count; i++) {
                RotateLocal(m.Rotation, i, 0, out var dx, out var dy);
                StationBlockAxis.AxisStep(m.X, m.Y, m.Z, m.Axis, (int)Math.Round(dx), (int)Math.Round(dy), out int nx, out int ny);
                cells.Add(new StationPoint(nx, ny, m.Z));
            }
            return cells.ToArray();
        }

        public static string VendingPaletteId(ModuleConfig cfg) => cfg.Text("variant") switch {
            "wide" => "vending-wide",
            "atm" => "atm",
            _ => "vending",
        };

        static StationPoint[] VendingCells(StationModuleRecord m) {
            if (m.Config.Text("variant") != "wide") return new[] { m.Point };
            RotateLocal(m.Rotation, 1, 0, out double dx, out double dy);
            StationBlockAxis.AxisStep(m.X, m.Y, m.Z, m.Axis, (int)Math.Round(dx), (int)Math.Round(dy), out int nx, out int ny);
            return new[] { m.Point, new StationPoint(nx, ny, m.Z) };
        }

        static StationPoint[] ShelfCells(StationModuleRecord m) {
            var variant = m.Config.Text("variant");
            int width = variant == "books" || variant == "bags" || variant == "cafe-backbar-2" ? 2
                : variant == "cafe-backbar-4" ? 4 : 1;
            var cells = new List<StationPoint>(width);
            for (int i = 0; i < width; i++) {
                RotateLocal(m.Rotation, i, 0, out var dx, out var dy);
                StationBlockAxis.AxisStep(m.X, m.Y, m.Z, m.Axis, (int)Math.Round(dx), (int)Math.Round(dy), out int nx, out int ny);
                cells.Add(new StationPoint(nx, ny, m.Z));
            }
            return cells.ToArray();
        }

        public static int CounterLength(int width) => width >= 1 && width <= 4 ? width : 1;

        static StationPoint[] CheckoutCells(StationModuleRecord m) {
            // `counterCells` reads the module's own saved run length, not a cfg field.
            int length = CounterLength(m.Width);
            var cells = new List<StationPoint>(length);
            for (int i = 0; i < length; i++) {
                RotateLocal(m.Rotation, i, 0, out var dx, out var dy);
                StationBlockAxis.AxisStep(m.X, m.Y, m.Z, m.Axis, (int)Math.Round(dx), (int)Math.Round(dy), out int nx, out int ny);
                cells.Add(new StationPoint(nx, ny, m.Z));
            }
            return cells.ToArray();
        }

        static int ExtinguisherCells(StationModuleRecord m) {
            var variant = m.Config.Text("variant");
            return variant == "glass" ? 2 : 1;
        }

        static StationPoint[] ExtinguisherRun(StationModuleRecord m) {
            int count = ExtinguisherCells(m);
            var outCells = new List<StationPoint>(count);
            for (int i = 0; i < count; i++) {
                RotateLocal(m.Rotation, i, 0, out var dx, out var dy);
                StationBlockAxis.AxisStep(m.X, m.Y, m.Z, m.Axis, (int)Math.Round(dx), (int)Math.Round(dy), out int nx, out int ny);
                outCells.Add(new StationPoint(nx, ny, m.Z));
            }
            return outCells.ToArray();
        }

        // ---------------------------------------------------------------- mount

        /// <summary>Port of <c>isWallMounted</c>: is the piece bolted flat to a wall?</summary>
        public static bool IsWallMounted(StationModuleRecord m) {
            switch (m.Type) {
                case "light": return IsWallLight(m.Type, m.Config);
                case "exit-light": return IsWallExitLight(m.Type, m.Config);
                case "ac-unit": return IsWallAcUnit(m.Type, m.Config);
                case "tunnel-fixture": return m.Config.Text("variant") != "floor-conduit";
                case "monitor": return m.Config.Text("mount") == "wall";
                case "tvm": return IsWallRecharge(m.Config);
                case "exit": return m.Config.Text("style") == "doorway";
                case "sign": return m.Config.Text("mount") is "wall" or "bracket";
                case "glass": return !GlassStandsOnFloor(m);
                case "linemap": return m.Config.Text("mount") != "stand";
                case "billboard":
                case "calligraphy":
                case "mirror":
                case "urinal": return true;
                default: return false;
            }
        }

        public static bool IsWallRecharge(ModuleConfig config) => config.Text("variant") == "recharge-wall";

        /// <summary>
        /// Wall-mounted fixtures compact enough (&lt;= 0.5 m wide) to mount on narrow 0.5 m faces
        /// (thin wall corners and the side/end faces of thin walls) as well as thick pillars.
        /// </summary>
        public static bool AllowsNarrowWallFace(StationModuleRecord m) {
            if (m == null) return false;
            if (m.Type == "light") return IsWallLight(m.Type, m.Config);
            if (m.Type == "exit-light") return IsWallExitLight(m.Type, m.Config);
            if (m.Type == "tunnel-fixture") return m.Config.Text("variant") == "junction-box";
            if (m.Type == "sign") return m.Config.Text("mount") == "bracket";
            return false;
        }

        public static bool TryWallFaceSpec(StationModuleRecord m, out StationBracketFaces.WallFaceSpec spec) {
            spec = default;
            if (m == null || !IsWallMounted(m)) return false;
            const double WallPanelDepth = 0.25;
            double z0 = m.ExactZ + 1;
            bool narrowAllowed = AllowsNarrowWallFace(m);
            switch (m.Type) {
                case "light": {
                    bool spot = m.Config.Text("variant") == "spot";
                    spec = new StationBracketFaces.WallFaceSpec(0.16, spot ? 0.44 : 0.28, z0 + 0.24, z0 + 0.76, 0, narrowAllowed);
                    return true;
                }
                case "exit-light": {
                    double halfH = ExitLightWallHeight * 0.5;
                    spec = new StationBracketFaces.WallFaceSpec(
                        ExitLightWallWidth * 0.5, ExitLightWallDepth + 0.02,
                        z0 + ExitLightWallCenterZ - halfH, z0 + ExitLightWallCenterZ + halfH,
                        0, narrowAllowed);
                    return true;
                }
                case "ac-unit":
                    spec = new StationBracketFaces.WallFaceSpec(
                        CompactAcWallWidth * 0.5, CompactAcWallDepth,
                        z0 + CompactAcWallBottom, z0 + CompactAcWallTop,
                        0, narrowAllowed);
                    return true;
                case "tunnel-fixture": {
                    var size = StationTunnelRules.FixtureSize(m.Config.Text("variant"));
                    spec = new StationBracketFaces.WallFaceSpec(size.W * 0.5, size.D, z0, z0 + size.H, 0, narrowAllowed);
                    return true;
                }
                case "urinal":
                    spec = new StationBracketFaces.WallFaceSpec(0.30, 0.46, z0 + 0.27, z0 + 1.72, 0, narrowAllowed);
                    return true;
                case "tvm":
                    spec = new StationBracketFaces.WallFaceSpec(0.68 * 0.5, 0.25, z0 + 0.75, z0 + 1.70, 0, narrowAllowed);
                    return true;
                case "monitor": {
                    int w = m.Width > 0 ? m.Width : 3;
                    spec = new StationBracketFaces.WallFaceSpec(w * 0.5, WallPanelDepth, z0 + 0.5, z0 + 2.5, w, narrowAllowed);
                    return true;
                }
                case "billboard": {
                    var bspec = BillboardSpec(m);
                    double pz = z0 + bspec.PanelZ;
                    double half = bspec.PanelH * 0.5 + (bspec.TotalHeight > 0 ? 0.12 : 0.14);
                    int w = Math.Max(1, m.Width);
                    spec = new StationBracketFaces.WallFaceSpec(w * 0.5, WallPanelDepth, pz - half, pz + half, w, narrowAllowed);
                    return true;
                }
                case "glass": {
                    var gspec = GlassSpec(m);
                    int w = Math.Max(1, m.Width);
                    spec = new StationBracketFaces.WallFaceSpec(w * 0.5, WallPanelDepth, z0, z0 + gspec.H, w, narrowAllowed);
                    return true;
                }
                case "mirror": {
                    int w = Math.Max(1, m.Width);
                    spec = new StationBracketFaces.WallFaceSpec(w * 0.5, WallPanelDepth, z0, z0 + MirrorHeight(m.Config), w, narrowAllowed);
                    return true;
                }
                case "calligraphy": {
                    if (m.PanelHeight <= 0) return false;
                    double bottom = CalligraphyBottom(m.Config.Text("axis"));
                    int w = Math.Max(1, m.Width);
                    spec = new StationBracketFaces.WallFaceSpec(w * 0.5, WallPanelDepth, z0 + bottom, z0 + bottom + m.PanelHeight, w, narrowAllowed);
                    return true;
                }
                case "linemap": {
                    const double panelH = 1.8, pad = 0.05;
                    int w = Math.Max(1, m.Width);
                    spec = new StationBracketFaces.WallFaceSpec(w * 0.5, WallPanelDepth, z0 + 1.06 - pad, z0 + 1.06 + panelH + pad, w, narrowAllowed);
                    return true;
                }
                case "sign": {
                    if (m.Config.Text("mount") == "bracket") return false;
                    const double half = 0.2, standOff = 0.003, panelZ = 1.65;
                    double width = SignBoardWidth(m.Config);
                    int widthCells = string.Equals(
                        Metro.Sim.StationModuleAlign.EffectiveSpan(m.Type, m.Config.Text("mount"), m.Config.Text("spanAlign")),
                        Metro.Sim.StationModuleAlign.Seam,
                        StringComparison.Ordinal) ? 2 : 0;
                    spec = new StationBracketFaces.WallFaceSpec(width * 0.5, standOff, z0 + panelZ - half, z0 + panelZ + half, widthCells, narrowAllowed);
                    return true;
                }
                case "exit": {
                    if (m.Config.Text("style") != "doorway") return false;
                    var baySpan = ExitSpan(m);
                    double panelBottom = m.Config.Has("mountZ") ? m.Config.Number("mountZ", z0) : z0;
                    spec = new StationBracketFaces.WallFaceSpec(baySpan.Half, WallPanelDepth, panelBottom + 0.04, panelBottom + 0.96, (int)Math.Round(baySpan.Half * 2), narrowAllowed);
                    return true;
                }
                default:
                    return false;
            }
        }

        public static string TicketMachinePaletteId(ModuleConfig config) => config.Text("variant") switch {
            "recharge" => "tvm-recharge",
            "recharge-wall" => "tvm-recharge-wall",
            _ => "tvm",
        };

        public static string ClockPaletteId(ModuleConfig config) => config.Text("variant") switch {
            "digital" => "clock-digital",
            "countdown" => "clock-countdown",
            _ => "clock",
        };

        /// <summary>Port of <c>isCeilingHung</c> for the saved module types.</summary>
        public static bool IsCeilingHung(StationModuleRecord m) => IsCeilingHung(m.Type, m.Config);

        /// <summary>The same rule for a bare <see cref="ModuleFacts"/> (RCA 15 §1).</summary>
        public static bool IsCeilingHung(ModuleFacts m) => m != null && IsCeilingHung(m.Type, m.Config);

        /// <summary>The one <c>isCeilingHung</c> switch: type and authored config is all it reads.</summary>
        public static bool IsCeilingHung(string type, ModuleConfig config) {
            if (config == null) config = ModuleConfig.Empty;
            switch (type) {
                case "light": return !IsWallLight(type, config);
                case "tv":
                case "tv-double":
                case "clock":
                case "clock-digital":
                case "clock-countdown":
                case "light-circular":
                case "light-rectangular":
                case "vent":
                case "cctv-ptz":
                case "cctv-dome":
                case "monitor-ceiling":
                case "sign-ceiling":
                case "hanger-roof": return true;
                case "cctv": return config.Text("variant") != "post";
                case "monitor": return config.Text("mount") != "wall";
                case "sign": return config.Text("mount") != "wall" && config.Text("mount") != "bracket";
                case "hanger": return config.Text("mount") == "roof";
                default: return false;
            }
        }

        /// <summary>The mount a module is carried by, from its own saved facts.</summary>
        public static StationMount MountOf(StationModuleRecord m) {
            if (m.Type == "track" || m.Type == "platform-edge" || m.Type == "psd-end") return StationMount.Track;
            if (m.Type == "stair" || m.Type == "escalator" || m.Type == "walkway" || m.Type == "lift") return StationMount.Run;
            if (IsCeilingHung(m)) return StationMount.Ceiling;
            if (IsWallMounted(m)) return StationMount.Wall;
            return StationMount.Floor;
        }

        /// <summary>
        /// Port of <c>app/tools/moduleTarget.ts:needsSurfaceHit</c>: ceiling-hung fittings, ramps
        /// and screen-door pieces whose storey envelope includes empty air above blocks must only
        /// be targeted via a direct hit on their drawn surface, never via a coarse cell fallback.
        /// </summary>
        public static bool NeedsSurfaceHit(StationModuleRecord m) {
            if (m == null) return false;
            return IsCeilingHung(m) ||
                   (m.Type == "stair" && !m.Config.Bool("block")) ||
                   m.Type == "escalator" ||
                   m.Type == "walkway" ||
                   m.Type == "platform-edge" ||
                   m.Type == "psd-end";
        }

        /// <summary>
        /// Whether a cell hit faces upward onto the air cell above <c>(x, y, z)</c>
        /// (top face, upward slope, or non-solid work plane). Port of
        /// <c>app/tools/moduleTarget.ts:facesCellTop</c>.
        /// </summary>
        public static bool FacesCellTop(StationPlacementHit hit) {
            return !hit.HasCell || !hit.Solid || hit.Normal.Z > 0.0;
        }

        /// <summary>
        /// Port of <c>sim/placement.ts:moduleAt</c> filtered by <c>!needsSurfaceHit</c>
        /// (<c>app/tools/moduleTarget.ts</c> with <c>pickedId = null</c>): finds a non-hung,
        /// non-ramp module whose clearance overlaps the air cell above <c>(x, y, z)</c>,
        /// preferring standing equipment over enclosing rooms and hangers.
        /// </summary>
        public static StationModuleRecord ModuleTarget(IReadOnlyList<StationModuleRecord> modules, int x, int y, int z) {
            if (modules == null || modules.Count == 0) return null;
            var cell = new StationBox(x, y, z + 1, x + 1, y + 1, z + 2);
            for (int pass = 0; pass < 2; pass++) {
                bool skipRooms = pass == 0;
                for (int i = 0; i < modules.Count; i++) {
                    var m = modules[i];
                    if (m == null || NeedsSurfaceHit(m)) continue;
                    bool isRoomOrHanger = m.Type == "shop" || m.Type == "booth" || m.Type == "retail" || m.Type == "hanger";
                    if (skipRooms && isRoomOrHanger) continue;
                    if (!skipRooms && !isRoomOrHanger) continue;
                    if (!TryClearance(m, out var env, out _)) continue;
                    var query = m.Z == z
                        ? new StationBox(cell.X0, cell.Y0, cell.Z0, cell.X1, cell.Y1, Math.Max(cell.Z1, env.Z1))
                        : cell;
                    if (env.Overlaps(query)) return m;
                }
            }
            return null;
        }

        /// <summary>
        /// Normal-aware overload of <see cref="ModuleTarget(IReadOnlyList{StationModuleRecord}, int, int, int)"/>:
        /// underside (<c>normalZ &lt; 0</c>) and vertical side (<c>normalZ == 0</c>) hits on a solid block
        /// never resurrect occluded modules standing on top of that block in air cell <c>z + 1</c>.
        /// </summary>
        public static StationModuleRecord ModuleTarget(IReadOnlyList<StationModuleRecord> modules,
            int x, int y, int z, double normalZ) {
            if (normalZ <= 0.0) return null;
            return ModuleTarget(modules, x, y, z);
        }

        /// <summary>Port of <c>mirrorSpan</c>: 1–4 are valid, anything else reads 1.</summary>
        public static int MirrorSpan(int value) => value >= 1 && value <= 4 ? value : 1;

        /// <summary>Authored wall-mirror height in metres (1–4, default 1).</summary>
        public static int MirrorHeight(ModuleConfig config) {
            if (config == null || !config.Has("height")) return 1;
            return MirrorSpan((int)Math.Round(config.Number("height", 1)));
        }

        /// <summary>Port of <c>glassStandsOnFloor</c>: a panel that stands on the floor edge like a doorway.</summary>
        public static bool GlassStandsOnFloor(StationModuleRecord m) => GlassStandsOnFloor(m.Config);
        public static bool GlassStandsOnFloor(ModuleConfig config) {
            if (config.Has("curtainHeight")) return true;
            var variant = config.Text("variant");
            switch (variant) {
                case "1x4":
                case "2x4":
                case "3x4":
                case "4x4": return true;
                default: return false;
            }
        }

        /// <summary>
        /// The wall courses a wall-mounted piece needs solid backing on, local
        /// (0 = the first metre above the floor top). Port of
        /// <c>wallMountCourses</c>; empty for a free-standing or hung piece.
        /// </summary>
        public static int[] WallCourses(StationModuleRecord m) {
            switch (m.Type) {
                case "light": return IsWallMounted(m) ? new[] { 0 } : Array.Empty<int>();
                case "exit-light": return IsWallMounted(m) ? new[] { 0 } : Array.Empty<int>();
                case "ac-unit": return IsWallMounted(m) ? new[] { 0 } : Array.Empty<int>();
                case "tunnel-fixture": return IsWallMounted(m) ? new[] { 0 } : Array.Empty<int>();
                case "urinal": return new[] { 0, 1 };
                case "tvm": return IsWallRecharge(m.Config) ? new[] { 0, 1 } : Array.Empty<int>();
                case "monitor": return IsWallMounted(m) ? new[] { 0, 1, 2 } : Array.Empty<int>();
                case "billboard": {
                    var spec = BillboardSpec(m);
                    if (spec.TotalHeight == 0) return new[] { 0 };
                    var courses = new int[spec.TotalHeight];
                    for (int i = 0; i < courses.Length; i++) courses[i] = i;
                    return courses;
                }
                case "exit": return m.Config.Text("style") == "doorway" ? new[] { 0 } : Array.Empty<int>();
                case "glass": return Courses(0, GlassSpec(m).H);
                case "mirror": return Courses(0, MirrorHeight(m.Config));
                case "calligraphy": return m.PanelHeight > 0
                    ? Courses(CalligraphyBottom(m.Config.Text("axis")), m.PanelHeight)
                    : Array.Empty<int>();
                case "linemap": {
                    // The wall board's framed band (LINE_MAP_WALL_BOTTOM 1.06, panel 1.8,
                    // frame pad 0.05); the totem stands on its own plinth.
                    return m.Config.Text("mount") == "stand" ? Array.Empty<int>() : Courses(1.01, 1.9);
                }
                case "sign": {
                    if (!IsWallMounted(m)) return Array.Empty<int>();
                    // SIGN_WALL_PANEL_Z 1.65 with a PANEL_MIN_H 0.4 board: the second course.
                    return m.Config.Text("mount") == "bracket" ? new[] { 0 } : Courses(1.45, 0.4);
                }
                default: return Array.Empty<int>();
            }
        }

        /// <summary>Port of <c>wallCourses(bottom, height)</c>.</summary>
        public static int[] Courses(double bottom, double height) {
            int first = (int)Math.Floor(bottom + 1e-9);
            int last = Math.Max(first, (int)Math.Ceiling(bottom + height - 1e-9) - 1);
            var courses = new int[last - first + 1];
            for (int i = 0; i < courses.Length; i++) courses[i] = first + i;
            return courses;
        }

        static double CalligraphyBottom(string axis) => axis == "v" ? 0.4 : 1.2;

        static StationModuleRecord CopyWithRotation(StationModuleRecord m, int rotation) =>
            new StationModuleRecord(m.Id, m.Type, m.X, m.Y, m.Z, rotation, m.Width, m.Depth, m.Height,
                m.CeilingAnchored, m.From, m.To, null, m.RawJson, m.Facts, m.PanelHeight, m.OffsetX, m.OffsetY);

        // --------------------------------------------------------------- specs

        public readonly struct BillboardSpecValue {
            public BillboardSpecValue(int w, double panelW, double panelH, double panelZ, int totalHeight) {
                W = w; PanelW = panelW; PanelH = panelH; PanelZ = panelZ; TotalHeight = totalHeight;
            }
            public int W { get; }
            public double PanelW { get; }
            public double PanelH { get; }
            public double PanelZ { get; }
            public int TotalHeight { get; }
        }

        /// <summary>Port of <c>billboardSpec</c> (the placement/clearance fields only).</summary>
        public static BillboardSpecValue BillboardSpec(StationModuleRecord m) {
            switch (m.Config.Text("variant")) {
                case "16x9-2m": return new BillboardSpecValue(4, (2 - 0.24) * 16 / 9, 2 - 0.24, 1, 2);
                case "16x9-3m": return new BillboardSpecValue(6, (3 - 0.24) * 16 / 9, 3 - 0.24, 1.5, 3);
                case "16x9-4m": return new BillboardSpecValue(7, (4 - 0.24) * 16 / 9, 4 - 0.24, 2, 4);
                case "4x3-2m": return new BillboardSpecValue(3, (2 - 0.24) * 4 / 3, 2 - 0.24, 1, 2);
                case "4x3-3m": return new BillboardSpecValue(4, (3 - 0.24) * 4 / 3, 3 - 0.24, 1.5, 3);
                case "4x3-4m": return new BillboardSpecValue(6, (4 - 0.24) * 4 / 3, 4 - 0.24, 2, 4);
                case "panorama": return new BillboardSpecValue(3, 2.82, 0.75, 1.65, 0);
                case "portrait": return new BillboardSpecValue(1, 0.8, 1.16, 1.7, 0);
                case "square": return new BillboardSpecValue(1, 0.8, 0.8, 1.55, 0);
                case "standard": return new BillboardSpecValue(2, 1.72, 0.76, 1.65, 0);
                case "large": return new BillboardSpecValue(2, 1.86, 0.95, 1.7, 0);
                default: return new BillboardSpecValue(1, 0.86, 0.48, 1.6, 0);
            }
        }

        public readonly struct GlassSpecValue {
            public GlassSpecValue(int w, int h) { W = w; H = h; }
            public int W { get; }
            public int H { get; }
        }

        /// <summary>Port of <c>glassModuleSpec</c> (width/height only).</summary>
        public static GlassSpecValue GlassSpec(StationModuleRecord m) => GlassSpec(m.Config);
        public static GlassSpecValue GlassSpec(ModuleConfig config) {
            int width = 1, height = 1;
            switch (config.Text("variant")) {
                case "1x2": height = 2; break;
                case "2x1": width = 2; break;
                case "2x2": width = 2; height = 2; break;
                case "3x1": width = 3; break;
                case "3x2": width = 3; height = 2; break;
                case "1x4": height = 4; break;
                case "2x4": width = 2; height = 4; break;
                case "3x4": width = 3; height = 4; break;
                case "4x4": width = 4; height = 4; break;
            }
            if (config.Has("curtainHeight")) height = (int)Math.Round(config.Number("curtainHeight", height));
            return new GlassSpecValue(width, height);
        }

        // ----------------------------------------------------------- clearance

        /// <summary>
        /// The clearance of a module read against the grid. Every non-hanger ceiling-hung
        /// family (`light`, `vent`, hanging `sign`, `clock`, `tv`, non-post `cctv`, and
        /// ceiling `monitor`) resolves its real ceiling underside through
        /// <see cref="StationCeilingAim.ResolveCeilingZ"/> so collision, block occupancy and
        /// rendering never disagree when <c>ceilingAnchored</c> is stale.
        /// <see cref="TryClearance(StationModuleRecord,out StationBox,out string)"/> stays the
        /// document-free box for callers with no index.
        /// </summary>
        /// <summary>
        /// Vertical drop, in metres, of each non-light/non-vent ceiling-hung prop below
        /// its ceiling underside (port of <c>ceilingHungDrop</c> in <c>sim/placement.ts</c>).
        /// </summary>
        public static double CeilingHungDrop(StationModuleRecord m) => CeilingHungDrop(m?.Type);

        /// <summary>Type-only overload of <see cref="CeilingHungDrop(StationModuleRecord)"/>.</summary>
        public static double CeilingHungDrop(string type) {
            switch (type) {
                case "cctv": return 0.5;
                case "sign": return 0.9;
                case "clock": return 1.1;
                case "tv":
                case "monitor": return 1.3;
                default: return 1.3;
            }
        }

        public static bool TryClearance(StationModuleRecord m, StationIndex index, out StationBox box, out string unsupported) {
            unsupported = "";
            if (m != null && index != null && !string.Equals(m.Type, "hanger", StringComparison.Ordinal) && IsCeilingHung(m)) {
                if (m.Type == "light" || m.Type == "vent") {
                    double nominal = m.CeilingAnchored ? m.Z + 1 : m.Z + index.StoreyHeight;
                    double ceiling = StationCeilingAim.ResolveCeilingZ(index, m, nominal, out _);
                    box = CeilingFittingBox(m, ceiling);
                    return true;
                }
                double nominalHung = m.CeilingAnchored ? m.Z + 1 : m.Z + 1 + (m.Type == "monitor" ? 3 : 4);
                double hungCeiling = StationCeilingAim.ResolveCeilingZ(index, m, nominalHung, out _);
                double drop = CeilingHungDrop(m);
                box = m.Axis != 0 || m.HasRailOffset
                    ? OrientedRectBox(m, 1, 1, hungCeiling - drop, hungCeiling, 0, 0)
                    : new StationBox(m.X, m.Y, hungCeiling - drop, m.X + 1, m.Y + 1, hungCeiling);
                return true;
            }
            if (!TryClearance(m, out box, out unsupported)) return false;
            if (m != null && index != null && !box.IsEmpty && Math.Abs(box.Z0 - (m.Z + 1)) <= 0.01 &&
                !IsCeilingHung(m) && !IsWallMounted(m) &&
                m.Type != "roof" && m.Type != "road" && m.Type != "track" &&
                m.Type != "stair" && m.Type != "escalator" && m.Type != "walkway" && m.Type != "lift" &&
                m.Type != "sidewalk" && m.Type != "lawn" &&
                !(m.Type == "exit" && StationExitSnapping.IsHeadHouse(m))) {
                var roofMap = FlatRoofFloorMap(index);
                if (roofMap != null && roofMap.Count > 0) {
                    int minX = (int)Math.Floor(box.X0), maxX = (int)Math.Ceiling(box.X1);
                    int minY = (int)Math.Floor(box.Y0), maxY = (int)Math.Ceiling(box.Y1);
                    double lift = 0.0;
                    for (int x = minX; x < maxX && lift <= 0.0; x++) {
                        for (int y = minY; y < maxY; y++) {
                            if (roofMap.TryGetValue(new StationCellKey(x, y, m.Z), out var cellLift) && cellLift > 0.0) {
                                lift = cellLift;
                                break;
                            }
                        }
                    }
                    if (lift > 0.0) {
                        box = IsFloorCurtain(m)
                            ? box.WithZ(box.Z0 + lift, box.Z1)
                            : box.WithZ(box.Z0 + lift, box.Z1 + lift);
                    }
                }
            }
            return true;
        }

        /// <summary>The shallow body of a light or vent hung at <paramref name="ceiling"/> (document Z).</summary>
        static StationBox CeilingFittingBox(StationModuleRecord m, double ceiling) {
            if (m.Type == "light") {
                var light = LightPlan(m.Rotation, m.Config);
                if (m.Axis != 0 || m.HasRailOffset) {
                    StationBlockAxis.RotateLocal(m.Axis / 90.0, light.OffsetX, light.OffsetY, out double ox, out double oy);
                    double cx = m.X + 0.5 + m.RailOffsetX + ox;
                    double cy = m.Y + 0.5 + m.RailOffsetY + oy;
                    return OrientedBox(cx, cy, light.Width * 0.5, light.Depth * 0.5, ceiling - 0.08, ceiling, m.Axis / 90.0);
                }
                double x = m.X + 0.5 + light.OffsetX, y = m.Y + 0.5 + light.OffsetY;
                return new StationBox(x - light.Width / 2, y - light.Depth / 2, ceiling - 0.08,
                    x + light.Width / 2, y + light.Depth / 2, ceiling);
            }
            // `VENT_WIDTH`/`VENT_DEPTH`: a 0.7 m grille, 6 cm deep, under its slab.
            double vx = m.X + 0.5 + m.RailOffsetX, vy = m.Y + 0.5 + m.RailOffsetY;
            return m.Axis != 0
                ? OrientedBox(vx, vy, 0.35, 0.35, ceiling - 0.06, ceiling, m.Axis / 90.0)
                : new StationBox(vx - 0.35, vy - 0.35, ceiling - 0.06, vx + 0.35, vy + 0.35, ceiling);
        }

        /// <summary>
        /// The world box a module occupies, in document axes — the port of
        /// <c>moduleEnvelope</c> for the families this packet owns: flat bodies,
        /// platform screens, beds, shafts, rooms, doors and exits.
        ///
        /// A family whose envelope depends on a table this packet has not ported
        /// (ramp corridors, truss roofs, hangers, sign/line-map panels) returns
        /// <c>false</c> with a reason. That is an explicit diagnostic, not a
        /// stand-in box.
        /// </summary>
        /// <summary>Tight oriented world-space clearance box for an authored or derived road segment.</summary>
        public static StationBox RoadClearance(StationRoadRecord r, double zLo = 1.01, double zHi = 1.07) {
            if (r == null) return default;
            var f = StationRoadLayout.Frame(r);
            if (f.Aligned) {
                return new StationBox(r.X, r.Y, r.Z + zLo, r.X + Math.Max(1, r.W), r.Y + Math.Max(1, r.D), r.Z + zHi);
            }
            var center = StationRoadLayout.Point(r, f.Width * 0.5, f.Length * 0.5);
            return OrientedBox(center.X, center.Y, f.Length * 0.5, f.Width * 0.5,
                r.Z + zLo, r.Z + zHi, f.Angle / (Math.PI * 0.5));
        }

        public static bool TryClearance(StationModuleRecord m, out StationBox box, out string unsupported) {
            unsupported = "";
            box = default;
            if (m == null) { unsupported = "no module"; return false; }
            double z0 = m.ExactZ + 1;
            if (m.Type == "road") {
                box = RoadClearance(StationRoadRecord.FromFacts(m.Facts));
                return true;
            }
            if (m.Type == "stair" && m.Config.Bool("block")) {
                double blockHeight = m.Config.Number("blockHeight", 1);
                box = new StationBox(m.X, m.Y, m.Z + 1, m.X + 1, m.Y + 1, m.Z + 1 + blockHeight);
                return true;
            }
            if (m.Type == "lift") {
                if (!m.From.HasValue || !m.To.HasValue) { unsupported = "lift has no saved endpoints"; return false; }
                double lo = Math.Min(m.From.Value.Z, m.To.Value.Z);
                double hi = Math.Max(m.From.Value.Z, m.To.Value.Z);
                int size = LiftSize(m);
                box = new StationBox(m.X, m.Y, lo + 1, m.X + size, m.Y + size, hi + 1);
                return true;
            }
            if (m.Type == "hanger") {
                // `hangerBoxes`: the bar plus (for a post mount) the post and its foot. The union
                // is the envelope; the per-box shape stays with the view that draws it.
                if (StationHangerRules.TryBox(m, out box)) return true;
                unsupported = "hanger has no body box";
                return false;
            }
            if (m.Type == "walkway" || m.Type == "stair" || m.Type == "escalator") {
                // `rampEnvelope`: the corridor a straight run reserves. A turning stair or a
                // diagonal run reports the unported table instead of a stand-in box.
                return StationRampRules.TryEnvelope(m, out box, out unsupported);
            }
            if (IsWallMounted(m) && !(m.Type == "sign" && m.Config.Text("mount") == "bracket") &&
                StationBracketFaces.TryWallFace(m.Config, out var wallFace) &&
                TryWallFaceSpec(m, out var wallSpec)) {
                box = StationBracketFaces.WallFaceEnvelope(m.X, m.Y, wallFace, wallSpec.HalfW, wallSpec.Depth, wallSpec.Z0, wallSpec.Z1);
                return true;
            }
            if (m.CeilingAnchored && m.Type != "hanger" && IsCeilingHung(m) && m.Type != "light" && m.Type != "vent") {
                double drop = CeilingHungDrop(m);
                box = m.Axis != 0 || m.HasRailOffset
                    ? OrientedRectBox(m, 1, 1, z0 - drop, z0, 0, 0)
                    : new StationBox(m.X, m.Y, z0 - drop, m.X + 1, m.Y + 1, z0);
                return true;
            }
            switch (m.Type) {
                case "sidewalk":
                case "lawn": {
                    double sh = m.Config.Bool("flat") ? OutdoorSurfaceFlatHeight : OutdoorSurfaceHeight;
                    box = m.Axis != 0 || m.HasRailOffset
                        ? OrientedRectBox(m, 1, 1, z0, z0 + sh)
                        : new StationBox(m.X, m.Y, z0, m.X + 1, m.Y + 1, z0 + sh);
                    return true;
                }
                case "tree":
                    box = new StationBox(m.X + 0.3 + m.RailOffsetX, m.Y + 0.3 + m.RailOffsetY, z0,
                        m.X + 0.7 + m.RailOffsetX, m.Y + 0.7 + m.RailOffsetY, z0 + TreeHeight(m.Config.Text("variant")));
                    return true;
                case "bench":
                    box = m.Axis != 0 || m.HasRailOffset
                        ? OrientedRectBox(m, m.Width > 0 ? m.Width : 1, 1, z0, z0 + 1)
                        : StationBox.FromCells(Run(m), z0, z0 + 1);
                    return true;
                case "door": {
                    box = m.Axis != 0 || m.HasRailOffset
                        ? OrientedRectBox(m, m.Width > 0 ? m.Width : 1, 1, z0, z0 + DoorHeight(m))
                        : StationBox.FromCells(Run(m), z0, z0 + DoorHeight(m));
                    return true;
                }
                case "guidepost":
                    box = new StationBox(m.X + m.RailOffsetX, m.Y + m.RailOffsetY, z0,
                        m.X + 1 + m.RailOffsetX, m.Y + 1 + m.RailOffsetY, z0 + 4);
                    return true;
                case "parked-vehicle": {
                    var pvVariant = m.Config.Text("variant");
                    if (!ParkedVehicleSpec.TryGet("parked-" + pvVariant, out int parkedRun, out int parkedDepth, out double parkedHeight)) return false;
                    if (ParkedVehicleSpec.IsTwoWheeler(pvVariant)) {
                        // Tight physical collision envelope (1.90 x 0.78 m) centered inside the 2 x 1 grid cell
                        // so bicycles and mopeds park closely side-by-side at 0.85 m pitch without car-sized clearance.
                        box = OrientedRectBox(m, 1.9, 0.78, z0, z0 + parkedHeight, (parkedRun - 1.0) * 0.5, (parkedDepth - 1.0) * 0.5);
                        return true;
                    }
                    box = OrientedRectBox(m, parkedRun, parkedDepth, z0, z0 + parkedHeight);
                    return true;
                }
                case "parking-lot":
                    box = OrientedRectBox(m, Math.Max(1, m.Width), Math.Max(1, m.Depth), z0, z0 + StationParkingLot.ParkingLotHeight);
                    return true;
                case "parking-gate": {
                    int gw = StationParkingLot.NormalizeGateWidth(m.Width > 0 ? m.Width : StationParkingLot.DefaultParkingGateWidth);
                    box = OrientedRectBox(m, gw, StationParkingLot.ParkingGateDepth, z0, z0 + StationParkingLot.GateHeight(m.Config.Bool("open")));
                    return true;
                }
                case "busstop":
                    box = m.Axis != 0 || m.HasRailOffset
                        ? OrientedRectBox(m, Math.Max(1, m.Width), Math.Max(1, m.Depth), z0, z0 + 3)
                        : StationBox.FromCells(TrackCells(m), z0, z0 + 3);
                    return true;
                case "checkout":
                    box = m.Axis != 0 || m.HasRailOffset
                        ? OrientedRectBox(m, CounterLength(m.Width), 1, z0, z0 + CounterHeight(m))
                        : StationBox.FromCells(CheckoutCells(m), z0, z0 + CounterHeight(m));
                    return true;
                case "light": {
                    if (IsWallLight(m.Type, m.Config)) {
                        bool spot = m.Config.Text("variant") == "spot";
                        RotateLocal(m.Rotation, 0, spot ? -.28 : -.43, out var dx, out var dy);
                        RotateLocal(m.Rotation, .16, spot ? .22 : .07, out var w, out var d);
                        double cx = m.X + .5 + dx, cy = m.Y + .5 + dy;
                        box = new StationBox(cx - Math.Abs(w), cy - Math.Abs(d), z0 + (spot ? .24 : .37),
                            cx + Math.Abs(w), cy + Math.Abs(d), z0 + (spot ? .76 : .63));
                        return true;
                    }
                    // `lightSpec`/`lightCeilingZ`: a shallow fitting hanging from its slab —
                    // a 0.5 m disc, or a 0.8 × 0.12 bar turned with the piece, 8 cm deep.
                    box = CeilingFittingBox(m, m.CeilingAnchored ? m.Z + 1 : m.Z + 5);
                    return true;
                }
                case "exit-light": {
                    if (IsWallExitLight(m.Type, m.Config)) {
                        double halfD = ExitLightWallDepth * 0.5;
                        RotateLocal(m.Rotation, 0, -0.5 + halfD, out var dx, out var dy);
                        RotateLocal(m.Rotation, ExitLightWallWidth * 0.5, halfD, out var w, out var d);
                        double cx = m.X + 0.5 + dx, cy = m.Y + 0.5 + dy;
                        double halfH = ExitLightWallHeight * 0.5;
                        box = new StationBox(
                            cx - Math.Abs(w), cy - Math.Abs(d), z0 + ExitLightWallCenterZ - halfH,
                            cx + Math.Abs(w), cy + Math.Abs(d), z0 + ExitLightWallCenterZ + halfH);
                        return true;
                    }
                    double r = ExitLightFloorRadius;
                    box = new StationBox(
                        m.X + 0.5 + m.RailOffsetX - r, m.Y + 0.5 + m.RailOffsetY - r, z0,
                        m.X + 0.5 + m.RailOffsetX + r, m.Y + 0.5 + m.RailOffsetY + r, z0 + ExitLightFloorHeight);
                    return true;
                }
                case "vent": {
                    // `VENT_WIDTH`/`VENT_DEPTH`: a 0.7 m grille, 6 cm deep, under its slab.
                    box = CeilingFittingBox(m, m.CeilingAnchored ? m.Z + 1 : m.Z + 5);
                    return true;
                }
                case "gate": box = Single(m, z0, 1.3); return true;
                case "tvm": {
                    if (!IsWallRecharge(m.Config)) {
                        box = Single(m, z0, m.Config.Text("variant") == "recharge" ? 2.02 : 1.9);
                        return true;
                    }
                    // Match WALL_RECHARGE in sim/ticketMachines.ts.
                    const double width = 0.68, depth = 0.25;
                    WallSide(m.Rotation, out var dx, out var dy);
                    double x = m.X + 0.5 + dx * (0.5 - depth / 2);
                    double y = m.Y + 0.5 + dy * (0.5 - depth / 2);
                    double hx = (dx != 0 ? depth : width) / 2;
                    double hy = (dy != 0 ? depth : width) / 2;
                    box = new StationBox(x - hx, y - hy, z0 + 0.75, x + hx, y + hy, z0 + 1.7);
                    return true;
                }
                case "vending": {
                    var variant = m.Config.Text("variant");
                    double vh = variant == "wide" || variant == "atm" ? 2.1 : 1.9;
                    box = m.Axis != 0 || m.HasRailOffset
                        ? OrientedRectBox(m, variant == "wide" ? 2 : 1, 1, z0, z0 + vh)
                        : StationBox.FromCells(VendingCells(m), z0, z0 + vh);
                    return true;
                }
                case "cubicle": box = Single(m, z0, 1.8); return true;
                case "sink": box = Single(m, z0, 0.9); return true;
                case "bin": box = Single(m, z0, 0.95); return true;
                case "clock": box = Single(m, z0, 4); return true;
                case "cctv": box = Single(m, z0, 4); return true;
                case "tv": box = Single(m, z0, 4); return true;
                case "urinal":
                    // A wall-hung urinal reserves its bowl only.
                    WallSide(m.Rotation, out var ux, out var uy);
                    box = new StationBox(
                        m.X + 0.5 + (ux != 0 ? Math.Min(ux * 0.04, ux * 0.5) : -0.3),
                        m.Y + 0.5 + (uy != 0 ? Math.Min(uy * 0.04, uy * 0.5) : -0.3),
                        z0 + 0.27,
                        m.X + 0.5 + (ux != 0 ? Math.Max(ux * 0.04, ux * 0.5) : 0.3),
                        m.Y + 0.5 + (uy != 0 ? Math.Max(uy * 0.04, uy * 0.5) : 0.3),
                        z0 + 1.72);
                    return true;
                case "extinguisher": {
                    var height = m.Config.Text("variant") == "glass" ? 2.0 : m.Config.Text("variant") == "compact" ? 0.5 : 0.8;
                    box = m.Axis != 0 || m.HasRailOffset
                        ? OrientedRectBox(m, ExtinguisherCells(m), 1, z0, z0 + height)
                        : StationBox.FromCells(ExtinguisherRun(m), z0, z0 + height);
                    return true;
                }
                case "shelf": {
                    var variant = m.Config.Text("variant");
                    double height = variant == "white-short" ? 1.25 : variant == "wire" ? 1.6 : variant == "cooler" || variant == "cooler-dark" || variant == "cooler-open" ? 2.05
                        : variant == "oden-counter" ? 1.38 : variant == "oven-counter" ? 1.78
                        : variant == "books" || variant == "bags" ? 2.05
                        : variant == "clothing-rail" ? 1.65 : variant == "clothing-wall" ? 1.95 : variant == "clothing-table" ? 1.05
                        : variant == "clothing-shoes" ? 1.35 : variant == "food-snacks" ? 1.65 : variant == "food-bakery" ? 1.55
                        : variant == "ice-cream" ? 0.98 : variant == "fruit-island" ? 1.05 : variant == "fruit-tiered" ? 1.5
                        : variant == "cafe-backbar" || variant == "cafe-backbar-2" || variant == "cafe-backbar-4" ? 2.15 : 1.9;
                    var sc = ShelfCells(m);
                    box = m.Axis != 0 || m.HasRailOffset
                        ? OrientedRectBox(m, sc.Length, 1, z0, z0 + height)
                        : StationBox.FromCells(sc, z0, z0 + height);
                    return true;
                }
                case "ac-unit": {
                    if (IsWallAcUnit(m.Type, m.Config)) {
                        double halfD = CompactAcWallDepth * 0.5;
                        RotateLocal(m.Rotation, 0, -0.5 + halfD, out double dx, out double dy);
                        RotateLocal(m.Rotation, CompactAcWallWidth * 0.5, halfD, out double wx, out double wy);
                        double cx = m.X + 0.5 + dx;
                        double cy = m.Y + 0.5 + dy;
                        box = new StationBox(
                            cx - Math.Abs(wx), cy - Math.Abs(wy), z0 + CompactAcWallBottom,
                            cx + Math.Abs(wx), cy + Math.Abs(wy), z0 + CompactAcWallTop);
                        return true;
                    }
                    var acSpec = FloorDecorSpec(m);
                    box = m.Axis != 0 || m.HasRailOffset
                        ? OrientedRectBox(m, acSpec.W, acSpec.D, z0, z0 + acSpec.H)
                        : StationBox.FromCells(FloorDecorCells(m), z0, z0 + acSpec.H);
                    return true;
                }
                case "court":
                case "building":
                case "electrical-cabinet":
                case "desk":
                case "xray-scanner":
                case "metal-detector":
                case "tactile": {
                    var spec = FloorDecorSpec(m);
                    box = m.Axis != 0 || m.HasRailOffset
                        ? OrientedRectBox(m, spec.W, spec.D, z0, z0 + spec.H)
                        : StationBox.FromCells(FloorDecorCells(m), z0, z0 + spec.H);
                    return true;
                }
                case "floor-mark": {
                    var bounds = FloorDecorBounds(m);
                    box = bounds;
                    return true;
                }
                case "sign": {
                    if (IsCeilingHung(m)) { box = Single(m, z0, 4); return true; }
                    // Port of `flatEnvelope`'s wall sign branch (`sim/placement.ts` + `sim/sign.ts` +
                    // `sim/boothSigns.ts`): reserve only the printed sheet's 3 mm stand-off along the
                    // wall or booth header and the 0.4 m panel band.
                    const double panelMinH = 0.4;
                    const double half = panelMinH * 0.5;
                    const double standOff = 0.003;
                    bool hasBooth = !string.IsNullOrEmpty(m.Config.Text("boothId"));
                    double panelZ = m.Config.Text("mount") == "bracket" ? 0.75 : hasBooth ? 2.4 - half : 1.65;
                    double width = SignBoardWidth(m.Config);
                    double dx = 0, dy = 0;
                    if (hasBooth) SignBoardWidthReader.TryReadPoint(m.Config.Json("boothOffset"), out dx, out dy);
                    int rot = NormRot(m.Rotation);
                    WallSide(rot, out var sx, out var sy);
                    double cx = m.X + 0.5 + dx, cy = m.Y + 0.5 + dy;
                    if (m.Config.Text("mount") == "bracket") {
                        if (StationBracketFaces.TryPose(m.Config, out var face)) {
                            var outline = StationBracketFaces.Plan(m.X, m.Y, face, width + 0.12);
                            box = new StationBox(outline.Min(p => p.Item1), outline.Min(p => p.Item2), z0 + panelZ + face.Lift - half,
                                outline.Max(p => p.Item1), outline.Max(p => p.Item2), z0 + panelZ + face.Lift + half);
                            return true;
                        }
                        SignBoardWidthReader.TryReadPoint(m.Config.Json("bracketOffset"), out dx, out dy);
                        double x = cx + dx + sx * 0.5, y = cy + dy + sy * 0.5;
                        double endX = x - sx * (width + 0.12), endY = y - sy * (width + 0.12);
                        box = new StationBox(Math.Min(x, endX) - Math.Abs(sy) * 0.08,
                            Math.Min(y, endY) - Math.Abs(sx) * 0.08, z0 + panelZ - half,
                            Math.Max(x, endX) + Math.Abs(sy) * 0.08,
                            Math.Max(y, endY) + Math.Abs(sx) * 0.08, z0 + panelZ + half);
                        return true;
                    }
                    double spanDx = Metro.Sim.StationModuleAlign.DeltaX(
                        m.Type, m.Config.Text("mount"), !string.IsNullOrEmpty(m.Config.Text("boothId")),
                        StationBracketFaces.TryWallFace(m.Config, out _), m.Config.Text("spanAlign"));
                    if (spanDx != 0.0) {
                        Metro.Sim.StationModuleAlign.WorldOffset(rot, spanDx, 0.0, out var ax, out var ay);
                        cx += ax;
                        cy += ay;
                    }
                    double wallX = cx + sx * 0.5, wallY = cy + sy * 0.5;
                    double x0 = rot % 2 == 1 ? Math.Min(wallX, wallX - sx * standOff) : cx - width * 0.5;
                    double x1 = rot % 2 == 1 ? Math.Max(wallX, wallX - sx * standOff) : cx + width * 0.5;
                    double y0 = rot % 2 == 1 ? cy - width * 0.5 : Math.Min(wallY, wallY - sy * standOff);
                    double y1 = rot % 2 == 1 ? cy + width * 0.5 : Math.Max(wallY, wallY - sy * standOff);
                    box = new StationBox(x0, y0, z0 + panelZ - half, x1, y1, z0 + panelZ + half);
                    return true;
                }
                case "billboard": {
                    var spec = BillboardSpec(m);
                    var cells = Run(m);
                    double pz = z0 + spec.PanelZ;
                    double half = spec.PanelH / 2 + (spec.TotalHeight > 0 ? 0.12 : 0.14);
                    box = WallPanelBox(m, cells, pz - half, pz + half);
                    return true;
                }
                case "glass": {
                    var spec = GlassSpec(m);
                    // Plan 22 §2: a floor-standing 玻璃幕墙 reserves the **rotated edge strip** its
                    // pane occupies, not the wall panel's band. Its plane sits on the tile's own
                    // `rot` leading edge (`GLASS_FRAME.depth / 2 − 0.5` off the cell centre), so a
                    // door fitted into the same cell shares that strip instead of fighting the
                    // wall panel's box, which stood 0.44 m off the centre on the opposite side.
                    box = GlassEnvelope(m, spec.H);
                    return true;
                }
                case "mirror": {
                    box = WallPanelBox(m, Run(m), z0, z0 + MirrorHeight(m.Config));
                    return true;
                }
                case "monitor": {
                    if (m.Config.Text("mount") == "wall") {
                        box = WallPanelBox(m, MonitorCells(m), z0 + 0.5, z0 + 2.5);
                        return true;
                    }
                    box = new StationBox(m.X, m.Y, z0 + 1.7, m.X + 1, m.Y + 1, z0 + 3);
                    return true;
                }
                case "calligraphy": {
                    if (m.PanelHeight <= 0) {
                        unsupported = "calligraphy panel height (panelH) is absent from the saved record";
                        return false;
                    }
                    double bottom = CalligraphyBottom(m.Config.Text("axis"));
                    var cells = Run(m);
                    // A pillar-mounted inscription faces the other way (flatEnvelope
                    // flips the turn when cfg.pillarId is present).
                    var reference = m.Config.Has("pillarId")
                        ? CopyWithRotation(m, (m.Rotation + 2) % 4)
                        : m;
                    box = WallPanelBox(reference, cells, z0 + bottom, z0 + bottom + m.PanelHeight);
                    return true;
                }
                case "traffic-light":
                    box = new StationBox(m.X + 0.2 + m.RailOffsetX, m.Y + 0.2 + m.RailOffsetY, z0,
                        m.X + 0.8 + m.RailOffsetX, m.Y + 0.8 + m.RailOffsetY, z0 + TrafficLightHeight(m.Config.Text("variant")));
                    return true;
                case "street-lamp":
                    box = new StationBox(m.X + 0.2 + m.RailOffsetX, m.Y + 0.2 + m.RailOffsetY, z0,
                        m.X + 0.8 + m.RailOffsetX, m.Y + 0.8 + m.RailOffsetY, z0 + StreetLampHeight);
                    return true;
                case "rail-signal": {
                    double half = 0.38 * RailSignalScale;
                    box = new StationBox(m.X + 0.5 + m.RailOffsetX - half, m.Y + 0.5 + m.RailOffsetY - half, z0,
                        m.X + 0.5 + m.RailOffsetX + half, m.Y + 0.5 + m.RailOffsetY + half, z0 + RailSignalHeight);
                    return true;
                }
                case "linemap": {
                    // LINE_MAP_PANEL_W 1.8 × PANEL_H 1.8, frame pad 0.05, wall bottom 1.06.
                    const double panelH = 1.8;
                    const double pad = 0.05;
                    if (m.Config.Text("mount") == "stand")
                        box = m.Axis != 0 || m.HasRailOffset
                            ? OrientedRectBox(m, Math.Max(1, m.Width), 1, z0, z0 + 0.45 + panelH + pad)
                            : StationBox.FromCells(Run(m), z0, z0 + 0.45 + panelH + pad);
                    else
                        box = WallPanelBox(m, Run(m), z0 + 1.06 - pad, z0 + 1.06 + panelH + pad);
                    return true;
                }
                case "psd-end": {
                    if (m.Config.Text("variant") != "cover") {
                        // The end panel's cap: the tile-bounded strip beside the screen line
                        // (`sim/placement.ts` flatEnvelope + sim/psdEnds.ts psdEndOffset/
                        // psdEndSpan). Its `cfg.offset` is the corner's length trim, carried
                        // only when `cfg.corner` names the screen it was snapped to.
                        double h = m.Config.Text("psd") == "half" ? PsdHalfHeight : PsdFullHeight;
                        double endOffsetX = m.Config.Has("corner") ? m.OffsetX : 0;
                        double endOffsetY = m.OffsetY;
                        double spanLo = Math.Max(-0.5, -0.5 - endOffsetX);
                        double spanHi = Math.Min(0.5, 0.5 - endOffsetX);
                        double capLo = Math.Max(-0.5, -0.48 + endOffsetY);
                        double capHi = Math.Min(0.5, -0.20 + endOffsetY);
                        RotateLocal(m.Rotation, spanLo + endOffsetX, capLo, out var cax, out var cay);
                        RotateLocal(m.Rotation, spanHi + endOffsetX, capHi, out var cbx, out var cby);
                        box = new StationBox(
                            m.X + 0.5 + Math.Min(cax, cbx), m.Y + 0.5 + Math.Min(cay, cby), z0,
                            m.X + 0.5 + Math.Max(cax, cbx), m.Y + 0.5 + Math.Max(cay, cby), z0 + h);
                        return true;
                    }
                    var side = m.Config.Text("side") == "right" ? 1 : -1;
                    double width = m.Config.Number("width", 1);
                    double depth = m.Config.Number("depth", 0.24);
                    double ox = m.OffsetX, oy = m.OffsetY;
                    RotateLocal(m.Rotation, ox, side * 0.34 + oy, out var cx, out var cy);
                    RotateLocal(m.Rotation, 1, 0, out var axX, out var axY);
                    RotateLocal(m.Rotation, 0, 1, out var ayX, out var ayY);
                    double rx = Math.Abs(axX) * width * 0.5 + Math.Abs(ayX) * depth * 0.5;
                    double ry = Math.Abs(axY) * width * 0.5 + Math.Abs(ayY) * depth * 0.5;
                    box = new StationBox(m.X + 0.5 + cx - rx, m.Y + 0.5 + cy - ry, m.Z,
                        m.X + 0.5 + cx + rx, m.Y + 0.5 + cy + ry, m.Z + 1);
                    return true;
                }
                case "fence": {
                    // Bridge railings and sound barriers are the same thin edge housing
                    // (sim/noiseBarriers.ts): offset toward the local −y edge by
                    // PSD_WALL_OFFSET and a variant height, not the 1 m fence panel.
                    double noiseHeight = 0;
                    var variant = m.Config.Text("variant");
                    if (variant == "bridge-railing") noiseHeight = 0.74;
                    else if (variant == "sound-barrier-half") noiseHeight = BridgeBarrierTop("sound-barrier-half") - 0.5;
                    else if (variant == "sound-barrier") noiseHeight = BridgeBarrierTop("sound-barrier") - 0.5;
                    double fenceTop = z0 + (noiseHeight > 0 ? noiseHeight : variant == "steel-blue" ? 2 : 1);
                    if (m.Axis != 0 || m.HasRailOffset) {
                        if (noiseHeight > 0) {
                            StationBlockAxis.RotateLocal(m.EffectiveRotation, 0, -0.34, out double ndx, out double ndy);
                            box = OrientedBox(m.X + 0.5 + m.RailOffsetX + ndx, m.Y + 0.5 + m.RailOffsetY + ndy,
                                0.5, 0.06, z0, fenceTop, m.EffectiveRotation);
                        } else {
                            box = OrientedRectBox(m, 1, 0.1, z0, fenceTop, 0, 0);
                        }
                        return true;
                    }
                    if (noiseHeight > 0) {
                        RotateLocal(m.Rotation, 0, -0.34, out var ndx, out var ndy);
                        if (NormRot(m.Rotation) % 2 == 1)
                            box = new StationBox(m.X + 0.44 + ndx, m.Y, z0, m.X + 0.56 + ndx, m.Y + 1, fenceTop);
                        else
                            box = new StationBox(m.X, m.Y + 0.44 + ndy, z0, m.X + 1, m.Y + 0.56 + ndy, fenceTop);
                        return true;
                    }
                    if (NormRot(m.Rotation) % 2 == 1)
                        box = new StationBox(m.X + 0.45, m.Y, z0, m.X + 0.55, m.Y + 1, fenceTop);
                    else
                        box = new StationBox(m.X, m.Y + 0.45, z0, m.X + 1, m.Y + 0.55, fenceTop);
                    return true;
                }
                case "pillar": {
                    double width = PillarWidth(m);
                    PillarOffset(m, out var ox, out var oy);
                    if (m.Axis != 0) StationBlockAxis.RotateLocal(m.Axis / 90.0, ox, oy, out ox, out oy);
                    double height = m.Config.Number("height", 0) - (m.Config.Has("bridgeId") ? 1 + 1 : 0);
                    double cx = m.X + 0.5 + m.RailOffsetX + ox;
                    double cy = m.Y + 0.5 + m.RailOffsetY + oy;
                    if (m.Axis != 0) {
                        box = OrientedBox(cx, cy, width * 0.5, width * 0.5, z0, z0 + height, m.Axis / 90.0);
                        return true;
                    }
                    double half = width * 0.5;
                    box = new StationBox(cx - half, cy - half, z0, cx + half, cy + half, z0 + height);
                    return true;
                }
                case "roof": {
                    double roofZ0, roofZ1;
                    if (!StationRoofRules.IsVariant(m.Config.Text("variant"))) {
                        if (!string.IsNullOrEmpty(m.Config.Text("plateSnap"))) {
                            double centre = m.Z + (m.Config.Text("plateSnap") == "lower" ? 0.125 : 0.875);
                            roofZ0 = centre - 0.125;
                            roofZ1 = centre + 0.125;
                        } else {
                            roofZ0 = m.Z + 1 + 5;
                            roofZ1 = m.Z + 1 + 5 + 0.25;
                        }
                    } else if (string.Equals(m.Config.Text("variant"), "canopy", StringComparison.Ordinal)) {
                        return StationRoofRules.TryCanopyBody(m, out box);
                    } else {
                        roofZ0 = m.Z + 1 + StationRoofRules.Base;
                        roofZ1 = m.Z + 1 + StationRoofRules.Top;
                    }
                    box = m.Axis != 0 || m.HasRailOffset
                        ? OrientedRectBox(m, Math.Max(1, m.Width), Math.Max(1, m.Depth), roofZ0, roofZ1)
                        : StationBox.FromCells(TrackCells(m), roofZ0, roofZ1);
                    return true;
                }
                case "exit": {
                    var style = m.Config.Text("style");
                    if (style == "virtual") {
                        box = new StationBox(m.X, m.Y, z0, m.X + 1, m.Y + 1, z0 + 4);
                        return true;
                    }
                    if (style == "doorway") {
                        // The header panel spans the head-house's bay group: the local
                        // x columns of `exitSpan`, turned by the module's rotation
                        // (port of flatEnvelope's doorway branch).
                        var baySpan = ExitSpan(m);
                        var headerCells = new System.Collections.Generic.List<StationPoint>();
                        for (int lx = (int)Math.Ceiling(baySpan.Centre - baySpan.Half - 1e-6);
                             lx < (int)Math.Ceiling(baySpan.Centre + baySpan.Half - 1e-6); lx++) {
                            RotateLocal(m.Rotation, lx, 0, out var dx, out var dy);
                            headerCells.Add(new StationPoint(m.X + (int)Math.Round(dx), m.Y + (int)Math.Round(dy), m.Z));
                        }
                        double mountZ = m.Config.Number("mountZ", z0);
                        box = WallPanelBox(m, headerCells, mountZ + 0.04, mountZ + 0.96);
                        return true;
                    }
                    var span = ExitSpan(m);
                    double rx = span.Half;
                    double ry = 2.0;         // EXIT_L / 2
                    if (m.Config.Int("width", 0) > 0) {
                        RotateLocal(m.Rotation, span.Centre, 0, out double dx, out double dy);
                        bool turning = NormRot(m.Rotation) % 2 == 1;
                        double hx = turning ? ry : rx, hy = turning ? rx : ry;
                        box = new StationBox(m.X + .5 + dx - hx, m.Y + .5 + dy - hy, z0,
                            m.X + .5 + dx + hx, m.Y + .5 + dy + hy, z0 + 3.4);
                        return true;
                    }
                    double half = Math.Max(rx, ry);
                    // `flatEnvelope` builds every flat body from the cell's floor top
                    // (`z0 = m.z + 1`), the exit head-house included.
                    box = new StationBox(m.X + 0.5 - half, m.Y + 0.5 - half, z0,
                        m.X + 0.5 + half, m.Y + 0.5 + half, z0 + 3.4);
                    return true;
                }
                case "retail":
                case "shop":
                case "booth": {
                    double height = m.Type == "booth" ? 2.4 : 3.6;
                    box = new StationBox(m.X, m.Y, z0, m.X + m.Width, m.Y + m.Height, z0 + height);
                    return true;
                }
                case "platform-edge": {
                    var psd = m.Config.Text("psd");
                    if (psd == "none") { box = default; return true; }
                    double height = psd == "half" ? PsdHalfHeight : PsdFullHeight;
                    if (!StationBlockAxis.IsInteger(m.ExactRotation) || m.Axis != 0 || m.HasRailOffset) {
                        int w = m.Width > 0 ? m.Width : 1;
                        box = OrientedRectBox(m, w, 1.0 - 0.32, z0, z0 + height, (w - 1.0) * 0.5, 0.0);
                        return true;
                    }
                    var run = EdgeCells(m);
                    var b = StationBox.FromCells(run, z0, z0 + height);
                    box = b.Width <= 1.0001
                        ? new StationBox(b.X0 + 0.16, b.Y0, b.Z0, b.X1 - 0.16, b.Y1, b.Z1)
                        : new StationBox(b.X0, b.Y0 + 0.16, b.Z0, b.X1, b.Y1 - 0.16, b.Z1);
                    return true;
                }
                case "track": {
                    if (StationTunnelRules.IsRound(m.Config)) {
                        box = StationTunnelRules.Envelope(m);
                        return true;
                    }
                    var cells = TrackCells(m);
                    var bridge = m.Config.Bool("bridge");
                    box = StationBox.FromCells(cells, m.Z - 1,
                        m.Z + (bridge ? BridgeBarrierTop(m.Config.Text("bridgeRailing")) : 1));
                    return true;
                }
                case "tunnel-fixture": {
                    var size = StationTunnelRules.FixtureSize(m.Config.Text("variant"));
                    RotateLocal(m.Rotation, 0, IsWallMounted(m) ? (size.D - 1) / 2 : 0, out var dx, out var dy);
                    bool turned = NormRot(m.Rotation) % 2 != 0;
                    double hx = (turned ? size.D : size.W) / 2, hy = (turned ? size.W : size.D) / 2;
                    double x = m.X + .5 + dx, y = m.Y + .5 + dy;
                    box = new StationBox(x - hx, y - hy, z0, x + hx, y + hy, z0 + size.H);
                    return true;
                }
                case "hanger":
                    unsupported = "hanger envelope (sim/hangers.ts hangerBoxes) is not ported here";
                    return false;
                default:
                    unsupported = "no clearance rule for module type '" + m.Type + "'";
                    return false;
            }
        }

        static StationBox Single(StationModuleRecord m, double z0, double height) =>
            m.Axis != 0 || m.HasRailOffset
                ? OrientedRectBox(m, 1, 1, z0, z0 + height)
                : new StationBox(m.X, m.Y, z0, m.X + 1, m.Y + 1, z0 + height);

        /// <summary>True when a module's narrow-phase collision uses multi-box body volumes instead of one AABB.</summary>
        public static bool HasMultiBoxCollision(StationModuleRecord m) =>
            m != null && (StationRampRules.IsRun(m) || m.Type == "hanger" ||
                (m.Type == "roof" && m.Config.Text("variant") == "canopy") ||
                ((!StationBlockAxis.IsInteger(m.ExactRotation) || (m.Type == "track" && m.Diversion.HasValue)) &&
                 (m.Type == "track" || m.Type == "platform-edge")));

        public static List<StationBox> CollisionBoxes(StationModuleRecord m, StationBox envelope) {
            if (m != null) {
                if ((!StationBlockAxis.IsInteger(m.ExactRotation) || (m.Type == "track" && m.Diversion.HasValue)) &&
                    (m.Type == "track" || m.Type == "platform-edge")) {
                    var cells = m.Type == "track" ? TrackCells(m) : EdgeCells(m);
                    var perCell = new List<StationBox>(cells.Length);
                    for (int i = 0; i < cells.Length; i++) {
                        double cx = cells[i].X, cy = cells[i].Y;
                        perCell.Add(new StationBox(cx, cy, envelope.Z0, cx + 1, cy + 1, envelope.Z1));
                    }
                    if (perCell.Count > 0) return perCell;
                }
                if (m.Type == "roof" && m.Config.Text("variant") == "canopy") {
                    var canopy = StationRoofRules.CanopyBodyBoxes(m);
                    if (canopy.Count > 0) return canopy;
                } else if (m.Type == "hanger") {
                    var hanger = StationHangerRules.ConflictBoxes(m);
                    if (hanger.Count > 0) {
                        double minZ0 = hanger[0].Z0;
                        for (int i = 1; i < hanger.Count; i++) if (hanger[i].Z0 < minZ0) minZ0 = hanger[i].Z0;
                        double lift = envelope.Z0 - minZ0;
                        if (Math.Abs(lift) > 1e-9) {
                            for (int i = 0; i < hanger.Count; i++) {
                                var b = hanger[i];
                                hanger[i] = b.WithZ(b.Z0 + lift, b.Z1 + lift);
                            }
                        }
                        return hanger;
                    }
                } else if (StationRampRules.IsRun(m)) {
                    var body = StationRampRules.BodyBoxes(m);
                    if (body.Count > 0) return body;
                }
            }
            return new List<StationBox>(1) { envelope };
        }

        /// <summary>Union AABB of a non-empty collision box list (<c>collisionBounds</c>).</summary>
        public static StationBox CollisionBounds(IReadOnlyList<StationBox> boxes) {
            if (boxes == null || boxes.Count == 0) return default;
            if (boxes.Count == 1) return boxes[0];
            double x0 = boxes[0].X0, y0 = boxes[0].Y0, z0 = boxes[0].Z0;
            double x1 = boxes[0].X1, y1 = boxes[0].Y1, z1 = boxes[0].Z1;
            for (int i = 1; i < boxes.Count; i++) {
                var b = boxes[i];
                if (b.X0 < x0) x0 = b.X0;
                if (b.Y0 < y0) y0 = b.Y0;
                if (b.Z0 < z0) z0 = b.Z0;
                if (b.X1 > x1) x1 = b.X1;
                if (b.Y1 > y1) y1 = b.Y1;
                if (b.Z1 > z1) z1 = b.Z1;
            }
            return new StationBox(x0, y0, z0, x1, y1, z1);
        }

        /// <summary>
        /// Narrow-phase collision test between two modules' body box lists, using <c>1e-9</c>
        /// contact tolerance whenever either module is a sloped run (<c>sim/placement.ts:placementColliders</c>).
        /// </summary>
        public static bool CollisionBoxesOverlap(
            StationModuleRecord a, IReadOnlyList<StationBox> boxesA,
            StationModuleRecord b, IReadOnlyList<StationBox> boxesB) {
            if (boxesA == null || boxesB == null || boxesA.Count == 0 || boxesB.Count == 0) return false;
            double epsilon = StationRampRules.IsRun(a) || StationRampRules.IsRun(b) ? 1e-9 : 0.0;
            for (int i = 0; i < boxesA.Count; i++) {
                var ba = boxesA[i];
                for (int j = 0; j < boxesB.Count; j++) {
                    if (ba.Overlaps(boxesB[j], epsilon)) return true;
                }
            }
            return false;
        }

        /// <summary>
        /// True when a single query box (such as a track clearance volume, lift shaft, or road deck)
        /// overlaps a placed module's physical body boxes rather than only its outer AABB.
        /// </summary>
        public static bool OverlapsModuleBody(StationModuleRecord module, StationBox moduleEnvelope,
            StationBox query, double epsilon = 0.0) {
            if (moduleEnvelope.IsEmpty || query.IsEmpty) return false;
            if (!HasMultiBoxCollision(module)) return moduleEnvelope.Overlaps(query, epsilon);
            var boxes = CollisionBoxes(module, moduleEnvelope);
            double eps = StationRampRules.IsRun(module) ? Math.Max(epsilon, 1e-9) : epsilon;
            for (int i = 0; i < boxes.Count; i++) {
                if (boxes[i].Overlaps(query, eps)) return true;
            }
            return false;
        }

        /// <summary>Port of <c>pillarWidth</c>.</summary>
        public static double PillarWidth(StationModuleRecord m) => m.Config.Text("size") == "thick" ? 1 : 0.3;

        /// <summary>Port of <c>pillarOffset</c>: slim supports follow the shared in-cell cycle.</summary>
        public static void PillarOffset(StationModuleRecord m, out double x, out double y) {
            if (m.Config.Text("size") != "slim") { x = 0; y = 0; return; }
            var positions = new[,] { { 0, 0 }, { -1, 1 }, { 0, 1 }, { 1, 1 }, { -1, 0 }, { 1, 0 }, { -1, -1 }, { 0, -1 }, { 1, -1 } };
            int index = ((m.Rotation % 9) + 9) % 9;
            double width = PillarWidth(m);
            x = positions[index, 0] * (1 - width) / 2;
            y = positions[index, 1] * (1 - width) / 2;
        }

        /// <summary>Port of <c>bridgeBarrierTop</c>.</summary>
        public static double BridgeBarrierTop(string railing) =>
            railing == "none" ? 0 : railing == "sound-barrier-half" ? 2 : railing == "sound-barrier" ? 3.5 : 1.29;

        /// <summary>The wall-panel box: the run's AABB narrowed to one strip on the wall side.</summary>
        static StationBox WallPanelBox(StationModuleRecord m, IReadOnlyList<StationPoint> cells, double zLo, double zHi, double panelDepth = 0.25) {
            var box = StationBox.FromCells(cells, zLo, zHi);
            WallSide(m.Rotation, out var wx, out var wy);
            if (wx != 0)
                return wx > 0
                    ? new StationBox(box.X1 - panelDepth, box.Y0, box.Z0, box.X1, box.Y1, box.Z1)
                    : new StationBox(box.X0, box.Y0, box.Z0, box.X0 + panelDepth, box.Y1, box.Z1);
            return wy > 0
                ? new StationBox(box.X0, box.Y1 - panelDepth, box.Z0, box.X1, box.Y1, box.Z1)
                : new StationBox(box.X0, box.Y0, box.Z0, box.X1, box.Y0 + panelDepth, box.Z1);
        }

        /// <summary>
        /// The housing of a 玻璃板: a **slab on an edge** rather than a cell. A short 玻璃板 is
        /// cladding bolted to the wall behind it, so its strip hugs the wall (`WallPanelBox`); a
        /// 玻璃幕墙 stands on the floor edge like a doorway, so its strip is the rotated leading
        /// edge with no wall behind it (`GlassFrameDepth`). Either way the flush edge stays on an
        /// exact cell boundary and the air beside it stays the room's.
        /// </summary>
        static StationBox GlassEnvelope(StationModuleRecord m, double height) {
            double z0 = m.ExactZ + 1;
            double depth = GlassStandsOnFloor(m.Config) ? GlassFrameDepth : 0.25;
            if (m.Axis != 0 || m.HasRailOffset) {
                int w = m.Width > 0 ? m.Width : 1;
                return OrientedRectBox(m, w, depth, z0, z0 + height, (w - 1.0) * 0.5, depth * 0.5 - 0.5);
            }
            return WallPanelBox(m, Run(m), z0, z0 + height, depth);
        }

        /// <summary>`GLASS_FRAME.depth`  every curtain member's stand-off from the wall.</summary>
        const double GlassFrameDepth = .14;

        /// <summary>Port of <c>treeSpec(variant).height</c>.</summary>
        public static double TreeHeight(string variant) {
            switch (variant ?? "") {
                case "ash-tall": return 6.0;
                case "oak": return 5.2;
                case "camphor": return 4.2;
                case "aspen": return 5.4;
                case "pine": return 5.5;
                case "blossom": return 4.3;
                case "maple": return 4.8;
                case "bush": return 1.8;
                default: return 4.5;
            }
        }

        /// <summary>Port of <c>doorHeightOf</c>: discrete standing door height in metres (2 or 3; default 2).</summary>
        public static int DoorHeightCells(int height) => height == 3 ? 3 : 2;

        /// <summary>Port of <c>doorHeightOf(m.cfg?.height)</c>.</summary>
        public static int DoorHeightCells(ModuleConfig config) {
            if (config == null || !config.Has("height")) return 2;
            return DoorHeightCells((int)Math.Round(config.Number("height", 2)));
        }

        /// <summary>Port of <c>doorPanelHeight(m.cfg?.height)</c>: 1.99 or 2.99 m.</summary>
        public static double DoorHeight(StationModuleRecord m) => DoorHeightCells(m?.Config) - 0.01;

        /// <summary>Port of <c>counterSpec(variant).height</c>.</summary>
        public static double CounterHeight(StationModuleRecord m) {
            switch (m.Config.Text("variant")) {
                case "generic": return 1.4;
                case "cafe":
                case "cafe-pastry": return 1.5;
                default: return CheckoutHeight;
            }
        }

        // ----------------------------------------------------------- sign board

        /// <summary>
        /// Port of <c>signBoardsPanel(mountedSignBoards(mount, signBoardsOf(cfg))).w</c> in
        /// <c>sim/sign.ts</c> so <c>Metro.View</c> (<c>StationCeilingMounts.HangerSupports</c>)
        /// can check rod clearance along a hanger crossbar without taking an upward dependency on
        /// <c>Metro.App</c> or <c>Newtonsoft.Json</c>.
        /// </summary>
        public static double SignBoardWidth(ModuleConfig config) => SignBoardWidthReader.Width(config);

        static class SignBoardWidthReader {
            const float PanelMinWidth = 1f;
            const float PanelMaxWidth = 3.5f;
            const float PiecePad = 0.02f;
            const float EndPad = 0.12f;
            const float EdgePad = 0.006f;
            const float UturnWidth = 0.24f;
            const float ArrowWidth = 0.32f;
            const float LineWidth = 0.28f;
            const float IconWidth = 0.2f;
            const float TextHeight = 0.107f;
            const float TextEnScale = 0.5f;
            const int TextMax = 24;

            static readonly HashSet<string> ValidIcons = new HashSet<string>(StringComparer.Ordinal) {
                "train", "lift", "accessible", "restroom", "escalator", "stairs",
                "exit", "stop", "customer-service", "separator", "gap",
            };

            struct RawMark {
                public float X;
                public float Scale;
                public float PieceWidth;
            }

            public static bool TryReadPoint(string json, out double x, out double y) {
                x = 0;
                y = 0;
                if (string.IsNullOrEmpty(json)) return false;
                int i = SkipSpace(json, 0);
                if (i >= json.Length || json[i] != '{') return false;
                i = SkipSpace(json, i + 1);
                if (i < json.Length && json[i] == '}') return true;
                while (i < json.Length) {
                    if (json[i] != '"' || !TryReadString(json, ref i, out string key)) return false;
                    i = SkipSpace(json, i);
                    if (i >= json.Length || json[i] != ':') return false;
                    i = SkipSpace(json, i + 1);
                    if (i >= json.Length) return false;
                    if (key == "x") {
                        if (!TryReadNumberOrSkip(json, ref i, out x)) return false;
                    } else if (key == "y") {
                        if (!TryReadNumberOrSkip(json, ref i, out y)) return false;
                    } else if (!SkipValue(json, ref i)) {
                        return false;
                    }
                    i = SkipSpace(json, i);
                    if (i >= json.Length) return false;
                    if (json[i] == ',') {
                        i = SkipSpace(json, i + 1);
                        continue;
                    }
                    return json[i] == '}';
                }
                return false;
            }

            public static double Width(ModuleConfig config) {
                if (config == null) return PanelMinWidth;
                string frontJson = config.Json("front");
                string backJson = config.Json("back");
                bool hasFront = IsJsonArray(frontJson);
                bool hasBack = IsJsonArray(backJson);
                if (!hasFront && !hasBack) return PanelMinWidth;
                float front = hasFront ? FacePanelWidth(frontJson) : PanelMinWidth;
                bool wall = string.Equals(config.Text("mount"), "wall", StringComparison.Ordinal);
                float back = !wall && hasBack ? FacePanelWidth(backJson) : PanelMinWidth;
                return Math.Max(front, back);
            }

            static bool IsJsonArray(string json) {
                if (string.IsNullOrEmpty(json)) return false;
                int i = SkipSpace(json, 0);
                return i < json.Length && json[i] == '[';
            }

            static float FacePanelWidth(string json) {
                if (!TryParseArray(json, out var marks) || marks.Count == 0) return PanelMinWidth;
                var packed = Pack(marks);
                float panel = PanelWidth(packed);
                var fitted = Fit(packed, panel);
                return PanelWidth(fitted);
            }

            static RawMark[] Pack(List<RawMark> layout) {
                int count = layout.Count;
                var result = new RawMark[count];
                var order = new List<int>(count);
                for (int i = 0; i < count; i++) {
                    result[i] = layout[i];
                    if (result[i].PieceWidth > 0f) order.Add(i);
                }
                order.Sort((a, b) => {
                    int byX = result[a].X.CompareTo(result[b].X);
                    return byX != 0 ? byX : a.CompareTo(b);
                });
                var occupied = new List<(float Lo, float Hi)>(count);
                foreach (int index in order) {
                    float width = result[index].PieceWidth;
                    float centre = Math.Max(EndPad + width / 2f, Math.Min(result[index].X, PanelMaxWidth - width / 2f));
                    occupied.Sort((a, b) => a.Lo.CompareTo(b.Lo));
                    foreach (var used in occupied) {
                        if (centre - width / 2f < used.Hi && centre + width / 2f > used.Lo) centre = used.Hi + width / 2f;
                    }
                    if (centre + width / 2f > PanelMaxWidth) {
                        centre = Math.Max(EndPad + width / 2f, PanelMaxWidth - width / 2f);
                    }
                    occupied.Add((centre - width / 2f, centre + width / 2f));
                    result[index].X = centre;
                }
                return result;
            }

            static RawMark[] Fit(RawMark[] layout, float panel) {
                if (layout.Length == 0) return layout;
                float left = float.PositiveInfinity;
                float right = 0f;
                for (int i = 0; i < layout.Length; i++) {
                    float width = layout[i].PieceWidth;
                    left = Math.Min(left, layout[i].X - width / 2f);
                    right = Math.Max(right, layout[i].X + width / 2f);
                }
                float shift = panel < PanelMaxWidth && left >= EdgePad && right > panel - EdgePad
                    ? (panel - (right - left)) / 2f - left
                    : 0f;
                var result = new RawMark[layout.Length];
                for (int i = 0; i < layout.Length; i++) {
                    var mark = layout[i];
                    float width = mark.PieceWidth;
                    float half = width / 2f + EdgePad;
                    float low = half * 2f >= panel ? panel / 2f : half;
                    float high = half * 2f >= panel ? panel / 2f : panel - half;
                    mark.X = Math.Min(high, Math.Max(low, mark.X + shift));
                    result[i] = mark;
                }
                return result;
            }

            static float PanelWidth(RawMark[] layout) {
                bool any = false;
                float left = 0f;
                float right = 0f;
                for (int i = 0; i < layout.Length; i++) {
                    float width = layout[i].PieceWidth;
                    if (width <= 0f) continue;
                    float markLeft = layout[i].X - width / 2f;
                    float markRight = layout[i].X + width / 2f;
                    if (!any) { left = markLeft; right = markRight; any = true; }
                    else { left = Math.Min(left, markLeft); right = Math.Max(right, markRight); }
                }
                if (!any || right <= 0f) return PanelMinWidth;
                return ClampPanel(PanelMinWidth, Math.Max(PanelMinWidth, right - left + EndPad * 2f), PanelMaxWidth);
            }

            static float ClampPanel(float min, float want, float max) {
                const double step = 0.05;
                double rounded = Math.Floor((double)want / step + 0.5 + 1e-9) * step;
                double value = Math.Min(max, Math.Max(min, rounded));
                return (float)Math.Round(value, 3);
            }

            static float ClampedScale(float scale) {
                if (float.IsNaN(scale) || float.IsInfinity(scale)) return 1f;
                return Math.Min(2f, Math.Max(0.4f, scale));
            }

            static float ComputePieceWidth(string kind, string arrow, string icon, string text, bool hasTextString, float rawScale) {
                float scale = ClampedScale(rawScale);
                float ink;
                switch (kind) {
                    case "arrow":
                        ink = (arrow == "uturn-right" || arrow == "uturn-left" ? UturnWidth : ArrowWidth) * scale;
                        break;
                    case "line":
                        ink = LineWidth * scale;
                        break;
                    case "icon":
                        if (!ValidIcons.Contains(icon ?? "")) return -1f;
                        ink = IconWidth * scale;
                        break;
                    case "text": {
                        if (!hasTextString) return -1f;
                        var lines = TextLines(text);
                        if (lines.Length == 0) return 0f;
                        float size = TextHeight * scale;
                        ink = lines.Length == 1
                            ? EstimateTextWidth(lines[0], size * 2f * LineScale(0, lines[0]))
                            : Math.Max(
                                EstimateTextWidth(lines[0], size * LineScale(0, lines[0])),
                                EstimateTextWidth(lines[1], size * LineScale(1, lines[1])));
                        break;
                    }
                    default:
                        return -1f;
                }
                return ink <= 0f ? 0f : ink + PiecePad * 2f;
            }

            static string[] TextLines(string text) {
                var kept = new List<string>();
                foreach (var row in (text ?? "").Split(new[] { "\r\n", "\n" }, StringSplitOptions.None)) {
                    if (row.Length == 0) continue;
                    kept.Add(Prefix(row, TextMax));
                    if (kept.Count == 2) break;
                }
                return kept.ToArray();
            }

            static string Prefix(string value, int count) {
                var output = new StringBuilder();
                int taken = 0;
                for (int i = 0; i < value.Length && taken < count; i++, taken++) {
                    output.Append(value[i]);
                    if (char.IsHighSurrogate(value[i]) && i + 1 < value.Length && char.IsLowSurrogate(value[i + 1])) output.Append(value[++i]);
                }
                return output.ToString();
            }

            static bool HasCjk(string text) {
                foreach (char ch in text ?? "") {
                    int code = ch;
                    if ((code >= 0x2e80 && code <= 0x303f) || (code >= 0x3040 && code <= 0x30ff) ||
                        (code >= 0x3400 && code <= 0x4dbf) || (code >= 0x4e00 && code <= 0x9fff) ||
                        (code >= 0xf900 && code <= 0xfaff) || (code >= 0xff00 && code <= 0xffef)) return true;
                }
                return false;
            }

            static float LineScale(int index, string line) => index == 0 || HasCjk(line) ? 1f : TextEnScale;

            static float EstimateTextWidth(string text, float size) {
                float em = 0f;
                for (int i = 0; i < (text ?? "").Length; i++) {
                    int code = text[i];
                    if (char.IsHighSurrogate(text[i]) && i + 1 < text.Length && char.IsLowSurrogate(text[i + 1])) {
                        code = char.ConvertToUtf32(text, i);
                        i++;
                    }
                    if (code >= 0x2e80) em += 1f;
                    else if (code == ' ') em += 0.3f;
                    else if (code >= '0' && code <= '9') em += 0.58f;
                    else if (code >= 'A' && code <= 'Z') em += 0.68f;
                    else if (code >= 'a' && code <= 'z') em += 0.55f;
                    else em += 0.6f;
                }
                return em * size;
            }

            static bool TryParseArray(string json, out List<RawMark> marks) {
                marks = new List<RawMark>();
                int i = SkipSpace(json, 0);
                if (i >= json.Length || json[i] != '[') return false;
                i = SkipSpace(json, i + 1);
                if (i < json.Length && json[i] == ']') return true;
                while (i < json.Length) {
                    if (json[i] == '{') {
                        if (!TryParseObject(json, ref i, out var mark, out bool keep)) return false;
                        if (keep) marks.Add(mark);
                    } else {
                        if (!SkipValue(json, ref i)) return false;
                    }
                    i = SkipSpace(json, i);
                    if (i >= json.Length) return false;
                    if (json[i] == ',') {
                        i = SkipSpace(json, i + 1);
                        continue;
                    }
                    return json[i] == ']';
                }
                return false;
            }

            static bool TryParseObject(string json, ref int i, out RawMark mark, out bool keep) {
                mark = default;
                keep = false;
                string kind = "", arrow = "", icon = "", text = "";
                bool hasTextString = false;
                double x = 0, scale = 0;
                i = SkipSpace(json, i + 1);
                if (i < json.Length && json[i] == '}') {
                    i++;
                    return true;
                }
                while (i < json.Length) {
                    if (json[i] != '"' || !TryReadString(json, ref i, out string key)) return false;
                    i = SkipSpace(json, i);
                    if (i >= json.Length || json[i] != ':') return false;
                    i = SkipSpace(json, i + 1);
                    if (i >= json.Length) return false;
                    switch (key) {
                        case "kind":
                            if (json[i] == '"') { if (!TryReadString(json, ref i, out kind)) return false; }
                            else if (!SkipValue(json, ref i)) return false;
                            break;
                        case "arrow":
                            if (json[i] == '"') { if (!TryReadString(json, ref i, out arrow)) return false; }
                            else if (!SkipValue(json, ref i)) return false;
                            break;
                        case "icon":
                            if (json[i] == '"') { if (!TryReadString(json, ref i, out icon)) return false; }
                            else if (!SkipValue(json, ref i)) return false;
                            break;
                        case "text":
                            if (json[i] == '"') {
                                if (!TryReadString(json, ref i, out text)) return false;
                                hasTextString = true;
                            } else if (!SkipValue(json, ref i)) return false;
                            break;
                        case "x":
                            if (!TryReadNumberOrSkip(json, ref i, out x)) return false;
                            break;
                        case "scale":
                            if (!TryReadNumberOrSkip(json, ref i, out scale)) return false;
                            break;
                        default:
                            if (!SkipValue(json, ref i)) return false;
                            break;
                    }
                    i = SkipSpace(json, i);
                    if (i >= json.Length) return false;
                    if (json[i] == ',') {
                        i = SkipSpace(json, i + 1);
                        continue;
                    }
                    if (json[i] == '}') {
                        i++;
                        float pieceWidth = ComputePieceWidth(kind, arrow, icon, text, hasTextString, (float)scale);
                        if (pieceWidth >= 0f) {
                            mark = new RawMark { X = (float)x, Scale = (float)scale, PieceWidth = pieceWidth };
                            keep = true;
                        }
                        return true;
                    }
                    return false;
                }
                return false;
            }

            static bool TryReadNumberOrSkip(string json, ref int i, out double value) {
                value = 0;
                if (i >= json.Length) return false;
                char ch = json[i];
                if (ch != '-' && (ch < '0' || ch > '9')) return SkipValue(json, ref i);
                int start = i;
                while (i < json.Length) {
                    char c = json[i];
                    if ((c >= '0' && c <= '9') || c == '-' || c == '+' || c == '.' || c == 'e' || c == 'E') i++;
                    else break;
                }
                if (!double.TryParse(json.Substring(start, i - start), NumberStyles.Float, CultureInfo.InvariantCulture, out var parsed))
                    return false;
                value = double.IsNaN(parsed) || double.IsInfinity(parsed) ? 0 : parsed;
                return true;
            }

            static bool TryReadString(string json, ref int i, out string value) {
                value = "";
                if (i >= json.Length || json[i] != '"') return false;
                i++;
                var sb = new StringBuilder();
                while (i < json.Length) {
                    char ch = json[i++];
                    if (ch == '"') {
                        value = sb.ToString();
                        return true;
                    }
                    if (ch != '\\') {
                        sb.Append(ch);
                        continue;
                    }
                    if (i >= json.Length) return false;
                    char esc = json[i++];
                    switch (esc) {
                        case '"': sb.Append('"'); break;
                        case '\\': sb.Append('\\'); break;
                        case '/': sb.Append('/'); break;
                        case 'b': sb.Append('\b'); break;
                        case 'f': sb.Append('\f'); break;
                        case 'n': sb.Append('\n'); break;
                        case 'r': sb.Append('\r'); break;
                        case 't': sb.Append('\t'); break;
                        case 'u': {
                            if (i + 4 > json.Length) return false;
                            if (!ushort.TryParse(json.Substring(i, 4), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out ushort code))
                                return false;
                            sb.Append((char)code);
                            i += 4;
                            break;
                        }
                        default:
                            return false;
                    }
                }
                return false;
            }

            static bool SkipValue(string json, ref int i) {
                i = SkipSpace(json, i);
                if (i >= json.Length) return false;
                char ch = json[i];
                if (ch == '"') return TryReadString(json, ref i, out _);
                if (ch == '{') {
                    i = SkipSpace(json, i + 1);
                    if (i < json.Length && json[i] == '}') { i++; return true; }
                    while (i < json.Length) {
                        if (!TryReadString(json, ref i, out _)) return false;
                        i = SkipSpace(json, i);
                        if (i >= json.Length || json[i] != ':') return false;
                        i++;
                        if (!SkipValue(json, ref i)) return false;
                        i = SkipSpace(json, i);
                        if (i >= json.Length) return false;
                        if (json[i] == ',') { i = SkipSpace(json, i + 1); continue; }
                        if (json[i] == '}') { i++; return true; }
                        return false;
                    }
                    return false;
                }
                if (ch == '[') {
                    i = SkipSpace(json, i + 1);
                    if (i < json.Length && json[i] == ']') { i++; return true; }
                    while (i < json.Length) {
                        if (!SkipValue(json, ref i)) return false;
                        i = SkipSpace(json, i);
                        if (i >= json.Length) return false;
                        if (json[i] == ',') { i = SkipSpace(json, i + 1); continue; }
                        if (json[i] == ']') { i++; return true; }
                        return false;
                    }
                    return false;
                }
                int start = i;
                while (i < json.Length) {
                    char c = json[i];
                    if (c == ',' || c == ']' || c == '}' || char.IsWhiteSpace(c)) break;
                    i++;
                }
                return i > start;
            }

            static int SkipSpace(string json, int i) {
                while (i < json.Length && char.IsWhiteSpace(json[i])) i++;
                return i;
            }
        }
    }
}

using System;
using System.Collections.Generic;
using Metro.Sim;

namespace Metro.Build {
    public enum ParkingArrangement {
        Perpendicular,
        Parallel,
        Angled,
        Bike,
        Plain,
    }

    public enum ParkingVehicleDensity {
        None,
        Sparse,
        Medium,
        Dense,
    }

    public readonly struct ParkingLine {
        public readonly double X0, Y0, X1, Y1, Width;
        public ParkingLine(double x0, double y0, double x1, double y1, double width) {
            X0 = x0; Y0 = y0; X1 = x1; Y1 = y1; Width = width;
        }
    }

    public readonly struct ParkingWheelStop {
        public readonly double Cx, Cy, AngleDeg, Length;
        public ParkingWheelStop(double cx, double cy, double angleDeg, double length) {
            Cx = cx; Cy = cy; AngleDeg = angleDeg; Length = length;
        }
    }

    public readonly struct ParkingArrow {
        public readonly double Cx, Cy, AngleDeg, Length;
        public ParkingArrow(double cx, double cy, double angleDeg, double length) {
            Cx = cx; Cy = cy; AngleDeg = angleDeg; Length = length;
        }
    }

    public readonly struct ParkingAisle {
        public readonly double U0, V0, U1, V1;
        public ParkingAisle(double u0, double v0, double u1, double v1) {
            U0 = u0; V0 = v0; U1 = u1; V1 = v1;
        }
    }

    public readonly struct ParkingStall {
        public readonly double Cx, Cy, Length, Width, AngleDeg;
        public readonly bool IsBike;
        public readonly int FacingSign;
        public ParkingStall(double cx, double cy, double length, double width, double angleDeg, bool isBike, int facingSign) {
            Cx = cx; Cy = cy; Length = length; Width = width; AngleDeg = angleDeg; IsBike = isBike; FacingSign = facingSign;
        }
    }

    public sealed class ParkingLotPlan {
        public readonly int W;
        public readonly int D;
        public readonly ParkingArrangement Arrangement;
        public readonly bool Lines;
        public readonly List<ParkingStall> Stalls = new List<ParkingStall>();
        public readonly List<ParkingLine> WhiteLines = new List<ParkingLine>();
        public readonly List<ParkingLine> YellowLines = new List<ParkingLine>();
        public readonly List<ParkingWheelStop> WheelStops = new List<ParkingWheelStop>();
        public readonly List<ParkingArrow> Arrows = new List<ParkingArrow>();
        public readonly List<ParkingAisle> Aisles = new List<ParkingAisle>();

        public ParkingLotPlan(int w, int d, ParkingArrangement arrangement, bool lines) {
            W = w; D = d; Arrangement = arrangement; Lines = lines;
        }
    }

    public readonly struct ParkingVehicleSpawn {
        public readonly string Variant;
        public readonly int X, Y, Z, W, D, Rot, Axis;
        public readonly bool HasRailOffset;
        public readonly double RailOffsetX, RailOffsetY;

        public ParkingVehicleSpawn(string variant, int x, int y, int z, int w, int d, int rot, int axis,
            bool hasRailOffset, double railOffsetX, double railOffsetY) {
            Variant = variant; X = x; Y = y; Z = z; W = w; D = d; Rot = rot; Axis = axis;
            HasRailOffset = hasRailOffset; RailOffsetX = railOffsetX; RailOffsetY = railOffsetY;
        }
    }

    /// <summary>
    /// Exact C# port of <c>game/src/sim/parkingLot.ts</c>: realistic parking lot
    /// arrangements (perpendicular, parallel, 45° angled, bike/moped, plain asphalt),
    /// deterministic parked-vehicle population, road curb-cut mouth detection, and
    /// parking gate width/height specs.
    /// </summary>
    public static class StationParkingLot {
        public const double ParkingLotHeight = 0.024;
        public const double BikeStallPitch = 0.85;
        public const int DefaultParkingGateWidth = 4;
        public const int ParkingGateDepth = 1;
        public const double ParkingGateHeightClosed = 1.55;
        public const double ParkingGateHeightOpen = 3.85;

        /// <summary>Weighted passenger car pool (20 entries) for car stalls and roadside parking bays (zero buses/trucks).</summary>
        public static readonly string[] CarPool = {
            "sedan", "sedan", "sedan", "sedan-red", "sedan-red",
            "suv", "suv", "suv", "suv-blue", "suv-blue",
            "mpv", "mpv", "mpv-black",
            "taxi", "taxi", "taxi-yellow",
            "offroad", "offroad-green",
            "minivan", "minivan-blue",
        };

        /// <summary>Weighted unoccupied two-wheeler pool (10 entries) for bike/moped parking bays (never -rider).</summary>
        public static readonly string[] BikePool = {
            "moped", "moped", "moped", "moped-yellow", "moped-yellow",
            "bicycle", "bicycle", "bicycle", "bicycle-red", "bicycle-red",
        };

        public static ParkingArrangement ParseArrangement(string value) {
            if (string.Equals(value, "parallel", StringComparison.Ordinal)) return ParkingArrangement.Parallel;
            if (string.Equals(value, "angled", StringComparison.Ordinal)) return ParkingArrangement.Angled;
            if (string.Equals(value, "bike", StringComparison.Ordinal)) return ParkingArrangement.Bike;
            if (string.Equals(value, "plain", StringComparison.Ordinal)) return ParkingArrangement.Plain;
            return ParkingArrangement.Perpendicular;
        }

        public static string ArrangementKey(ParkingArrangement arrangement) {
            switch (arrangement) {
                case ParkingArrangement.Parallel: return "parallel";
                case ParkingArrangement.Angled: return "angled";
                case ParkingArrangement.Bike: return "bike";
                case ParkingArrangement.Plain: return "plain";
                default: return "perpendicular";
            }
        }

        public static bool SupportsLines(ParkingArrangement arrangement) => arrangement != ParkingArrangement.Plain;

        public static (int DefaultW, int DefaultD) DefaultSize(ParkingArrangement arrangement) {
            switch (arrangement) {
                case ParkingArrangement.Parallel: return (6, 3);
                case ParkingArrangement.Angled: return (5, 5);
                case ParkingArrangement.Bike: return (3, 2);
                case ParkingArrangement.Plain: return (1, 1);
                default: return (3, 5);
            }
        }

        public static bool IsParkingLotPalette(string id) {
            if (string.IsNullOrEmpty(id)) return false;
            return id == "parking-lot" || id == "parking-lot-perpendicular" || id == "parking-lot-parallel"
                || id == "parking-lot-angled" || id == "parking-lot-bike" || id == "parking-lot-plain";
        }

        public static ParkingArrangement ArrangementFromPaletteId(string id) {
            if (id != null && id.StartsWith("parking-lot-", StringComparison.Ordinal))
                return ParseArrangement(id.Substring("parking-lot-".Length));
            return ParkingArrangement.Perpendicular;
        }

        public static ParkingVehicleDensity ParseDensity(string value) {
            if (string.Equals(value, "none", StringComparison.Ordinal)) return ParkingVehicleDensity.None;
            if (string.Equals(value, "sparse", StringComparison.Ordinal)) return ParkingVehicleDensity.Sparse;
            if (string.Equals(value, "dense", StringComparison.Ordinal)) return ParkingVehicleDensity.Dense;
            return ParkingVehicleDensity.Medium;
        }

        public static double FillRate(ParkingVehicleDensity density) {
            switch (density) {
                case ParkingVehicleDensity.None: return 0.0;
                case ParkingVehicleDensity.Sparse: return 0.35;
                case ParkingVehicleDensity.Dense: return 0.90;
                default: return 0.65;
            }
        }

        public static int NormalizeGateWidth(int width) => width == 3 || width == 4 || width == 6 ? width : DefaultParkingGateWidth;
        public static double GateHeight(bool open) => open ? ParkingGateHeightOpen : ParkingGateHeightClosed;

        public static bool LinesEnabled(ParkingArrangement arrangement, bool lines) => SupportsLines(arrangement) && lines;

        public static uint Hash(int a, int b, int c, int seed, int salt = 0) {
            unchecked {
                uint h = (uint)seed ^ ((uint)salt * 0x9e3779b1u);
                h = (h ^ (uint)a) * 0x85ebca6bu;
                h = (h ^ (uint)b) * 0xc2b2ae35u;
                h = (h ^ (uint)c) * 0x27d4eb2du;
                h ^= h >> 15;
                h *= 0x2c1b3c6du;
                h ^= h >> 12;
                h *= 0x297a2d39u;
                h ^= h >> 15;
                return h;
            }
        }

        static double HashFloat(uint h) => (h >> 8) / 16777216.0;

        readonly struct RowBand {
            public readonly bool IsAisle;
            public readonly double V0, V1;
            public readonly int OpenDir;
            public RowBand(bool isAisle, double v0, double v1, int openDir) {
                IsAisle = isAisle; V0 = v0; V1 = v1; OpenDir = openDir;
            }
        }

        static List<RowBand> PackRowBands(double d, double rowDepth, double aisleDepth) {
            var bands = new List<RowBand>();
            if (d < rowDepth) return bands;
            if (d < rowDepth * 2) {
                bands.Add(new RowBand(false, 0, rowDepth, 1));
                if (d - rowDepth >= aisleDepth) bands.Add(new RowBand(true, rowDepth, rowDepth + aisleDepth, 1));
                else if (aisleDepth >= 4 && d - rowDepth >= 4) bands.Add(new RowBand(true, rowDepth, rowDepth + 4, 1));
                return bands;
            }
            if (d < rowDepth + aisleDepth) {
                bands.Add(new RowBand(false, 0, rowDepth, -1));
                bands.Add(new RowBand(false, rowDepth, rowDepth * 2, 1));
                return bands;
            }
            if (d < rowDepth * 2 + aisleDepth) {
                bands.Add(new RowBand(false, 0, rowDepth, 1));
                bands.Add(new RowBand(true, rowDepth, rowDepth + aisleDepth, 1));
                return bands;
            }

            double v = 0;
            bool first = true;
            while (v < d) {
                double rem = d - v;
                if (first) {
                    bands.Add(new RowBand(false, v, v + rowDepth, 1)); v += rowDepth;
                    bands.Add(new RowBand(true, v, v + aisleDepth, 1)); v += aisleDepth;
                    bands.Add(new RowBand(false, v, v + rowDepth, -1)); v += rowDepth;
                    first = false;
                } else if (rem >= rowDepth * 2 + aisleDepth) {
                    bands.Add(new RowBand(false, v, v + rowDepth, 1)); v += rowDepth;
                    bands.Add(new RowBand(true, v, v + aisleDepth, 1)); v += aisleDepth;
                    bands.Add(new RowBand(false, v, v + rowDepth, -1)); v += rowDepth;
                } else if (rem >= rowDepth + aisleDepth) {
                    bands.Add(new RowBand(false, v, v + rowDepth, 1)); v += rowDepth;
                    bands.Add(new RowBand(true, v, v + aisleDepth, 1)); v += aisleDepth;
                } else if (rem >= rowDepth) {
                    bands.Add(new RowBand(false, v, v + rowDepth, 1)); v += rowDepth;
                } else {
                    break;
                }
            }
            return bands;
        }

        static double GridBandOffset(int total, double used, bool flushHighEdge = false) {
            int rem = Math.Max(0, total - (int)Math.Round(used));
            return flushHighEdge && rem == 1 ? 1.0 : (rem / 2);
        }

        static void AddDashedLine(List<ParkingLine> target, double x0, double y0, double x1, double y1, double width, double dash, double gap) {
            double dx = x1 - x0, dy = y1 - y0;
            double total = Math.Sqrt(dx * dx + dy * dy);
            if (total < 0.2) return;
            double ux = dx / total, uy = dy / total;
            double step = dash + gap;
            for (double t = 0.5; t < total - 0.5; t += step) {
                double t1 = Math.Min(total - 0.5, t + dash);
                if (t1 - t < 0.25) break;
                target.Add(new ParkingLine(x0 + ux * t, y0 + uy * t, x0 + ux * t1, y0 + uy * t1, width));
            }
        }

        static void AddAisleDetails(ParkingAisle aisle, bool lines, bool twoWay, ParkingLotPlan plan) {
            plan.Aisles.Add(aisle);
            if (!lines) return;
            double len = aisle.U1 - aisle.U0;
            double width = aisle.V1 - aisle.V0;
            double midV = (aisle.V0 + aisle.V1) * 0.5;
            if (twoWay && width >= 5.5 && len >= 4) {
                AddDashedLine(plan.YellowLines, aisle.U0 + 0.5, midV, aisle.U1 - 0.5, midV, 0.12, 1.8, 1.8);
                int count = Math.Max(1, (int)Math.Floor(len / 9.0));
                for (int i = 0; i < count; i++) {
                    double cx = aisle.U0 + ((i + 0.5) / count) * len;
                    plan.Arrows.Add(new ParkingArrow(cx, aisle.V0 + width * 0.28, 0, 2.2));
                    plan.Arrows.Add(new ParkingArrow(cx, aisle.V0 + width * 0.72, 180, 2.2));
                }
            } else if (width >= 2.8 && len >= 4) {
                int count = Math.Max(1, (int)Math.Floor(len / 8.0));
                for (int i = 0; i < count; i++) {
                    double cx = aisle.U0 + ((i + 0.5) / count) * len;
                    plan.Arrows.Add(new ParkingArrow(cx, midV, 0, 2.0));
                }
            }
        }

        public static ParkingLotPlan Plan(int w, int d, ParkingArrangement arrangement, bool lines) {
            int W = Math.Max(1, w);
            int D = Math.Max(1, d);
            bool drawLines = LinesEnabled(arrangement, lines);
            var plan = new ParkingLotPlan(W, D, arrangement, drawLines);
            const double stripe = 0.13;

            if (arrangement == ParkingArrangement.Perpendicular || arrangement == ParkingArrangement.Plain) {
                const int stallW = 3, stallD = 5, aisleD = 6;
                int cols = W / stallW;
                double uOff = (W - cols * stallW) / 2;
                var bands = PackRowBands(D, stallD, aisleD);
                double vUsed = bands.Count > 0 ? bands[bands.Count - 1].V1 : 0;
                double vOff = GridBandOffset(D, vUsed, bands.Count > 0 && bands[bands.Count - 1].IsAisle);
                if (cols > 0) {
                    foreach (var band in bands) {
                        double v0 = vOff + band.V0, v1 = vOff + band.V1;
                        if (band.IsAisle) { AddAisleDetails(new ParkingAisle(0, v0, W, v1), drawLines, true, plan); continue; }
                        double rowU0 = uOff, rowU1 = uOff + cols * stallW;
                        double vRear = band.OpenDir == 1 ? v0 + 0.08 : v1 - 0.08;
                        if (drawLines) {
                            plan.WhiteLines.Add(new ParkingLine(rowU0, vRear, rowU1, vRear, stripe));
                            for (int c = 0; c <= cols; c++) {
                                double x = rowU0 + c * stallW;
                                plan.WhiteLines.Add(new ParkingLine(x, v0 + 0.08, x, v1 - 0.08, stripe));
                            }
                        }
                        for (int c = 0; c < cols; c++) {
                            double cx = rowU0 + (c + 0.5) * stallW;
                            double cy = (v0 + v1) * 0.5;
                            plan.Stalls.Add(new ParkingStall(cx, cy, 5, 2, 90, false, band.OpenDir));
                            if (drawLines) {
                                double stopY = band.OpenDir == 1 ? v0 + 0.88 : v1 - 0.88;
                                plan.WheelStops.Add(new ParkingWheelStop(cx, stopY, 0, 1.75));
                            }
                        }
                    }
                }
            } else if (arrangement == ParkingArrangement.Parallel) {
                const int stallL = 6, stallD = 3, aisleD = 3;
                int cols = W / stallL;
                double uOff = (W - cols * stallL) / 2;
                var bands = PackRowBands(D, stallD, aisleD);
                double vUsed = bands.Count > 0 ? bands[bands.Count - 1].V1 : 0;
                double vOff = GridBandOffset(D, vUsed, bands.Count > 0 && bands[bands.Count - 1].IsAisle);
                if (cols > 0) {
                    foreach (var band in bands) {
                        double v0 = vOff + band.V0, v1 = vOff + band.V1;
                        if (band.IsAisle) { AddAisleDetails(new ParkingAisle(0, v0, W, v1), drawLines, false, plan); continue; }
                        double rowU0 = uOff, rowU1 = uOff + cols * stallL;
                        double vRear = band.OpenDir == 1 ? v0 + 0.08 : v1 - 0.08;
                        double vFront = band.OpenDir == 1 ? v1 - 0.08 : v0 + 0.08;
                        int tickDir = band.OpenDir == 1 ? -1 : 1;
                        if (drawLines) {
                            plan.WhiteLines.Add(new ParkingLine(rowU0, vRear, rowU1, vRear, stripe));
                            for (int c = 0; c <= cols; c++) {
                                double x = rowU0 + c * stallL;
                                plan.WhiteLines.Add(new ParkingLine(x, v0 + 0.08, x, v1 - 0.08, stripe));
                                if (c < cols) plan.WhiteLines.Add(new ParkingLine(x, vFront, x + 0.9, vFront, stripe));
                                if (c > 0) plan.WhiteLines.Add(new ParkingLine(x - 0.9, vFront, x, vFront, stripe));
                            }
                            plan.WhiteLines.Add(new ParkingLine(rowU0, vFront, rowU0, vFront + tickDir * 0.5, stripe));
                            plan.WhiteLines.Add(new ParkingLine(rowU1, vFront, rowU1, vFront + tickDir * 0.5, stripe));
                        }
                        for (int c = 0; c < cols; c++) {
                            double cx = rowU0 + (c + 0.5) * stallL;
                            double cy = (v0 + v1) * 0.5;
                            plan.Stalls.Add(new ParkingStall(cx, cy, 5, 2, 0, false, 1));
                        }
                    }
                }
            } else if (arrangement == ParkingArrangement.Angled) {
                const int pitch = 4, stallSpanU = 5, stallD = 5, aisleD = 4;
                int cols = W >= stallSpanU ? (W - stallSpanU) / pitch + 1 : 0;
                int rowLen = cols > 0 ? stallSpanU + (cols - 1) * pitch : 0;
                double uOff = (W - rowLen) / 2;
                var bands = PackRowBands(D, stallD, aisleD);
                double vUsed = bands.Count > 0 ? bands[bands.Count - 1].V1 : 0;
                double vOff = GridBandOffset(D, vUsed, bands.Count > 0 && bands[bands.Count - 1].IsAisle);
                if (cols > 0) {
                    foreach (var band in bands) {
                        double v0 = vOff + band.V0, v1 = vOff + band.V1;
                        if (band.IsAisle) { AddAisleDetails(new ParkingAisle(0, v0, W, v1), drawLines, false, plan); continue; }
                        double angleDeg = band.OpenDir == 1 ? 45.0 : 135.0;
                        double rad = angleDeg * Math.PI / 180.0;
                        double fx = Math.Cos(rad), fy = Math.Sin(rad);
                        const double halfLen = 2.38;
                        if (drawLines) {
                            double vRear = band.OpenDir == 1 ? v0 + 0.08 : v1 - 0.08;
                            double uMin = Math.Max(0.08, uOff + 0.08);
                            double uMax = Math.Min(W - 0.08, uOff + rowLen - 0.08);
                            double vMin = v0 + 0.08, vMax = v1 - 0.08;
                            plan.WhiteLines.Add(new ParkingLine(uMin, vRear, uMax, vRear, stripe));
                            for (int c = 0; c <= cols; c++) {
                                double baseX = uOff + 0.5 + c * pitch;
                                double baseY = (v0 + v1) * 0.5;
                                double tx0 = (uMin - baseX) / fx, tx1 = (uMax - baseX) / fx;
                                double ty0 = (vMin - baseY) / fy, ty1 = (vMax - baseY) / fy;
                                double tLo = Math.Max(-halfLen, Math.Max(Math.Min(tx0, tx1), Math.Min(ty0, ty1)));
                                double tHi = Math.Min(halfLen, Math.Min(Math.Max(tx0, tx1), Math.Max(ty0, ty1)));
                                if (tHi - tLo > 0.5) {
                                    plan.WhiteLines.Add(new ParkingLine(baseX + fx * tLo, baseY + fy * tLo, baseX + fx * tHi, baseY + fy * tHi, stripe));
                                }
                            }
                        }
                        for (int c = 0; c < cols; c++) {
                            double cx = uOff + 2.5 + c * pitch;
                            double cy = (v0 + v1) * 0.5;
                            plan.Stalls.Add(new ParkingStall(cx, cy, 5, 2, angleDeg, false, band.OpenDir));
                            if (drawLines) {
                                const double rearT = -1.55;
                                plan.WheelStops.Add(new ParkingWheelStop(cx + fx * rearT, cy + fy * rearT, angleDeg + 90.0, 1.65));
                            }
                        }
                    }
                }
            } else if (arrangement == ParkingArrangement.Bike) {
                const double stallPitch = BikeStallPitch;
                const int stallD = 2, aisleD = 2;
                int cols = Math.Max(1, (int)Math.Floor((W - 0.16) / stallPitch));
                double usedW = cols * stallPitch;
                double uOff = (W - usedW) * 0.5;
                var bands = PackRowBands(D, stallD, aisleD);
                double vUsed = bands.Count > 0 ? bands[bands.Count - 1].V1 : 0;
                double vOff = GridBandOffset(D, vUsed, bands.Count > 0 && bands[bands.Count - 1].IsAisle);
                if (cols > 0) {
                    foreach (var band in bands) {
                        double v0 = vOff + band.V0, v1 = vOff + band.V1;
                        if (band.IsAisle) { plan.Aisles.Add(new ParkingAisle(0, v0, W, v1)); continue; }
                        const double rowU0 = 0.08;
                        double rowU1 = W - 0.08;
                        if (drawLines) {
                            plan.WhiteLines.Add(new ParkingLine(rowU0, v0 + 0.08, rowU1, v0 + 0.08, 0.11));
                            plan.WhiteLines.Add(new ParkingLine(rowU0, v1 - 0.08, rowU1, v1 - 0.08, 0.11));
                            plan.WhiteLines.Add(new ParkingLine(rowU0, v0 + 0.08, rowU0, v1 - 0.08, 0.11));
                            plan.WhiteLines.Add(new ParkingLine(rowU1, v0 + 0.08, rowU1, v1 - 0.08, 0.11));
                            for (int c = 3; c < W - 0.5; c += 3) {
                                plan.WhiteLines.Add(new ParkingLine(c, v0 + 0.12, c, v1 - 0.12, 0.09));
                            }
                            double accentY = band.OpenDir == 1 ? v0 + 0.24 : v1 - 0.24;
                            plan.YellowLines.Add(new ParkingLine(rowU0 + 0.12, accentY, rowU1 - 0.12, accentY, 0.08));
                        }
                        for (int c = 0; c < cols; c++) {
                            double cx = uOff + (c + 0.5) * stallPitch;
                            double cy = (v0 + v1) * 0.5;
                            plan.Stalls.Add(new ParkingStall(cx, cy, 2, stallPitch, 90, true, band.OpenDir));
                        }
                    }
                }
            }
            return plan;
        }

        public static void WorldPoint(int x, int y, int rot, int axis, bool hasRailOffset, double railOffsetX, double railOffsetY,
            double u, double v, out double wx, out double wy) {
            double lx = u - 0.5;
            double ly = v - 0.5;
            double yawRad = (rot * 90.0 + axis) * Math.PI / 180.0;
            double c = Math.Cos(yawRad), s = Math.Sin(yawRad);
            double ox = hasRailOffset ? railOffsetX : 0.0;
            double oy = hasRailOffset ? railOffsetY : 0.0;
            wx = x + 0.5 + ox + lx * c - ly * s;
            wy = y + 0.5 + oy + lx * s + ly * c;
        }

        public static void WorldBounds(int x, int y, int w, int d, int rot, int axis, bool hasRailOffset, double railOffsetX, double railOffsetY,
            out double x0, out double y0, out double x1, out double y1) {
            int W = Math.Max(1, w), D = Math.Max(1, d);
            WorldPoint(x, y, rot, axis, hasRailOffset, railOffsetX, railOffsetY, 0, 0, out double p0x, out double p0y);
            WorldPoint(x, y, rot, axis, hasRailOffset, railOffsetX, railOffsetY, W, 0, out double p1x, out double p1y);
            WorldPoint(x, y, rot, axis, hasRailOffset, railOffsetX, railOffsetY, W, D, out double p2x, out double p2y);
            WorldPoint(x, y, rot, axis, hasRailOffset, railOffsetX, railOffsetY, 0, D, out double p3x, out double p3y);
            x0 = Math.Min(Math.Min(p0x, p1x), Math.Min(p2x, p3x));
            x1 = Math.Max(Math.Max(p0x, p1x), Math.Max(p2x, p3x));
            y0 = Math.Min(Math.Min(p0y, p1y), Math.Min(p2y, p3y));
            y1 = Math.Max(Math.Max(p0y, p1y), Math.Max(p2y, p3y));
        }

        public static void WorldBounds(StationModuleRecord m, out double x0, out double y0, out double x1, out double y1) {
            WorldBounds(m.X, m.Y, m.Width, m.Depth, m.Rotation, m.Axis, m.HasRailOffset, m.RailOffsetX, m.RailOffsetY,
                out x0, out y0, out x1, out y1);
        }

        public static void WorldBounds(ModuleFacts m, out double x0, out double y0, out double x1, out double y1) {
            WorldBounds(m.X, m.Y, m.Width, m.Depth, m.Rotation, m.Axis, m.HasRailOffset, m.RailOffsetX, m.RailOffsetY,
                out x0, out y0, out x1, out y1);
        }

        public static ParkingVehicleSpawn CreateCentredVehicle(string variant, int w, int d, int z,
            double worldCx, double worldCy, double totalYawDeg) {
            int normDeg = (((int)Math.Round(totalYawDeg) % 360) + 360) % 360;
            int rot = (normDeg / 90) % 4;
            int axis = StationBlockAxis.AxisDegrees(normDeg % 90);
            double yawRad = normDeg * Math.PI / 180.0;
            double c = Math.Cos(yawRad), s = Math.Sin(yawRad);
            double halfW = (w - 1) * 0.5, halfD = (d - 1) * 0.5;
            double pivotX = worldCx - (halfW * c - halfD * s);
            double pivotY = worldCy - (halfW * s + halfD * c);
            int x = (int)Math.Floor(pivotX);
            int y = (int)Math.Floor(pivotY);
            double rx = pivotX - (x + 0.5);
            double ry = pivotY - (y + 0.5);
            bool hasOffset = Math.Abs(rx) > 1e-6 || Math.Abs(ry) > 1e-6;
            return new ParkingVehicleSpawn(variant, x, y, z, w, d, rot, axis, hasOffset, rx, ry);
        }

        public static List<ParkingVehicleSpawn> PlanVehicles(
            int x, int y, int z, int w, int d, int rot, int axis, bool hasRailOffset, double railOffsetX, double railOffsetY,
            ParkingArrangement arrangement, bool lines, ParkingVehicleDensity density, int seed) {
            var result = new List<ParkingVehicleSpawn>();
            double rate = FillRate(density);
            if (rate <= 0) return result;
            var plan = Plan(w, d, arrangement, lines);
            if (plan.Stalls.Count == 0) return result;
            double lotYawDeg = rot * 90.0 + axis;
            for (int i = 0; i < plan.Stalls.Count; i++) {
                var stall = plan.Stalls[i];
                double roll = HashFloat(Hash(x + i * 17, y + i * 31, z, seed, 1));
                bool occupied = plan.Stalls.Count == 1 && rate >= 0.6 ? true : roll < rate;
                if (!occupied) continue;
                var pool = stall.IsBike ? BikePool : CarPool;
                uint vHash = Hash(x + i * 13, y + i * 29, z, seed, 2);
                string variant = pool[vHash % (uint)pool.Length];
                int vw = stall.IsBike ? 2 : 5;
                int vd = stall.IsBike ? 1 : 2;
                double flipRoll = HashFloat(Hash(x + i * 7, y + i * 41, z, seed, 3));
                double headingDeg = stall.AngleDeg;
                if (plan.Arrangement == ParkingArrangement.Perpendicular || plan.Arrangement == ParkingArrangement.Plain) {
                    bool backedIn = flipRoll < 0.72;
                    headingDeg = stall.AngleDeg + ((stall.FacingSign == 1) == backedIn ? 0.0 : 180.0);
                } else if (plan.Arrangement == ParkingArrangement.Angled) {
                    bool noseIn = flipRoll < 0.85;
                    headingDeg = stall.AngleDeg + (noseIn ? 180.0 : 0.0);
                } else if (plan.Arrangement == ParkingArrangement.Bike) {
                    headingDeg = stall.AngleDeg + (flipRoll < 0.65 ? 0.0 : 180.0);
                } else {
                    headingDeg = stall.AngleDeg + (flipRoll < 0.85 ? 0.0 : 180.0);
                }
                WorldPoint(x, y, rot, axis, hasRailOffset, railOffsetX, railOffsetY, stall.Cx, stall.Cy, out double wx, out double wy);
                result.Add(CreateCentredVehicle(variant, vw, vd, z, wx, wy, lotYawDeg + headingDeg));
            }
            return result;
        }

        public static List<(double Lo, double Hi)> RoadMouthIntervals(
            StationRoadRecord road, IReadOnlyList<StationModuleRecord> neighbours, int sideIdx) {
            var outList = new List<(double Lo, double Hi)>();
            if (road == null || neighbours == null) return outList;
            var layout = StationRoadLayout.Layout(road);
            double worldCross = layout.AcrossX ? road.X : road.Y;
            double worldOrigin = layout.AcrossX ? road.Y : road.X;
            double edgeCross = sideIdx == 0 ? worldCross : worldCross + layout.Width;
            for (int i = 0; i < neighbours.Count; i++) {
                var m = neighbours[i];
                if (m == null || (m.Type != "parking-lot" && m.Type != "parking-gate") || Math.Abs(m.Z - road.Z) > 1e-4) continue;
                WorldBounds(m, out double x0, out double y0, out double x1, out double y1);
                double c0 = layout.AcrossX ? x0 : y0;
                double c1 = layout.AcrossX ? x1 : y1;
                bool touches = sideIdx == 0
                    ? (c1 >= edgeCross - 0.2 && c1 <= edgeCross + 0.25 && c0 < edgeCross - 0.05)
                    : (c0 <= edgeCross + 0.2 && c0 >= edgeCross - 0.25 && c1 > edgeCross + 0.05);
                if (!touches) continue;
                double a0 = Math.Max(0.0, (layout.AcrossX ? y0 : x0) - worldOrigin);
                double a1 = Math.Min(layout.Length, (layout.AcrossX ? y1 : x1) - worldOrigin);
                if (a1 - a0 >= 0.9) outList.Add((a0, a1));
            }
            return outList;
        }

        public static List<StationModuleRecord> ParkedVehiclesOnLots(
            IReadOnlyList<StationModuleRecord> modules, IReadOnlyList<StationModuleRecord> lots) {
            var outList = new List<StationModuleRecord>();
            if (modules == null || lots == null || lots.Count == 0) return outList;
            var frames = new (int Z, int W, int D, double O0x, double O0y, double Ux, double Uy, double Vx, double Vy)[lots.Count];
            int fc = 0;
            for (int i = 0; i < lots.Count; i++) {
                var lot = lots[i];
                if (lot == null || lot.Type != "parking-lot") continue;
                WorldPoint(lot.X, lot.Y, lot.Rotation, lot.Axis, lot.HasRailOffset, lot.RailOffsetX, lot.RailOffsetY, 0, 0, out double o0x, out double o0y);
                WorldPoint(lot.X, lot.Y, lot.Rotation, lot.Axis, lot.HasRailOffset, lot.RailOffsetX, lot.RailOffsetY, 1, 0, out double o1x, out double o1y);
                WorldPoint(lot.X, lot.Y, lot.Rotation, lot.Axis, lot.HasRailOffset, lot.RailOffsetX, lot.RailOffsetY, 0, 1, out double v1x, out double v1y);
                frames[fc++] = (lot.Z, Math.Max(1, lot.Width), Math.Max(1, lot.Depth), o0x, o0y, o1x - o0x, o1y - o0y, v1x - o0x, v1y - o0y);
            }
            if (fc == 0) return outList;
            for (int i = 0; i < modules.Count; i++) {
                var m = modules[i];
                if (m == null || m.Type != "parked-vehicle") continue;
                WorldPoint(m.X, m.Y, m.Rotation, m.Axis, m.HasRailOffset, m.RailOffsetX, m.RailOffsetY,
                    Math.Max(1, m.Width) * 0.5, Math.Max(1, m.Depth) * 0.5, out double cx, out double cy);
                for (int fi = 0; fi < fc; fi++) {
                    var f = frames[fi];
                    if (m.Z != f.Z) continue;
                    double rx = cx - f.O0x, ry = cy - f.O0y;
                    double lu = rx * f.Ux + ry * f.Uy;
                    double lv = rx * f.Vx + ry * f.Vy;
                    if (lu >= -0.35 && lu <= f.W + 0.35 && lv >= -0.35 && lv <= f.D + 0.35) {
                        outList.Add(m);
                        break;
                    }
                }
            }
            return outList;
        }

        public readonly struct ParkingRoadAisleExit {
            public readonly double X, Y, MouthX, MouthY, Nx, Ny, Width;
            public ParkingRoadAisleExit(double x, double y, double mouthX, double mouthY, double nx, double ny, double width) {
                X = x; Y = y; MouthX = mouthX; MouthY = mouthY; Nx = nx; Ny = ny; Width = width;
            }
        }

        public readonly struct ParkingRoadNode {
            public readonly double X, Y, Z, MouthX, MouthY, Nx, Ny, Width;
            public readonly string LotId;
            public readonly StationModuleRecord Lot;
            public ParkingRoadNode(double x, double y, double z, double mouthX, double mouthY, double nx, double ny, double width, string lotId, StationModuleRecord lot) {
                X = x; Y = y; Z = z; MouthX = mouthX; MouthY = mouthY; Nx = nx; Ny = ny; Width = width; LotId = lotId; Lot = lot;
            }
        }

        static ParkingRoadAisleExit MakeExit(bool cardinalLot, double ax, double ay, double bx, double by, double nx, double ny, double width) {
            double mx = (ax + bx) * 0.5, my = (ay + by) * 0.5;
            double x = mx, y = my;
            if (cardinalLot) {
                int wInt = Math.Max(1, (int)Math.Round(width, MidpointRounding.AwayFromZero));
                if (Math.Abs(nx) > 0.5) {
                    double minY = Math.Round(Math.Min(ay, by), MidpointRounding.AwayFromZero);
                    x = Math.Round(mx, MidpointRounding.AwayFromZero);
                    y = minY + (wInt / 2);
                } else {
                    double minX = Math.Round(Math.Min(ax, bx), MidpointRounding.AwayFromZero);
                    x = minX + (wInt / 2);
                    y = Math.Round(my, MidpointRounding.AwayFromZero);
                }
            }
            return new ParkingRoadAisleExit(x, y, mx, my, nx, ny, width);
        }

        public static List<ParkingRoadAisleExit> AisleExits(StationModuleRecord lot) {
            var exits = new List<ParkingRoadAisleExit>();
            if (lot == null || lot.Type != "parking-lot") return exits;
            var arr = ParseArrangement(lot.Config.Text("arrangement"));
            var plan = Plan(lot.Width, lot.Depth, arr, LinesEnabled(arr, lot.Config.Bool("lines", true)));
            int w = Math.Max(1, lot.Width), d = Math.Max(1, lot.Depth);
            WorldPoint(lot.X, lot.Y, lot.Rotation, lot.Axis, lot.HasRailOffset, lot.RailOffsetX, lot.RailOffsetY, 0, 0, out double o0x, out double o0y);
            WorldPoint(lot.X, lot.Y, lot.Rotation, lot.Axis, lot.HasRailOffset, lot.RailOffsetX, lot.RailOffsetY, 1, 0, out double o1x, out double o1y);
            WorldPoint(lot.X, lot.Y, lot.Rotation, lot.Axis, lot.HasRailOffset, lot.RailOffsetX, lot.RailOffsetY, 0, 1, out double v1x, out double v1y);
            double dx = o1x - o0x, dy = o1y - o0y;
            double len = Math.Sqrt(dx * dx + dy * dy);
            if (len < 1e-6) len = 1.0;
            double ux = dx / len, uy = dy / len;
            double vdx = v1x - o0x, vdy = v1y - o0y;
            double vlen = Math.Sqrt(vdx * vdx + vdy * vdy);
            if (vlen < 1e-6) vlen = 1.0;
            double vx = vdx / vlen, vy = vdy / vlen;
            bool cardinalLot = lot.EffectiveAxisDegrees == 0;
            for (int i = 0; i < plan.Aisles.Count; i++) {
                var a = plan.Aisles[i];
                double aw = a.V1 - a.V0;
                WorldPoint(lot.X, lot.Y, lot.Rotation, lot.Axis, lot.HasRailOffset, lot.RailOffsetX, lot.RailOffsetY, 0, a.V0, out double l0x, out double l0y);
                WorldPoint(lot.X, lot.Y, lot.Rotation, lot.Axis, lot.HasRailOffset, lot.RailOffsetX, lot.RailOffsetY, 0, a.V1, out double l1x, out double l1y);
                WorldPoint(lot.X, lot.Y, lot.Rotation, lot.Axis, lot.HasRailOffset, lot.RailOffsetX, lot.RailOffsetY, w, a.V0, out double r0x, out double r0y);
                WorldPoint(lot.X, lot.Y, lot.Rotation, lot.Axis, lot.HasRailOffset, lot.RailOffsetX, lot.RailOffsetY, w, a.V1, out double r1x, out double r1y);
                exits.Add(MakeExit(cardinalLot, l0x, l0y, l1x, l1y, -ux, -uy, aw));
                exits.Add(MakeExit(cardinalLot, r0x, r0y, r1x, r1y, ux, uy, aw));
            }
            if (exits.Count == 0 && arr == ParkingArrangement.Plain && w >= 3 && d >= 3) {
                WorldPoint(lot.X, lot.Y, lot.Rotation, lot.Axis, lot.HasRailOffset, lot.RailOffsetX, lot.RailOffsetY, 0, 0, out double c00x, out double c00y);
                WorldPoint(lot.X, lot.Y, lot.Rotation, lot.Axis, lot.HasRailOffset, lot.RailOffsetX, lot.RailOffsetY, w, 0, out double c10x, out double c10y);
                WorldPoint(lot.X, lot.Y, lot.Rotation, lot.Axis, lot.HasRailOffset, lot.RailOffsetX, lot.RailOffsetY, w, d, out double c11x, out double c11y);
                WorldPoint(lot.X, lot.Y, lot.Rotation, lot.Axis, lot.HasRailOffset, lot.RailOffsetX, lot.RailOffsetY, 0, d, out double c01x, out double c01y);
                exits.Add(MakeExit(cardinalLot, c00x, c00y, c01x, c01y, -ux, -uy, d));
                exits.Add(MakeExit(cardinalLot, c10x, c10y, c11x, c11y, ux, uy, d));
                exits.Add(MakeExit(cardinalLot, c00x, c00y, c10x, c10y, -vx, -vy, w));
                exits.Add(MakeExit(cardinalLot, c01x, c01y, c11x, c11y, vx, vy, w));
            }
            return exits;
        }

        static double RoundCoord(double v) => Math.Round(v * 1000.0, MidpointRounding.AwayFromZero) / 1000.0;

        public static List<ParkingRoadNode> RoadNodes(IReadOnlyList<StationModuleRecord> modules, double z) {
            var nodes = new List<ParkingRoadNode>();
            if (modules == null) return nodes;
            for (int i = 0; i < modules.Count; i++) {
                var m = modules[i];
                if (m == null || m.Type != "parking-lot" || Math.Abs(m.Z - z) > 1e-4) continue;
                var exits = AisleExits(m);
                for (int e = 0; e < exits.Count; e++) {
                    var ex = exits[e];
                    nodes.Add(new ParkingRoadNode(RoundCoord(ex.X), RoundCoord(ex.Y), z, RoundCoord(ex.MouthX), RoundCoord(ex.MouthY), ex.Nx, ex.Ny, ex.Width, m.Id, m));
                }
            }
            return nodes;
        }

        public static bool TrySnapNode(IReadOnlyList<StationModuleRecord> modules, double px, double py, double z, double radius, out ParkingRoadNode best) {
            best = default;
            if (modules == null || modules.Count == 0) return false;
            var nodes = RoadNodes(modules, z);
            double bestDist = radius;
            bool found = false;
            for (int i = 0; i < nodes.Count; i++) {
                var n = nodes[i];
                double d = Math.Sqrt((px - n.X) * (px - n.X) + (py - n.Y) * (py - n.Y));
                if (d <= bestDist) { bestDist = d; best = n; found = true; }
            }
            return found;
        }

        public static RoadPosition NodeRoadEndpoint(ParkingRoadNode node, double dirX, double dirY, int totalWidth) {
            double half = totalWidth * 0.5;
            int pad = (int)Math.Ceiling(half);
            bool dirCardinal = Math.Abs(dirX) > 0.999 || Math.Abs(dirY) > 0.999;
            bool normCardinal = Math.Abs(node.Nx) > 0.999 || Math.Abs(node.Ny) > 0.999;
            double dot = dirX * node.Nx + dirY * node.Ny;
            if (dirCardinal && normCardinal) {
                if (dot > 0.99 || Math.Abs(dot) < 0.05) {
                    if (Math.Abs(node.Nx) > 0.5) {
                        int nx = node.Nx >= 0 ? 1 : -1;
                        return new RoadPosition(Math.Round(node.X, MidpointRounding.AwayFromZero) + nx * pad, Math.Round(node.Y, MidpointRounding.AwayFromZero));
                    }
                    int ny = node.Ny >= 0 ? 1 : -1;
                    return new RoadPosition(Math.Round(node.X, MidpointRounding.AwayFromZero), Math.Round(node.Y, MidpointRounding.AwayFromZero) + ny * pad);
                }
            }
            if (dot < 0.25) {
                return new RoadPosition(RoundCoord(node.X + node.Nx * half), RoundCoord(node.Y + node.Ny * half));
            }
            double cosA = Math.Max(0.25, dot);
            double sinA = Math.Abs(dirX * node.Ny - dirY * node.Nx);
            double aHalf = node.Width * 0.5;
            double offset = half > aHalf + 0.05
                ? half + Math.Min(half, (half * sinA) / cosA)
                : half - Math.Min(half * 0.55, (half * sinA) / cosA);
            return new RoadPosition(RoundCoord(node.X + dirX * offset), RoundCoord(node.Y + dirY * offset));
        }

        public static bool RoadConnectsToParkingLot(StationRoadRecord road, StationModuleRecord lot) {
            if (road == null || lot == null || lot.Type != "parking-lot" || Math.Abs(road.Z - lot.Z) > 1e-4) return false;
            var nodes = RoadNodes(new[] { lot }, lot.Z);
            if (nodes.Count == 0) return false;
            var layout = StationRoadLayout.Layout(road);
            var pair = StationRoadDocument.Endpoints(road);
            var from = pair[0];
            var to = pair[1];
            double len = Math.Sqrt((to.X - from.X) * (to.X - from.X) + (to.Y - from.Y) * (to.Y - from.Y));
            double snapTol = Math.Max(layout.Width + 1.5, 3.0);

            WorldPoint(lot.X, lot.Y, lot.Rotation, lot.Axis, lot.HasRailOffset, lot.RailOffsetX, lot.RailOffsetY, 0, 0, out double o0x, out double o0y);
            WorldPoint(lot.X, lot.Y, lot.Rotation, lot.Axis, lot.HasRailOffset, lot.RailOffsetX, lot.RailOffsetY, 1, 0, out double o1x, out double o1y);
            WorldPoint(lot.X, lot.Y, lot.Rotation, lot.Axis, lot.HasRailOffset, lot.RailOffsetX, lot.RailOffsetY, 0, 1, out double v1x, out double v1y);
            double ux = o1x - o0x, uy = o1y - o0y;
            double vx = v1x - o0x, vy = v1y - o0y;
            bool InsideLot(double px, double py, double pad) {
                double rx = px - o0x, ry = py - o0y;
                double lu = rx * ux + ry * uy;
                double lv = rx * vx + ry * vy;
                return lu > pad && lu < lot.Width - pad && lv > pad && lv < lot.Depth - pad;
            }

            if (len < 0.5) {
                if (InsideLot(from.X, from.Y, 0.5)) return false;
                for (int i = 0; i < nodes.Count; i++) {
                    double d = Math.Sqrt((from.X - nodes[i].X) * (from.X - nodes[i].X) + (from.Y - nodes[i].Y) * (from.Y - nodes[i].Y));
                    if (d <= snapTol) return true;
                }
                return false;
            }

            bool CheckEnd(RoadPosition at, RoadPosition other) {
                if (InsideLot(other.X, other.Y, 0.25)) return false;
                double dx = other.X - at.X, dy = other.Y - at.Y;
                double dLen = Math.Sqrt(dx * dx + dy * dy);
                if (dLen < 1e-6) dLen = 1.0;
                double dirX = dx / dLen, dirY = dy / dLen;
                for (int i = 0; i < nodes.Count; i++) {
                    double d = Math.Sqrt((at.X - nodes[i].X) * (at.X - nodes[i].X) + (at.Y - nodes[i].Y) * (at.Y - nodes[i].Y));
                    if (d > snapTol) continue;
                    double dot = dirX * nodes[i].Nx + dirY * nodes[i].Ny;
                    if (dot >= -0.15) return true;
                }
                return false;
            }
            return CheckEnd(from, to) || CheckEnd(to, from);
        }

        public readonly struct ParkingDrivewayCurb {
            public readonly double X0, Y0, X1, Y1;
            public ParkingDrivewayCurb(double x0, double y0, double x1, double y1) {
                X0 = x0; Y0 = y0; X1 = x1; Y1 = y1;
            }
        }

        public sealed class ParkingDrivewayApron {
            public readonly double[] CornersX = new double[4];
            public readonly double[] CornersY = new double[4];
            public readonly List<ParkingDrivewayCurb> Curbs = new List<ParkingDrivewayCurb>();
            public string RoadId = "";
            public bool IsSide;
            public int RoadSideIdx;
            public double MouthLo, MouthHi;
        }

        static void PairWithoutTwist(double l0x, double l0y, double l1x, double l1y,
            double rax, double ray, double rbx, double rby,
            out double r0x, out double r0y, out double r1x, out double r1y) {
            double direct = Math.Sqrt((l0x - rax) * (l0x - rax) + (l0y - ray) * (l0y - ray))
                          + Math.Sqrt((l1x - rbx) * (l1x - rbx) + (l1y - rby) * (l1y - rby));
            double swapped = Math.Sqrt((l0x - rbx) * (l0x - rbx) + (l0y - rby) * (l0y - rby))
                           + Math.Sqrt((l1x - rax) * (l1x - rax) + (l1y - ray) * (l1y - ray));
            if (direct <= swapped) { r0x = rax; r0y = ray; r1x = rbx; r1y = rby; }
            else { r0x = rbx; r0y = rby; r1x = rax; r1y = ray; }
        }

        public static List<ParkingDrivewayApron> PlanDriveways(
            ModuleFacts lot, IReadOnlyList<StationModuleRecord> allModules) {
            var aprons = new List<ParkingDrivewayApron>();
            if (lot == null || lot.Type != "parking-lot" || allModules == null || allModules.Count == 0) return aprons;
            var arr = ParseArrangement(lot.Config.Text("arrangement"));
            var plan = Plan(lot.Width, lot.Depth, arr, LinesEnabled(arr, lot.Config.Bool("lines", true)));
            int w = Math.Max(1, lot.Width), d = Math.Max(1, lot.Depth);
            WorldPoint(lot.X, lot.Y, lot.Rotation, lot.Axis, lot.HasRailOffset, lot.RailOffsetX, lot.RailOffsetY, 0, 0, out double o0x, out double o0y);
            WorldPoint(lot.X, lot.Y, lot.Rotation, lot.Axis, lot.HasRailOffset, lot.RailOffsetX, lot.RailOffsetY, 1, 0, out double o1x, out double o1y);
            WorldPoint(lot.X, lot.Y, lot.Rotation, lot.Axis, lot.HasRailOffset, lot.RailOffsetX, lot.RailOffsetY, 0, 1, out double v1x, out double v1y);
            double ux = o1x - o0x, uy = o1y - o0y;
            double vx = v1x - o0x, vy = v1y - o0y;
            double uLen = Math.Sqrt(ux * ux + uy * uy); if (uLen < 1e-6) uLen = 1;
            double vLen = Math.Sqrt(vx * vx + vy * vy); if (vLen < 1e-6) vLen = 1;
            double unx = ux / uLen, uny = uy / uLen, vnx = vx / vLen, vny = vy / vLen;

            var exits = new List<ParkingRoadAisleExit>();
            for (int i = 0; i < plan.Aisles.Count; i++) {
                double midY = (plan.Aisles[i].V0 + plan.Aisles[i].V1) * 0.5;
                double aw = plan.Aisles[i].V1 - plan.Aisles[i].V0;
                WorldPoint(lot.X, lot.Y, lot.Rotation, lot.Axis, lot.HasRailOffset, lot.RailOffsetX, lot.RailOffsetY, 0, midY, out double lx, out double ly);
                WorldPoint(lot.X, lot.Y, lot.Rotation, lot.Axis, lot.HasRailOffset, lot.RailOffsetX, lot.RailOffsetY, w, midY, out double rx, out double ry);
                exits.Add(new ParkingRoadAisleExit(lx, ly, lx, ly, -unx, -uny, aw));
                exits.Add(new ParkingRoadAisleExit(rx, ry, rx, ry, unx, uny, aw));
            }
            if (exits.Count == 0 && arr == ParkingArrangement.Plain && w >= 3 && d >= 3) {
                WorldPoint(lot.X, lot.Y, lot.Rotation, lot.Axis, lot.HasRailOffset, lot.RailOffsetX, lot.RailOffsetY, 0, d * 0.5, out double p0x, out double p0y);
                WorldPoint(lot.X, lot.Y, lot.Rotation, lot.Axis, lot.HasRailOffset, lot.RailOffsetX, lot.RailOffsetY, w, d * 0.5, out double p1x, out double p1y);
                WorldPoint(lot.X, lot.Y, lot.Rotation, lot.Axis, lot.HasRailOffset, lot.RailOffsetX, lot.RailOffsetY, w * 0.5, 0, out double p2x, out double p2y);
                WorldPoint(lot.X, lot.Y, lot.Rotation, lot.Axis, lot.HasRailOffset, lot.RailOffsetX, lot.RailOffsetY, w * 0.5, d, out double p3x, out double p3y);
                exits.Add(new ParkingRoadAisleExit(p0x, p0y, p0x, p0y, -unx, -uny, Math.Min(d, 6)));
                exits.Add(new ParkingRoadAisleExit(p1x, p1y, p1x, p1y, unx, uny, Math.Min(d, 6)));
                exits.Add(new ParkingRoadAisleExit(p2x, p2y, p2x, p2y, -vnx, -vny, Math.Min(w, 6)));
                exits.Add(new ParkingRoadAisleExit(p3x, p3y, p3x, p3y, vnx, vny, Math.Min(w, 6)));
            }
            if (exits.Count == 0) return aprons;

            var roads = new List<StationRoadRecord>();
            for (int i = 0; i < allModules.Count; i++) {
                var m = allModules[i];
                if (m != null && m.Type == "road" && Math.Abs(m.Z - lot.Z) <= 1e-4)
                    roads.Add(StationRoadRecord.FromFacts(m.Facts));
            }
            if (roads.Count == 0) return aprons;

            bool InsideLot(double px, double py, double pad) {
                double rx = px - o0x, ry = py - o0y;
                double lu = rx * ux + ry * uy, lv = rx * vx + ry * vy;
                return lu > pad && lu < w - pad && lv > pad && lv < d - pad;
            }

            for (int ei = 0; ei < exits.Count; ei++) {
                var ex = exits[ei];
                double px = ex.X, py = ex.Y, nx = ex.Nx, ny = ex.Ny;
                double tx = -ny, ty = nx;
                double aHalf = Math.Min(ex.Width, arr == ParkingArrangement.Plain ? 6.0 : ex.Width) * 0.5;
                double l0x = px - tx * aHalf - nx * 0.04, l0y = py - ty * aHalf - ny * 0.04;
                double l1x = px + tx * aHalf - nx * 0.04, l1y = py + ty * aHalf - ny * 0.04;

                double bestEndDist = double.PositiveInfinity;
                ParkingDrivewayApron bestEnd = null;
                double bestSideDist = double.PositiveInfinity;
                ParkingDrivewayApron bestSide = null;

                for (int ri = 0; ri < roads.Count; ri++) {
                    var r = roads[ri];
                    var layout = StationRoadLayout.Layout(r);
                    var pair = StationRoadDocument.Endpoints(r);
                    double rLen = Math.Sqrt((pair[1].X - pair[0].X) * (pair[1].X - pair[0].X) + (pair[1].Y - pair[0].Y) * (pair[1].Y - pair[0].Y));
                    if (rLen < 0.5) continue;

                    // Case A: Road END facing this aisle exit.
                    for (int ep = 0; ep < 2; ep++) {
                        var at = ep == 0 ? pair[0] : pair[1];
                        var other = ep == 0 ? pair[1] : pair[0];
                        if (InsideLot(other.X, other.Y, 0.25)) continue;
                        double odx = (other.X - at.X) / rLen, ody = (other.Y - at.Y) / rLen;
                        double dot = odx * nx + ody * ny;
                        if (dot < 0.30) continue;
                        var c0 = StationRoadLayout.Point(r, layout.Width * 0.5, 0.0);
                        var c1 = StationRoadLayout.Point(r, layout.Width * 0.5, layout.Length);
                        double d0 = Math.Sqrt((c0.X - at.X) * (c0.X - at.X) + (c0.Y - at.Y) * (c0.Y - at.Y));
                        double d1 = Math.Sqrt((c1.X - at.X) * (c1.X - at.X) + (c1.Y - at.Y) * (c1.Y - at.Y));
                        double endAlong = d0 <= d1 ? 0.0 : layout.Length;
                        var E = d0 <= d1 ? c0 : c1;
                        double forward = (E.X - px) * nx + (E.Y - py) * ny;
                        double lateral = Math.Abs((E.X - px) * tx + (E.Y - py) * ty);
                        if (forward < -layout.Width * 0.55 || forward > 5.5) continue;
                        if (lateral > aHalf + layout.Width * 0.5 + 1.8) continue;
                        double dist = Math.Sqrt((E.X - px) * (E.X - px) + (E.Y - py) * (E.Y - py));
                        if (dist > Math.Max(layout.Width * 0.8 + 2.5, 5.0)) continue;
                        bool needsApron = dot < 0.995 || forward > 0.08 || Math.Abs(layout.Width - aHalf * 2.0) > 0.15;
                        if (!needsApron) {
                            if (dist < bestEndDist) { bestEndDist = dist; bestEnd = new ParkingDrivewayApron { RoadId = r.Id }; }
                            continue;
                        }
                        var raRaw = StationRoadLayout.Point(r, 0.0, endAlong);
                        var rbRaw = StationRoadLayout.Point(r, layout.Width, endAlong);
                        PairWithoutTwist(l0x, l0y, l1x, l1y, raRaw.X + odx * 0.08, raRaw.Y + ody * 0.08,
                            rbRaw.X + odx * 0.08, rbRaw.Y + ody * 0.08,
                            out double r0x, out double r0y, out double r1x, out double r1y);
                        var apron = new ParkingDrivewayApron { RoadId = r.Id };
                        apron.CornersX[0] = l0x; apron.CornersY[0] = l0y;
                        apron.CornersX[1] = l1x; apron.CornersY[1] = l1y;
                        apron.CornersX[2] = r1x; apron.CornersY[2] = r1y;
                        apron.CornersX[3] = r0x; apron.CornersY[3] = r0y;
                        if (Math.Sqrt((r0x - l0x) * (r0x - l0x) + (r0y - l0y) * (r0y - l0y)) >= 0.30 && !InsideLot((l0x + r0x) * 0.5, (l0y + r0y) * 0.5, 0.05))
                            apron.Curbs.Add(new ParkingDrivewayCurb(l0x, l0y, r0x, r0y));
                        if (Math.Sqrt((r1x - l1x) * (r1x - l1x) + (r1y - l1y) * (r1y - l1y)) >= 0.30 && !InsideLot((l1x + r1x) * 0.5, (l1y + r1y) * 0.5, 0.05))
                            apron.Curbs.Add(new ParkingDrivewayCurb(l1x, l1y, r1x, r1y));
                        if (dist < bestEndDist) { bestEndDist = dist; bestEnd = apron; }
                    }

                    // Case B: Road SIDE passing across this aisle exit (~65°–90° T-junction, any angle).
                    var frame = StationRoadLayout.Frame(r);
                    double alongX = frame.AlongX, alongY = frame.AlongY;
                    double crossX = frame.AcrossVecX, crossY = frame.AcrossVecY;
                    for (int sideIdx = 0; sideIdx < 2; sideIdx++) {
                        double edgeAcross = sideIdx == 0 ? 0.0 : layout.Width;
                        double sOutX = sideIdx == 0 ? -crossX : crossX;
                        double sOutY = sideIdx == 0 ? -crossY : crossY;
                        if (nx * -sOutX + ny * -sOutY < 0.30) continue;
                        double denom = nx * alongY - ny * alongX;
                        if (Math.Abs(denom) < 0.30) continue;
                        var B = StationRoadLayout.Point(r, edgeAcross, 0.0);
                        double tC = ((B.X - px) * alongY - (B.Y - py) * alongX) / denom;
                        double sC = ((B.X - px) * ny - (B.Y - py) * nx) / denom;
                        if (tC < -0.25 || tC > 5.5 || sC < 0.25 || sC > layout.Length - 0.25) continue;
                        double s0 = ((B.X - (px - tx * aHalf)) * ny - (B.Y - (py - ty * aHalf)) * nx) / denom;
                        double s1 = ((B.X - (px + tx * aHalf)) * ny - (B.Y - (py + ty * aHalf)) * nx) / denom;
                        double flare = Math.Min(1.0, Math.Max(0.45, Math.Max(0.0, tC) * 0.32));
                        double mouthLo = Math.Max(0.15, Math.Min(s0, s1) - flare);
                        double mouthHi = Math.Min(layout.Length - 0.15, Math.Max(s0, s1) + flare);
                        if (mouthHi - mouthLo < 0.9) continue;
                        var raRaw = StationRoadLayout.Point(r, edgeAcross, mouthLo);
                        var rbRaw = StationRoadLayout.Point(r, edgeAcross, mouthHi);
                        PairWithoutTwist(l0x, l0y, l1x, l1y, raRaw.X - sOutX * 0.08, raRaw.Y - sOutY * 0.08,
                            rbRaw.X - sOutX * 0.08, rbRaw.Y - sOutY * 0.08,
                            out double r0x, out double r0y, out double r1x, out double r1y);
                        var apron = new ParkingDrivewayApron {
                            RoadId = r.Id, IsSide = true, RoadSideIdx = sideIdx, MouthLo = mouthLo, MouthHi = mouthHi,
                        };
                        apron.CornersX[0] = l0x; apron.CornersY[0] = l0y;
                        apron.CornersX[1] = l1x; apron.CornersY[1] = l1y;
                        apron.CornersX[2] = r1x; apron.CornersY[2] = r1y;
                        apron.CornersX[3] = r0x; apron.CornersY[3] = r0y;
                        if (tC > 0.35) {
                            if (Math.Sqrt((r0x - l0x) * (r0x - l0x) + (r0y - l0y) * (r0y - l0y)) >= 0.35)
                                apron.Curbs.Add(new ParkingDrivewayCurb(l0x, l0y, r0x, r0y));
                            if (Math.Sqrt((r1x - l1x) * (r1x - l1x) + (r1y - l1y) * (r1y - l1y)) >= 0.35)
                                apron.Curbs.Add(new ParkingDrivewayCurb(l1x, l1y, r1x, r1y));
                        }
                        double dist = Math.Max(0.0, tC);
                        if (dist < bestSideDist) { bestSideDist = dist; bestSide = apron; }
                    }
                }

                var chosen = bestEnd != null && (bestSide == null || bestEndDist <= bestSideDist + 0.5) ? bestEnd : bestSide;
                if (chosen != null) {
                    double area = Math.Abs((chosen.CornersX[1] - chosen.CornersX[0]) * (chosen.CornersY[2] - chosen.CornersY[0])
                                         - (chosen.CornersY[1] - chosen.CornersY[0]) * (chosen.CornersX[2] - chosen.CornersX[0]))
                                + Math.Abs((chosen.CornersX[2] - chosen.CornersX[0]) * (chosen.CornersY[3] - chosen.CornersY[0])
                                         - (chosen.CornersY[2] - chosen.CornersY[0]) * (chosen.CornersX[3] - chosen.CornersX[0]));
                    if (area > 0.05 || chosen.IsSide) aprons.Add(chosen);
                }
            }
            return aprons;
        }

        public static List<(double Lo, double Hi)> RoadEdgeIntervals(
            StationRoadRecord road, IReadOnlyList<StationModuleRecord> neighbours, int sideIdx) {
            var outList = new List<(double Lo, double Hi)>();
            if (road == null || neighbours == null) return outList;
            var layout = StationRoadLayout.Layout(road);
            double edgeAcross = sideIdx == 0 ? 0.0 : layout.Width;
            var p0 = StationRoadLayout.Point(road, edgeAcross, 0.0);
            var p1 = StationRoadLayout.Point(road, edgeAcross, layout.Length);
            double segDx = p1.X - p0.X, segDy = p1.Y - p0.Y;
            if (layout.Length < 0.05) return outList;
            var frame = StationRoadLayout.Frame(road);
            double alongX = frame.AlongX, alongY = frame.AlongY;
            double crossX = frame.AcrossVecX, crossY = frame.AcrossVecY;
            double sOutX = sideIdx == 0 ? -crossX : crossX;
            double sOutY = sideIdx == 0 ? -crossY : crossY;
            var B = p0;

            void ClipModuleEdge(StationModuleRecord m, double pad) {
                int mw = Math.Max(1, m.Width), md = Math.Max(1, m.Depth);
                WorldPoint(m.X, m.Y, m.Rotation, m.Axis, m.HasRailOffset, m.RailOffsetX, m.RailOffsetY, 0, 0, out double o0x, out double o0y);
                WorldPoint(m.X, m.Y, m.Rotation, m.Axis, m.HasRailOffset, m.RailOffsetX, m.RailOffsetY, 1, 0, out double o1x, out double o1y);
                WorldPoint(m.X, m.Y, m.Rotation, m.Axis, m.HasRailOffset, m.RailOffsetX, m.RailOffsetY, 0, 1, out double v1x, out double v1y);
                double ux = o1x - o0x, uy = o1y - o0y;
                double vx = v1x - o0x, vy = v1y - o0y;
                double rx0 = p0.X - o0x, ry0 = p0.Y - o0y;
                double u0 = rx0 * ux + ry0 * uy, v0 = rx0 * vx + ry0 * vy;
                double du = segDx * ux + segDy * uy, dv = segDx * vx + segDy * vy;
                double t0 = 0.0, t1 = 1.0;
                bool Clip(double p, double q) {
                    if (Math.Abs(p) <= 1e-9) return q >= 0.0;
                    double r = q / p;
                    if (p < 0.0) { if (r > t1) return false; if (r > t0) t0 = r; }
                    else { if (r < t0) return false; if (r < t1) t1 = r; }
                    return true;
                }
                if (!Clip(-du, u0 + pad) || !Clip(du, mw + pad - u0) || !Clip(-dv, v0 + pad) || !Clip(dv, md + pad - v0)) return;
                double a0 = t0 * layout.Length, a1 = t1 * layout.Length;
                if (a1 - a0 >= 0.35) outList.Add((a0, a1));
            }

            for (int i = 0; i < neighbours.Count; i++) {
                var m = neighbours[i];
                if (m == null || (m.Type != "parking-lot" && m.Type != "parking-gate") || Math.Abs(m.Z - road.Z) > 1e-4) continue;
                var arr = m.Type == "parking-lot" ? ParseArrangement(m.Config.Text("arrangement")) : ParkingArrangement.Plain;
                if (m.Type == "parking-gate" || arr == ParkingArrangement.Plain || arr == ParkingArrangement.Bike) {
                    ClipModuleEdge(m, 0.25);
                    if (m.Type != "parking-lot") continue;
                } else {
                    ClipModuleEdge(m, -0.05);
                }
                var exits = AisleExits(m);
                for (int e = 0; e < exits.Count; e++) {
                    var ex = exits[e];
                    if (ex.Nx * -sOutX + ex.Ny * -sOutY < 0.30) continue;
                    double denom = ex.Nx * alongY - ex.Ny * alongX;
                    if (Math.Abs(denom) < 0.30) continue;
                    double tC = ((B.X - ex.MouthX) * alongY - (B.Y - ex.MouthY) * alongX) / denom;
                    double sC = ((B.X - ex.MouthX) * ex.Ny - (B.Y - ex.MouthY) * ex.Nx) / denom;
                    if (tC < -0.25 || tC > 5.5 || sC < 0.2 || sC > layout.Length - 0.2) continue;
                    double tx = -ex.Ny, ty = ex.Nx;
                    double aHalf = Math.Min(ex.Width, arr == ParkingArrangement.Plain ? 6.0 : ex.Width) * 0.5;
                    double s0 = ((B.X - (ex.MouthX - tx * aHalf)) * ex.Ny - (B.Y - (ex.MouthY - ty * aHalf)) * ex.Nx) / denom;
                    double s1 = ((B.X - (ex.MouthX + tx * aHalf)) * ex.Ny - (B.Y - (ex.MouthY + ty * aHalf)) * ex.Nx) / denom;
                    double flare = Math.Min(1.0, Math.Max(0.45, Math.Max(0.0, tC) * 0.32));
                    double a0 = Math.Max(0.15, Math.Min(s0, s1) - flare);
                    double a1 = Math.Min(layout.Length - 0.15, Math.Max(s0, s1) + flare);
                    if (a1 - a0 >= 0.9) outList.Add((a0, a1));
                }
            }
            return outList;
        }

        public static bool TrySnapRoadHoverToParkingLots(
            IReadOnlyList<StationModuleRecord> parkingLots, double z, double px, double py, int totalWidth,
            out double snappedX, out double snappedY, out int hoverRot, int axis = 0) {
            snappedX = px; snappedY = py; hoverRot = -1;
            if (!TrySnapNode(parkingLots, px, py, z, 3.0, out var node)) return false;
            if (axis == 0 && node.Lot != null && node.Lot.EffectiveAxisDegrees == 0) {
                bool horizontal = Math.Abs(node.Nx) >= Math.Abs(node.Ny);
                double dirX = horizontal ? (node.Nx >= 0 ? 1.0 : -1.0) : 0.0;
                double dirY = horizontal ? 0.0 : (node.Ny >= 0 ? 1.0 : -1.0);
                var pt = NodeRoadEndpoint(node, dirX, dirY, totalWidth);
                snappedX = pt.X; snappedY = pt.Y; hoverRot = horizontal ? 1 : 0;
                return true;
            }
            double rad = axis * Metro.Sim.StationBlockAxis.DegToRad;
            double ux = Math.Cos(rad), uy = Math.Sin(rad);
            double vx = -uy, vy = ux;
            double[] candsX = { ux, -ux, vx, -vx };
            double[] candsY = { uy, -uy, vy, -vy };
            int[] candsRot = { 1, 1, 0, 0 };
            int bestIdx = 0;
            double bestDot = -2.0;
            for (int i = 0; i < 4; i++) {
                double dot = candsX[i] * node.Nx + candsY[i] * node.Ny;
                if (dot > bestDot) { bestDot = dot; bestIdx = i; }
            }
            var apt = NodeRoadEndpoint(node, candsX[bestIdx], candsY[bestIdx], totalWidth);
            snappedX = apt.X; snappedY = apt.Y; hoverRot = axis == 0 ? candsRot[bestIdx] : -1;
            return true;
        }

        public static void SnapRoadSegmentToParkingLots(
            IReadOnlyList<StationModuleRecord> parkingLots, double z,
            ref RoadPosition start, ref RoadPosition end, int totalWidth, bool startLockedToRoad) {
            if (parkingLots == null || parkingLots.Count == 0) return;
            double sx = start.X, sy = start.Y, ex = end.X, ey = end.Y;
            double dx = ex - sx, dy = ey - sy;
            bool horizontal = Math.Abs(dy) <= 1e-6 && Math.Abs(dx) > 1e-6;
            bool vertical = Math.Abs(dx) <= 1e-6 && Math.Abs(dy) > 1e-6;
            if (!horizontal && !vertical) return;

            double half = totalWidth * 0.5;
            int pad = (int)Math.Ceiling(half);
            double reach = Math.Max(half + 2.5, 4.5);

            for (int i = 0; i < parkingLots.Count; i++) {
                var m = parkingLots[i];
                if (m == null || m.Type != "parking-lot" || Math.Abs(m.Z - z) > 1e-4 || m.Axis != 0) continue;
                WorldBounds(m, out double x0, out double y0, out double x1, out double y1);
                var exits = AisleExits(m);

                if (horizontal) {
                    int dir = dx > 0 ? 1 : -1;
                    double roadMinY = Math.Floor(sy - half + ((totalWidth & 1) != 0 ? 0.5 : 0.0));
                    double roadMaxY = roadMinY + totalWidth;
                    if (roadMaxY <= y0 + 0.05 || roadMinY >= y1 - 0.05) continue;

                    if (!startLockedToRoad) {
                        if (dir > 0 && sx >= x1 - reach && sx <= x1 + half - 0.05 && ex > x1) {
                            sx = Math.Round(x1, MidpointRounding.AwayFromZero) + pad;
                            double bestY = double.NaN, bestD = 2.6;
                            for (int e = 0; e < exits.Count; e++) {
                                if (exits[e].Nx <= 0.5) continue;
                                double dist = Math.Abs(sy - exits[e].Y);
                                if (dist <= bestD) { bestD = dist; bestY = exits[e].Y; }
                            }
                            if (!double.IsNaN(bestY)) { sy = Math.Round(bestY, MidpointRounding.AwayFromZero); ey = sy; }
                            if (ex < sx + 1) ex = sx + 1;
                        } else if (dir < 0 && sx <= x0 + reach && sx >= x0 - half + 0.05 && ex < x0) {
                            sx = Math.Round(x0, MidpointRounding.AwayFromZero) - pad;
                            double bestY = double.NaN, bestD = 2.6;
                            for (int e = 0; e < exits.Count; e++) {
                                if (exits[e].Nx >= -0.5) continue;
                                double dist = Math.Abs(sy - exits[e].Y);
                                if (dist <= bestD) { bestD = dist; bestY = exits[e].Y; }
                            }
                            if (!double.IsNaN(bestY)) { sy = Math.Round(bestY, MidpointRounding.AwayFromZero); ey = sy; }
                            if (ex > sx - 1) ex = sx - 1;
                        }
                    }

                    if (dir > 0 && sx < x0 && ex >= x0 - half + 0.05 && ex <= x1 + 0.5) {
                        ex = Math.Round(x0, MidpointRounding.AwayFromZero) - pad;
                    } else if (dir < 0 && sx > x1 && ex <= x1 + half - 0.05 && ex >= x0 - 0.5) {
                        ex = Math.Round(x1, MidpointRounding.AwayFromZero) + pad;
                    }
                } else {
                    int dir = dy > 0 ? 1 : -1;
                    double roadMinX = Math.Floor(sx - half + ((totalWidth & 1) != 0 ? 0.5 : 0.0));
                    double roadMaxX = roadMinX + totalWidth;
                    if (roadMaxX <= x0 + 0.05 || roadMinX >= x1 - 0.05) continue;

                    if (!startLockedToRoad) {
                        if (dir > 0 && sy >= y1 - reach && sy <= y1 + half - 0.05 && ey > y1) {
                            sy = Math.Round(y1, MidpointRounding.AwayFromZero) + pad;
                            double bestX = double.NaN, bestD = 2.6;
                            for (int e = 0; e < exits.Count; e++) {
                                if (exits[e].Ny <= 0.5) continue;
                                double dist = Math.Abs(sx - exits[e].X);
                                if (dist <= bestD) { bestD = dist; bestX = exits[e].X; }
                            }
                            if (!double.IsNaN(bestX)) { sx = Math.Round(bestX, MidpointRounding.AwayFromZero); ex = sx; }
                            if (ey < sy + 1) ey = sy + 1;
                        } else if (dir < 0 && sy <= y0 + reach && sy >= y0 - half + 0.05 && ey < y0) {
                            sy = Math.Round(y0, MidpointRounding.AwayFromZero) - pad;
                            double bestX = double.NaN, bestD = 2.6;
                            for (int e = 0; e < exits.Count; e++) {
                                if (exits[e].Ny >= -0.5) continue;
                                double dist = Math.Abs(sx - exits[e].X);
                                if (dist <= bestD) { bestD = dist; bestX = exits[e].X; }
                            }
                            if (!double.IsNaN(bestX)) { sx = Math.Round(bestX, MidpointRounding.AwayFromZero); ex = sx; }
                            if (ey > sy - 1) ey = sy - 1;
                        }
                    }

                    if (dir > 0 && sy < y0 && ey >= y0 - half + 0.05 && ey <= y1 + 0.5) {
                        ey = Math.Round(y0, MidpointRounding.AwayFromZero) - pad;
                    } else if (dir < 0 && sy > y1 && ey <= y1 + half - 0.05 && ey >= y0 - 0.5) {
                        ey = Math.Round(y1, MidpointRounding.AwayFromZero) + pad;
                    }
                }
            }
            start = new RoadPosition(sx, sy);
            end = new RoadPosition(ex, ey);
        }
    }
}

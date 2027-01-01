using System;
using System.Collections.Generic;

namespace Metro.Sim {
    /// <summary>One legal same-floor staff-only door crossing on the walk graph.</summary>
    public readonly struct StationStaffDoorLink {
        public readonly int To;
        public readonly string Key;

        public StationStaffDoorLink(int to, string key) {
            To = to;
            Key = key ?? "";
        }
    }

    /// <summary>Contiguous doorway opening on a standing door or room perimeter (port of <c>sim/staffDoorways.ts</c>).</summary>
    public readonly struct StationStaffDoorway {
        public readonly string Key;
        public readonly double X;
        public readonly double Y;
        public readonly int Rot;
        public readonly int Width;
        public readonly (int X, int Y)[] Cells;

        public StationStaffDoorway(string key, double x, double y, int rot, int width, (int X, int Y)[] cells) {
            Key = key ?? "";
            X = x;
            Y = y;
            Rot = rot;
            Width = width;
            Cells = cells ?? Array.Empty<(int X, int Y)>();
        }
    }

    /// <summary>
    /// Port of <c>game/src/sim/staffDoorways.ts</c>: standing swing doorways and contiguous
    /// office-room doorways shared between walk-graph threshold blocking and staff patrols.
    /// </summary>
    public static class StationStaffDoorways {
        public const double DoorPostDepth = 0.18;

        public static int DoorWidth(string variant, int moduleWidth) {
            if (moduleWidth > 0) return moduleWidth;
            if (!string.IsNullOrEmpty(variant) &&
                (variant == "steel-2" || variant == "wood-2" || variant == "glass-2")) {
                return 2;
            }
            return 1;
        }

        public static (int Dx, int Dy) RotateLocal(int rot, int u, int v) {
            switch (((rot % 4) + 4) % 4) {
                case 1: return (-v, u);
                case 2: return (-u, -v);
                case 3: return (v, -u);
                default: return (u, v);
            }
        }

        public static (double Dx, double Dy) RotateLocal(int rot, double u, double v) {
            switch (((rot % 4) + 4) % 4) {
                case 1: return (-v, u);
                case 2: return (-u, -v);
                case 3: return (v, -u);
                default: return (u, v);
            }
        }

        public static (double Dx, double Dy) RotateLocal(double rot, double u, double v) {
            StationBlockAxis.RotateLocal(rot, u, v, out double dx, out double dy);
            return (dx, dy);
        }

        public static StationStaffDoorway StandingDoorway(StationModuleFact mod) {
            int width = DoorWidth(mod.Variant, mod.Width);
            var cells = new (int X, int Y)[width];
            for (int i = 0; i < width; i++) {
                var (dx, dy) = RotateLocal(mod.Rot, i, 0);
                StationBlockAxis.AxisStep(mod.X, mod.Y, mod.Z, mod.Axis, dx, dy, out int gx, out int gy);
                cells[i] = (gx, gy);
            }
            return new StationStaffDoorway(mod.Id ?? "", mod.X, mod.Y, mod.Rot, width, cells);
        }

        public static List<StationStaffDoorway> RoomDoorways(StationModuleFact mod) {
            var openings = new List<StationStaffDoorway>();
            if (mod.RoomDoors == null || mod.RoomDoors.Length == 0) return openings;
            int w = Math.Max(1, mod.Width);
            int h = Math.Max(1, mod.Depth);
            int x0 = mod.X, y0 = mod.Y, x1 = x0 + w - 1, y1 = y0 + h - 1;

            var sideSets = new Dictionary<char, HashSet<int>>(4);
            var sideOrder = new List<char>(4);
            for (int i = 0; i < mod.RoomDoors.Length; i++) {
                var (x, y) = mod.RoomDoors[i];
                char side = x == x0 ? 'w' : x == x1 ? 'e' : y == y0 ? 's' : y == y1 ? 'n' : '\0';
                if (side == '\0') continue;
                if (!sideSets.TryGetValue(side, out var set)) {
                    set = new HashSet<int>();
                    sideSets[side] = set;
                    sideOrder.Add(side);
                }
                set.Add(side == 'w' || side == 'e' ? y : x);
            }

            for (int s = 0; s < sideOrder.Count; s++) {
                char side = sideOrder[s];
                var ordered = new List<int>(sideSets[side]);
                ordered.Sort();
                int rot = side == 's' ? 0 : side == 'e' ? 1 : side == 'n' ? 2 : 3;
                bool alongX = side == 's' || side == 'n';
                int edge = side == 's' ? y0 : side == 'n' ? y1 + 1 : side == 'w' ? x0 : x1 + 1;
                int inner = side == 'n' || side == 'e' ? edge - 1 : edge;

                for (int i = 0; i < ordered.Count;) {
                    int start = ordered[i++];
                    int end = start + 1;
                    while (i < ordered.Count && ordered[i] == end) { i++; end++; }
                    int span = end - start;
                    double middle = (start + end) * 0.5;
                    var cells = new (int X, int Y)[span];
                    for (int j = 0; j < span; j++) {
                        cells[j] = alongX ? (start + j, inner) : (inner, start + j);
                    }
                    openings.Add(new StationStaffDoorway(
                        (mod.Id ?? "") + ":" + side + ":" + start,
                        alongX ? middle : edge,
                        alongX ? edge : middle,
                        rot,
                        span,
                        cells));
                }
            }
            return openings;
        }
    }
}

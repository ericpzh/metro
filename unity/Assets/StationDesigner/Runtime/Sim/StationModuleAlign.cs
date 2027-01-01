using System;

namespace Metro.Sim {
    /// <summary>
    /// Shared centre-vs-edge placement contract for placeable models.
    /// Mirrors <c>game/src/sim/moduleAlign.ts</c> so Web and Unity compute identical
    /// default alignments, eligibility, and local-Y / world-XY offsets.
    /// </summary>
    public static class StationModuleAlign {
        public const string Center = "center";
        public const string Edge = "edge";
        public const string Front = "front";
        public const string Cell = "cell";
        public const string Seam = "seam";

        private const double DoorPostDepth = 0.18;
        private const double GlassFrameDepth = 0.14;
        private const double PsdWallOffset = 0.34;

        public readonly struct AlignSpec {
            public readonly string DefaultAlign;
            public readonly double EdgeOffsetY;

            public AlignSpec(string defaultAlign, double edgeOffsetY) {
                DefaultAlign = defaultAlign;
                EdgeOffsetY = edgeOffsetY;
            }
        }

        public static string Normalize(string value) {
            if (string.Equals(value, Center, StringComparison.OrdinalIgnoreCase)) return Center;
            if (string.Equals(value, Edge, StringComparison.OrdinalIgnoreCase)) return Edge;
            if (string.Equals(value, Front, StringComparison.OrdinalIgnoreCase)) return Front;
            return null;
        }

        public static string NormalizeSpan(string value) {
            if (string.Equals(value, Cell, StringComparison.OrdinalIgnoreCase)) return Cell;
            if (string.Equals(value, Seam, StringComparison.OrdinalIgnoreCase)) return Seam;
            return null;
        }

        public static bool SupportsSpan(string type, string mount) =>
            string.Equals(type, "sign", StringComparison.Ordinal) &&
            !string.Equals(mount, "bracket", StringComparison.Ordinal);

        public static string EffectiveSpan(string type, string mount, string savedSpanAlign) {
            if (!SupportsSpan(type, mount)) return Cell;
            return NormalizeSpan(savedSpanAlign) ?? Cell;
        }

        public static double DeltaX(string type, string mount, bool hasBoothId, bool hasWallFace, string savedSpanAlign) {
            if (!SupportsSpan(type, mount) || hasBoothId || hasWallFace) return 0.0;
            return string.Equals(EffectiveSpan(type, mount, savedSpanAlign), Seam, StringComparison.Ordinal) ? 0.5 : 0.0;
        }

        private static double BenchEdgeShift(string variant) {
            if (string.IsNullOrEmpty(variant)) return 0.18;
            if (variant.StartsWith("seat", StringComparison.Ordinal) || variant.StartsWith("perforated", StringComparison.Ordinal)) return 0.085;
            if (variant.StartsWith("wood", StringComparison.Ordinal)) return 0.153;
            if (variant.StartsWith("office", StringComparison.Ordinal)) return 0.242;
            return 0.18;
        }

        private static bool IsHotFoodCounter(string variant) =>
            variant == "oden-counter" || variant == "oven-counter";

        private static double ShelfEdgeDepth(string variant) {
            switch (variant) {
                case "dark-tall":
                case "white-tall":
                case "white-short":
                case "wire":
                case "clothing-wall":
                    return 0.5;
                case "cooler":
                case "cooler-dark":
                    return 0.66 + 0.12;
                case "cooler-open":
                    return 0.72 + 0.04;
                case "oden-counter":
                case "oven-counter":
                case "clothing-table":
                case "ice-cream":
                    return 0.8;
                case "clothing-rail":
                case "cafe-backbar":
                case "cafe-backbar-2":
                case "cafe-backbar-4":
                    return 0.6;
                case "clothing-shoes":
                case "food-snacks":
                    return 0.55;
                case "food-bakery":
                case "fruit-tiered":
                    return 0.65;
                case "fruit-island":
                    return 0.9;
                case "books":
                case "bags":
                    return 0.4;
                default:
                    return 0.5;
            }
        }

        private static double VendingDepth(string variant) {
            if (variant == "wide" || variant == "atm") return 0.8;
            return 0.732;
        }

        private static double ExtinguisherDepth(string variant) {
            if (variant == "compact") return 0.35;
            if (variant == "glass") return 0.5;
            return 0.38;
        }

        private static bool GlassStandsOnFloor(string variant, bool hasCurtainHeight) {
            if (hasCurtainHeight) return true;
            return variant == "1x4" || variant == "2x4" || variant == "3x4" || variant == "4x4";
        }

        public static bool TrySpec(
            string type,
            string variant,
            string mount,
            string style,
            bool hasCurtainHeight,
            out AlignSpec spec) {
            spec = default;
            if (string.IsNullOrEmpty(type)) return false;
            switch (type) {
                case "door":
                    spec = new AlignSpec(Edge, DoorPostDepth * 0.5 - 0.5);
                    return true;
                case "glass":
                    if (!GlassStandsOnFloor(variant, hasCurtainHeight)) return false;
                    spec = new AlignSpec(Edge, GlassFrameDepth * 0.5 - 0.5);
                    return true;
                case "fence":
                    if (variant == "sound-barrier" || variant == "sound-barrier-half" || variant == "bridge-railing") {
                        spec = new AlignSpec(Edge, -PsdWallOffset);
                        return true;
                    }
                    spec = new AlignSpec(Center, -0.44);
                    return true;
                case "tvm":
                    if (variant == "recharge-wall") return false;
                    spec = new AlignSpec(Edge, variant == "recharge" ? 0.22 : 0.2);
                    return true;
                case "vending":
                    spec = new AlignSpec(Edge, 0.5 - VendingDepth(variant) * 0.5);
                    return true;
                case "bin":
                    spec = new AlignSpec(Edge, 0.5 - 0.436 * 0.5);
                    return true;
                case "extinguisher":
                    spec = new AlignSpec(Edge, 0.5 - ExtinguisherDepth(variant) * 0.5);
                    return true;
                case "shelf": {
                    var v = string.IsNullOrEmpty(variant) ? "dark-tall" : variant;
                    if (IsHotFoodCounter(v)) {
                        spec = new AlignSpec(Center, 0.1);
                        return true;
                    }
                    spec = new AlignSpec(Edge, 0.5 - ShelfEdgeDepth(v) * 0.5);
                    return true;
                }
                case "sink":
                    spec = new AlignSpec(Edge, -0.21);
                    return true;
                case "guidepost":
                    spec = new AlignSpec(Edge, -0.196);
                    return true;
                case "exit":
                    if (style == "virtual") {
                        spec = new AlignSpec(Edge, -0.196);
                        return true;
                    }
                    return false;
                case "street-lamp":
                    spec = new AlignSpec(Edge, -0.3);
                    return true;
                case "traffic-light":
                    spec = new AlignSpec(Edge, -0.15);
                    return true;
                case "bench":
                    spec = new AlignSpec(Center, BenchEdgeShift(variant));
                    return true;
                case "gate":
                    spec = new AlignSpec(Center, 0.25);
                    return true;
                case "desk":
                    spec = new AlignSpec(Center, 0.02);
                    return true;
                case "xray-scanner":
                    spec = new AlignSpec(Center, 0.05);
                    return true;
                case "metal-detector":
                    spec = new AlignSpec(Center, 0.25);
                    return true;
                case "checkout":
                    spec = new AlignSpec(Center, 0.07);
                    return true;
                case "cubicle":
                    spec = new AlignSpec(Center, variant == "toilet" ? 0.1 : 0.05);
                    return true;
                case "ac-unit":
                    if (mount == "wall") return false;
                    spec = variant == "compact" ? new AlignSpec(Center, -0.26) : new AlignSpec(Center, 0.04);
                    return true;
                case "electrical-cabinet":
                    spec = new AlignSpec(Center, 0.06);
                    return true;
                case "linemap":
                    if (mount == "stand") {
                        spec = new AlignSpec(Center, 0.19);
                        return true;
                    }
                    return false;
                case "busstop":
                    spec = new AlignSpec(Center, 0.2);
                    return true;
                case "court":
                    if (variant == "divider") {
                        spec = new AlignSpec(Center, 0.09);
                        return true;
                    }
                    return false;
                case "hanger":
                    spec = new AlignSpec(Center, mount == "post" ? 0.15 : 0.38);
                    return true;
                case "vent":
                    spec = new AlignSpec(Center, 0.15);
                    return true;
                case "light":
                    if (variant == "circular") {
                        spec = new AlignSpec(Center, 0.25);
                        return true;
                    }
                    return false;
                case "clock":
                    spec = new AlignSpec(Center, 0.38);
                    return true;
                case "tv":
                    spec = new AlignSpec(Center, 0.38);
                    return true;
                case "sign":
                    if (mount == "wall" || mount == "bracket") return false;
                    spec = new AlignSpec(Center, 0.42);
                    return true;
                case "monitor":
                    if (mount == "wall") return false;
                    spec = new AlignSpec(Center, 0.38);
                    return true;
                case "cctv":
                    spec = new AlignSpec(Center, 0.3);
                    return true;
                case "rail-signal":
                    spec = new AlignSpec(Center, 0.35);
                    return true;
                case "tunnel-fixture":
                    if (variant == "floor-conduit") {
                        spec = new AlignSpec(Center, 0.366);
                        return true;
                    }
                    return false;
                case "tactile":
                    spec = new AlignSpec(Center, 0.275);
                    return true;
                case "tree":
                    spec = new AlignSpec(Center, 0.35);
                    return true;
                default:
                    return false;
            }
        }

        public static string DefaultAlign(string type, string variant, string mount, string style, bool hasCurtainHeight) =>
            TrySpec(type, variant, mount, style, hasCurtainHeight, out var spec) ? spec.DefaultAlign : Center;

        public static string EffectiveAlign(
            string type,
            string variant,
            string mount,
            string style,
            bool hasCurtainHeight,
            string savedAlign) {
            var normalized = Normalize(savedAlign);
            if (normalized != null) return normalized;
            return DefaultAlign(type, variant, mount, style, hasCurtainHeight);
        }

        public static double DeltaY(
            string type,
            string variant,
            string mount,
            string style,
            bool hasCurtainHeight,
            string savedAlign) {
            if (!TrySpec(type, variant, mount, style, hasCurtainHeight, out var spec)) return 0.0;
            var effective = Normalize(savedAlign) ?? spec.DefaultAlign;
            if (string.Equals(effective, spec.DefaultAlign, StringComparison.Ordinal)) return 0.0;
            if (string.Equals(spec.DefaultAlign, Edge, StringComparison.Ordinal)) {
                return string.Equals(effective, Front, StringComparison.Ordinal)
                    ? -2.0 * spec.EdgeOffsetY
                    : -spec.EdgeOffsetY;
            }
            return string.Equals(effective, Front, StringComparison.Ordinal)
                ? -spec.EdgeOffsetY
                : spec.EdgeOffsetY;
        }

        public static void WorldOffset(
            int rotation,
            double deltaY,
            out double dx,
            out double dy) => WorldOffset(rotation, 0.0, deltaY, out dx, out dy);

        public static void WorldOffset(
            int rotation,
            double deltaX,
            double deltaY,
            out double dx,
            out double dy) {
            if (deltaX == 0.0 && deltaY == 0.0) {
                dx = 0.0;
                dy = 0.0;
                return;
            }
            int rot = ((rotation % 4) + 4) % 4;
            switch (rot) {
                case 1:
                    dx = -deltaY;
                    dy = deltaX;
                    break;
                case 2:
                    dx = -deltaX;
                    dy = -deltaY;
                    break;
                case 3:
                    dx = deltaY;
                    dy = -deltaX;
                    break;
                default:
                    dx = deltaX;
                    dy = deltaY;
                    break;
            }
        }

        public static void WorldOffset(
            double rotation,
            double deltaY,
            out double dx,
            out double dy) => WorldOffset(rotation, 0.0, deltaY, out dx, out dy);

        public static void WorldOffset(
            double rotation,
            double deltaX,
            double deltaY,
            out double dx,
            out double dy) {
            if (deltaX == 0.0 && deltaY == 0.0) {
                dx = 0.0;
                dy = 0.0;
                return;
            }
            StationBlockAxis.RotateLocal(rotation, deltaX, deltaY, out dx, out dy);
        }
    }
}

namespace Metro.Build {
    public static class ParkedVehicleSpec {
        public static bool IsTwoWheeler(string variant) =>
            !string.IsNullOrEmpty(variant) &&
            (variant.StartsWith("bicycle", System.StringComparison.Ordinal) ||
             variant.StartsWith("moped", System.StringComparison.Ordinal));

        public static bool TryGet(string id, out int width, out int depth, out double height) {
            (width, depth, height) = id switch {
                "parked-sedan" or "parked-sedan-red" => (5, 2, 1.5),
                "parked-suv" or "parked-suv-blue" => (5, 2, 1.75),
                "parked-taxi" or "parked-taxi-yellow" => (5, 2, 1.7),
                "parked-mpv" or "parked-mpv-black" => (5, 2, 1.85),
                "parked-offroad" or "parked-offroad-green" => (5, 2, 2.1),
                "parked-minivan" or "parked-minivan-blue" => (5, 2, 2.25),
                "parked-bus-orange" or "parked-bus-mosaic" or "parked-bus-red" => (11, 3, 3.4),
                "parked-box-truck" or "parked-box-truck-orange" => (6, 3, 3.2),
                "parked-flatbed" or "parked-flatbed-blue" => (6, 3, 2.5),
                "parked-mixer" => (9, 3, 4),
                "parked-moped" or "parked-moped-yellow" => (2, 1, 1.52),
                "parked-moped-rider" or "parked-moped-yellow-rider" or "parked-moped-mint-rider" or
                "parked-bicycle-rider" or "parked-bicycle-red-rider" or "parked-bicycle-yellow-rider" => (2, 1, 1.9),
                "parked-bicycle" or "parked-bicycle-red" => (2, 1, 1.2),
                _ => (0, 0, 0.0),
            };
            return width > 0;
        }
    }
}

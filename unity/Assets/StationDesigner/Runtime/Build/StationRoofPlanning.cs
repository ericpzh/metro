using System;
using System.Collections.Generic;

namespace Metro.Build {
    /// <summary>
    /// The 屋顶's truss and canopy variants (`sim/structures.ts`): the truss shell stands on a
    /// supporting storey whose slab top is local 0, with its base at 5 m, its eave at 9 m and
    /// its top at 10 m; the canopy shares that shell lowered one storey onto round posts. Only
    /// the heights and the post rows are ported  the ridge profile the renderer draws is view
    /// work, not a placement rule.
    /// </summary>
    public static class StationRoofRules {
        /// <summary>The catalogue bay: four cells along the run.</summary>
        public const int Bay = 4;
        /// <summary>Heights above the supporting storey's slab top, in metres.</summary>
        public const double Base = 5;
        public const double Height = 5;
        public const double Eave = 9;
        public const double Skin = 0.12;
        public const double Drop = 5;
        /// <summary>Round canopy post radius, metres (`CANOPY_POST_RADIUS`).</summary>
        public const double PostRadius = 0.09;

        /// <summary>`supportedRoofWidth`: the three catalogue bay depths, 4 by default.</summary>
        public static int SupportedWidth(int width) => width == 8 || width == 12 ? width : 4;

        /// <summary>`trussRoofRidge`: the shell's ridge underside below the skin, 9.88 m.</summary>
        public static double Ridge => Base + Height - Skin;

        /// <summary>`trussRoofTop`: the shell's top surface above the slab, 10 m.</summary>
        public static double Top => Base + Height;

        public static bool IsVariant(string variant) =>
            string.Equals(variant, "shell", StringComparison.Ordinal) ||
            string.Equals(variant, "truss", StringComparison.Ordinal) ||
            string.Equals(variant, "tapered-truss", StringComparison.Ordinal) ||
            string.Equals(variant, "canopy", StringComparison.Ordinal) || Section(variant) != null;

        public static string BayVariant(string id) => id switch {
            "roof-shell" => "shell", "roof-truss" => "truss", "roof-tapered" => "tapered-truss",
            "roof-canopy" => "canopy", "roof-vault" => "vault", "roof-wave" => "wave",
            "roof-solar" => "solar", _ => null,
        };

        public static string TileId(string variant) => !IsVariant(variant) ? "roof"
            : variant == "tapered-truss" ? "roof-tapered" : "roof-" + variant;

        // Normalised transverse sections shared by the skin, hangers and booth supports.
        static readonly (double T, double Z, bool Glass)[] Vault = {
            (0d, 7.24d, false), (0.008d, 7.69d, false), (0.025d, 8.14d, false), (0.055d, 8.55d, false),
            (0.1d, 8.9d, false), (0.16d, 9.21d, false), (0.23d, 9.44d, false), (0.31d, 9.6d, false),
            (0.4d, 9.7d, false), (0.415d, 9.79d, true), (0.5d, 9.82d, true), (0.585d, 9.79d, false),
            (0.6d, 9.7d, false), (0.69d, 9.6d, false), (0.77d, 9.44d, false), (0.84d, 9.21d, false),
            (0.9d, 8.9d, false), (0.945d, 8.55d, false), (0.975d, 8.14d, false), (0.992d, 7.69d, false),
            (1d, 7.24d, false),
        };
        static readonly (double T, double Z, bool Glass)[] Wave = {
            (0d, 7.56d, false), (0.03d, 8.17d, false), (0.07d, 8.7d, false), (0.12d, 9.16d, false),
            (0.18d, 9.51d, false), (0.24d, 9.74d, false), (0.31d, 9.82d, false), (0.38d, 9.75d, false),
            (0.45d, 9.55d, false), (0.52d, 9.21d, false), (0.59d, 8.8d, true), (0.66d, 8.42d, true),
            (0.73d, 8.16d, true), (0.8d, 8.05d, false), (0.87d, 8.08d, false), (0.94d, 8.26d, false),
            (1d, 8.54d, false),
        };
        static readonly (double T, double Z, bool Glass)[] Solar = {
            (0d, 8.53d, false), (0.35d, 8.53d, false), (0.37d, 8.98d, true), (0.435d, 9.62d, true),
            (0.5d, 9.82d, true), (0.565d, 9.62d, true), (0.63d, 8.98d, false), (0.65d, 8.53d, false),
            (1d, 8.53d, false),
        };

        public static IReadOnlyList<(double T, double Z, bool Glass)> Section(string variant) =>
            variant == "vault" ? Vault : variant == "wave" ? Wave : variant == "solar" ? Solar : null;

        public static double BayUnderside(string variant, double width, double localY) {
            double t = Math.Max(0, Math.Min(1, (localY + .5) / width));
            var section = Section(variant);
            if (section != null) {
                for (int i = 1; i < section.Count; i++) {
                    var b = section[i];
                    if (b.T < t) continue;
                    var a = section[i - 1];
                    return a.Z + (b.Z - a.Z) * (t - a.T) / (b.T - a.T);
                }
            }
            return Ridge - (Ridge - Eave) * Math.Abs(2 * t - 1) - (variant == "canopy" ? Drop : 0);
        }

        /// <summary>`canopyPostRows`: the two post rows, inset a quarter of the depth.</summary>
        public static (int Low, int High) PostRows(int depth) {
            int inset = (int)Math.Round(depth / 4.0 - 1);
            return (inset, depth - 1 - inset);
        }

        /// <summary>`canopyPostCells`: every post's plan cell, turned with the piece.</summary>
        public static List<StationCellKey> PostCells(StationModuleRecord m) {
            var cells = new List<StationCellKey>();
            if (m == null) return cells;
            int depth = Math.Max(1, m.Depth);
            int width = Math.Max(1, m.Width);
            var rows = PostRows(depth);
            foreach (var row in new[] { rows.Low, rows.High }) {
                for (int x = 0; x < width; x++) {
                    StationFootprints.RotateLocal(m.Rotation, x, row, out var dx, out var dy);
                    cells.Add(new StationCellKey(m.X + (int)Math.Round(dx), m.Y + (int)Math.Round(dy), m.Z));
                }
            }
            return cells;
        }

        /// <summary>
        /// The canopy's multi-box physical collision volumes (`canopyBodyBoxes`): one slender
        /// column per round post plus the lowered overhead roof shell, keeping the sheltered ground
        /// aisle between the post rows open.
        /// </summary>
        public static List<StationBox> CanopyBodyBoxes(StationModuleRecord m) {
            var boxes = new List<StationBox>();
            if (m == null) return boxes;
            var cells = StationFootprints.TrackCells(m);
            if (cells.Length == 0) return boxes;
            int depth = Math.Max(1, m.Depth);
            int width = Math.Max(1, m.Width);
            var rows = PostRows(depth);
            foreach (var row in new[] { rows.Low, rows.High }) {
                double height = Ridge - (Ridge - Eave) * Math.Abs(row - (depth - 1) / 2.0) / (depth / 2.0) - Drop - 0.1;
                for (int x = 0; x < width; x++) {
                    StationFootprints.RotateLocal(m.Rotation, x, row, out var rx, out var ry);
                    boxes.Add(new StationBox(
                        m.X + 0.5 + rx - PostRadius, m.Y + 0.5 + ry - PostRadius, m.Z + 1,
                        m.X + 0.5 + rx + PostRadius, m.Y + 0.5 + ry + PostRadius, m.Z + 1 + height));
                }
            }
            var footprint = StationBox.FromCells(cells, m.Z + 1, m.Z + 1);
            boxes.Add(new StationBox(
                footprint.X0, footprint.Y0, m.Z + 1 + Eave - Drop - 0.2,
                footprint.X1, footprint.Y1, m.Z + 1 + Top - Drop));
            return boxes;
        }

        /// <summary>
        /// The canopy's reservation (`canopyBodyBoxes`' union): every post's column and the slab
        /// it carries. The per-box split is exposed via <see cref="CanopyBodyBoxes"/>; the coarse
        /// clearance box preserves the full vertical span from floor top to lowered ridge.
        /// </summary>
        public static bool TryCanopyBody(StationModuleRecord m, out StationBox box) {
            box = default;
            if (m == null) return false;
            var cells = StationFootprints.TrackCells(m);
            if (cells.Length == 0 || PostCells(m).Count == 0) return false;
            var footprint = StationBox.FromCells(cells, m.Z + 1, m.Z + 1);
            box = new StationBox(footprint.X0, footprint.Y0, m.Z + 1, footprint.X1, footprint.Y1,
                m.Z + 1 + Top - Drop);
            return true;
        }
    }
}

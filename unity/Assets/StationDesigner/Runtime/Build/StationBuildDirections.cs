using System;
using System.Collections.Generic;
using Metro.Sim;

namespace Metro.Build {
    /// <summary>
    /// Exact C# port of <c>game/src/sim/buildDirections.ts</c>: collects the native
    /// construction grid directions `[0, 89]` present in a station and cycles through them.
    /// </summary>
    public static class StationBuildDirections {
        public static int[] Directions(IReadOnlyList<StationCellRecord> cells, IReadOnlyList<StationModuleRecord> modules) {
            var axes = new HashSet<int>();
            if (cells != null) {
                for (int i = 0; i < cells.Count; i++) {
                    var c = cells[i];
                    if (c != null && c.IsSolid) axes.Add(StationBlockAxis.AxisDegrees(c.Axis));
                }
            }
            if (modules != null) {
                for (int i = 0; i < modules.Count; i++) {
                    var m = modules[i];
                    if (m != null) axes.Add(m.EffectiveAxisDegrees);
                }
            }
            if (axes.Count == 0) return Array.Empty<int>();
            var list = new int[axes.Count];
            axes.CopyTo(list);
            Array.Sort(list);
            return list;
        }

        public static int[] Directions(StationDocument document) =>
            document == null ? Array.Empty<int>() : Directions(document.Cells, document.Modules);

        public static int NextDirection(IReadOnlyList<int> angles, int current, bool reverse = false) {
            if (angles == null || angles.Count == 0) return current;
            if (!reverse) {
                for (int i = 0; i < angles.Count; i++) {
                    if (angles[i] > current) return angles[i];
                }
                return angles[0];
            }
            for (int i = angles.Count - 1; i >= 0; i--) {
                if (angles[i] < current) return angles[i];
            }
            return angles[angles.Count - 1];
        }

        public static bool Contains(IReadOnlyList<int> angles, int axis) {
            if (angles == null) return false;
            for (int i = 0; i < angles.Count; i++) {
                if (angles[i] == axis) return true;
            }
            return false;
        }

        /// <summary>Validate an editor `buildAxis` against the station's native directions (port of `savedDirection`).</summary>
        public static int? ValidSavedDirection(int? axis, IReadOnlyList<StationCellRecord> cells, IReadOnlyList<StationModuleRecord> modules) {
            if (!axis.HasValue || axis.Value < 0 || axis.Value >= 90) return null;
            var dirs = Directions(cells, modules);
            return Contains(dirs, axis.Value) ? axis.Value : (int?)null;
        }
    }
}

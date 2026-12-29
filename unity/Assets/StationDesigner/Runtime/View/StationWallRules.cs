using System;
using System.Collections.Generic;
using Metro.Build;

namespace Metro.View {
    /// <summary>
    /// 隐藏墙壁 wall definition shared by the cell mesher, the exploded layout
    /// and the tray builder (port of <c>sim/wallDef.ts</c>). A cell is a wall
    /// when it is tagged one (<c>StationCellRules.IsWallBlock</c>) or belongs to
    /// a full-height vertical slice: every cell from 1 m above its storey's slab
    /// to the top of the storey is solid, however the blocks are built.
    /// </summary>
    public static class StationWallRules {
        /// <summary>Tag prefix of a bored tunnel's shell blocks.</summary>
        public const string TunnelShellPrefix = "tunnel-shell:";

        /// <summary>The module meshes of a round tunnel that count as walls.</summary>
        public static bool IsTunnelWallPart(string partName) =>
            partName == "tunnel-casing" || partName == "tunnel-casing-top" ||
            partName == "tunnel-concrete-lining" || partName == "tunnel-concrete-lining-top";

        public static bool IsFullStoreyColumn(HashSet<StationCellKey> solid, int x, int y, int bandZ,
            int storeyHeight = StationCoordinates.StoreyHeight) {
            if (solid == null) return false;
            for (int dz = 1; dz < storeyHeight; dz++) {
                if (!solid.Contains(new StationCellKey(x, y, bandZ + dz))) return false;
            }
            return true;
        }

        public static bool IsFullStoreyColumn<TValue>(Dictionary<StationCellKey, TValue> solid, int x, int y, int bandZ,
            int storeyHeight = StationCoordinates.StoreyHeight) {
            if (solid == null) return false;
            for (int dz = 1; dz < storeyHeight; dz++) {
                if (!solid.ContainsKey(new StationCellKey(x, y, bandZ + dz))) return false;
            }
            return true;
        }
    }
}

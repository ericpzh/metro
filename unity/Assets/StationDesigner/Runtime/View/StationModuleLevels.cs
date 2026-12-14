using System;
using System.Collections.Generic;
using Metro.Build;
using UnityEngine;

namespace Metro.View {
    /// <summary>
    /// The **storey bands** one saved module occupies, the port of
    /// <c>render/scene/systems/SceneSystem.ts:moduleLevels</c>. Every entry is a band
    /// (<see cref="StationLevelGrid.Band"/> of a height), never a raw metre: a module's
    /// <c>z</c> is the floor it hangs from, so a wall panel anchored at one metre below
    /// the next slab must still read as the storey it is drawn on (RCA 14 §1).
    ///
    /// This is deliberately a *membership* answer. The module's world box stays the
    /// separate input used for section clipping and picking; reading it here was the
    /// defect that hid glass and PSD covers on the active floor.
    /// </summary>
    public static class StationModuleLevels {
        /// <summary>The artwork families the source slices by their visible panel (moduleLevels).</summary>
        static readonly HashSet<string> WallArtwork = new HashSet<string>(StringComparer.Ordinal) {
            "sign", "billboard", "calligraphy", "linemap", "glass", "mirror", "monitor",
        };

        /// <summary>The source bands for one module, ascending and distinct.</summary>
        public static int[] Of(StationModuleRecord module, StationLevelGrid grid) {
            if (module == null) return Array.Empty<int>();
            // Wall artwork and stacked floor-standing 玻璃幕墙 can have an anchor below their
            // visible panel. Slice by the vertical envelope midpoint so both low-mounted wall
            // boards and upper stacked curtain walls live on the storey their glazing occupies.
            if ((string.Equals(module.Type, "glass", StringComparison.Ordinal) ||
                 (WallArtwork.Contains(module.Type) && StationFootprints.IsWallMounted(module))) &&
                StationFootprints.TryClearance(module, out var box, out _) && box.Z1 > box.Z0) {
                double mid = (box.Z0 + box.Z1) * .5;
                return new[] { module.Z < 0 ? RawBand(grid, mid) : Band(grid, mid) };
            }
            switch (module.Type) {
                case "pillar": {
                    // A full-height column owns one band per storey it rises through.
                    int height = Math.Max(0, module.Config.Int("height", 0));
                    if (height <= 0) return new[] { module.Z < 0 ? RawBand(grid, module.Z) : Band(grid, module.Z) };
                    var levels = new List<int>();
                    for (int z = module.Z; z < module.Z + height; z++) {
                        levels.Add(module.Z < 0 ? RawBand(grid, z) : Band(grid, z));
                    }
                    return Collapse(levels);
                }
                case "escalator":
                case "walkway":
                case "lift":
                case "stair": {
                    // A run keeps both of its ends; a one-storey run collapses to one band
                    // rather than repeating it. A block stair sits on its own floor.
                    if (module.Type == "stair" && module.Config.Bool("block")) return new[] { Band(grid, module.Z) };
                    if (!module.From.HasValue || !module.To.HasValue) return new[] { Band(grid, module.Z) };
                    return Collapse(new List<int> {
                        Band(grid, module.From.Value.Z), Band(grid, module.To.Value.Z),
                    });
                }
                default:
                    // Ordinary module: the storey of the floor it is anchored to. The
                    // promoted roof plate heights are not ported by packet A, so a roof
                    // also answers with its anchor storey instead of a guessed span.
                    return new[] { Band(grid, module.Z) };
            }
        }

        /// <summary>
        /// The same membership rule for a bare <see cref="ModuleFacts"/>, which is what the
        /// family renderers are handed (RCA 15 §1). The wall-artwork branch needs the
        /// clearance box, and that box is only built from the saved record
        /// (<see cref="StationFootprints.TryClearance"/>), so a facts-only caller falls
        /// through to the anchor band — which is every hung fixture's answer anyway.
        /// </summary>
        public static int[] Of(ModuleFacts module, StationLevelGrid grid) {
            if (module == null) return Array.Empty<int>();
            switch (module.Type) {
                case "pillar": {
                    int height = Math.Max(0, module.Config.Int("height", 0));
                    if (height <= 0) return new[] { module.Z < 0 ? RawBand(grid, module.Z) : Band(grid, module.Z) };
                    var levels = new List<int>();
                    for (int z = module.Z; z < module.Z + height; z++) {
                        levels.Add(module.Z < 0 ? RawBand(grid, z) : Band(grid, z));
                    }
                    return Collapse(levels);
                }
                case "escalator":
                case "walkway":
                case "lift":
                case "stair": {
                    if (module.Type == "stair" && module.Config.Bool("block")) return new[] { Band(grid, module.Z) };
                    if (!module.From.HasValue || !module.To.HasValue) return new[] { Band(grid, module.Z) };
                    return Collapse(new List<int> { Band(grid, module.From.Z), Band(grid, module.To.Z) });
                }
                default:
                    return new[] { Band(grid, module.Z) };
            }
        }

        /// <summary>
        /// The display storey band a raw elevation belongs to (`sim/floors.ts:floorBandOrGround`).
        /// When custom floors omit `0 m` (`1F != 0`), ground-based objects at `0 m` display with
        /// `GroundDisplayBand` (`1F`) instead of falling into an underground storey (`B1`).
        /// </summary>
        public static int Band(StationLevelGrid grid, double z) =>
            StationFloors.BandOrGround(z, grid.Floors, grid.LevelBase, StationLevelGrid.LadderStep);

        static int RawBand(StationLevelGrid grid, double z) =>
            StationFloors.Band(z, grid.Floors, grid.LevelBase, StationLevelGrid.LadderStep);

        /// <summary>Sort and de-duplicate a band list.</summary>
        public static int[] Collapse(IEnumerable<int> levels) {
            if (levels == null) return Array.Empty<int>();
            var seen = new SortedSet<int>();
            foreach (int level in levels) seen.Add(level);
            var result = new int[seen.Count];
            seen.CopyTo(result);
            return result;
        }
    }
}

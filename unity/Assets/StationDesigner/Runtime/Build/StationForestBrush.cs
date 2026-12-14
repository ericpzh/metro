using System;
using System.Collections.Generic;

namespace Metro.Build {
    /// <summary>
    /// Density presets for the rectangular forest brush (<c>tree-forest</c>),
    /// matching <c>game/src/sim/forestBrush.ts</c>.
    /// </summary>
    public enum StationForestDensity {
        Sparse,
        Medium,
        Dense,
    }

    public readonly struct StationForestTree {
        public readonly int X;
        public readonly int Y;
        public readonly int Z;
        public readonly int Rotation;
        public readonly string Variant;

        public StationForestTree(int x, int y, int z, int rotation, string variant) {
            X = x;
            Y = y;
            Z = z;
            Rotation = rotation;
            Variant = variant ?? "";
        }

        public string PaletteId => string.IsNullOrEmpty(Variant) || Variant == "ash" ? "tree" : "tree-" + Variant;
    }

    /// <summary>
    /// Deterministic variable-spacing forest scatter across a rectangular area,
    /// mirroring <c>game/src/sim/forestBrush.ts</c> bit-for-bit in hash math and
    /// spacing parameters.
    /// </summary>
    public static class StationForestBrush {
        public const string PaletteId = "tree-forest";

        static readonly string[] SpeciesPool = {
            "ash", "ash", "ash",
            "ash-tall", "ash-tall", "ash-tall",
            "oak", "oak", "oak",
            "camphor", "camphor", "camphor",
            "pine", "pine", "pine",
            "aspen", "aspen",
            "maple", "maple",
            "blossom", "blossom",
            "bush", "bush",
        };

        public static bool IsForestPalette(string paletteId) =>
            string.Equals(paletteId, PaletteId, StringComparison.Ordinal);

        public static StationForestDensity ParseDensity(string value) {
            if (string.Equals(value, "sparse", StringComparison.Ordinal)) return StationForestDensity.Sparse;
            if (string.Equals(value, "dense", StringComparison.Ordinal)) return StationForestDensity.Dense;
            return StationForestDensity.Medium;
        }

        public static void SpacingRange(StationForestDensity density, out double minSpacing, out double maxSpacing) {
            switch (density) {
                case StationForestDensity.Sparse:
                    minSpacing = 4.0;
                    maxSpacing = 6.8;
                    return;
                case StationForestDensity.Dense:
                    minSpacing = 1.4;
                    maxSpacing = 2.6;
                    return;
                default:
                    minSpacing = 2.4;
                    maxSpacing = 4.4;
                    return;
            }
        }

        /// <summary>Deterministic 32-bit unsigned mix; identical to JS <c>forestCellHash</c>.</summary>
        public static uint CellHash(int x, int y, int z, int seed, int salt = 0) {
            unchecked {
                uint h = (uint)seed ^ ((uint)salt * 0x9e3779b1u);
                h = (h ^ (uint)x) * 0x85ebca6bu;
                h = (h ^ (uint)y) * 0xc2b2ae35u;
                h = (h ^ (uint)z) * 0x27d4eb2du;
                h ^= h >> 15;
                h *= 0x2c1b3c6du;
                h ^= h >> 12;
                h *= 0x297a2d39u;
                h ^= h >> 15;
                return h;
            }
        }

        static double HashFloat(uint h) => (h >> 8) / 16777216.0;

        static string VariantForCell(int x, int y, int z, int seed) {
            uint h = CellHash(x, y, z, seed, 1);
            return SpeciesPool[h % (uint)SpeciesPool.Length];
        }

        static int RotationForCell(int x, int y, int z, int seed) =>
            (int)(CellHash(x, y, z, seed, 2) & 3u);

        static double RadiusForCell(int x, int y, int z, int seed, double minSpacing, double maxSpacing, string variant) {
            double t = HashFloat(CellHash(x, y, z, seed, 3));
            double radius = minSpacing + (maxSpacing - minSpacing) * t;
            return string.Equals(variant, "bush", StringComparison.Ordinal) ? radius * 0.78 : radius;
        }

        struct Candidate {
            public int X;
            public int Y;
            public uint Priority;
            public string Variant;
            public int Rotation;
            public double Radius;
        }

        struct PlacedSpot {
            public int X;
            public int Y;
            public double Radius;
        }

        public static List<StationForestTree> Plan(StationCellKey anchor, StationCellKey target,
            StationForestDensity density, int seed) {
            SpacingRange(density, out double minSpacing, out double maxSpacing);
            int z = anchor.Z;
            int minX = Math.Min(anchor.X, target.X);
            int maxX = Math.Max(anchor.X, target.X);
            int minY = Math.Min(anchor.Y, target.Y);
            int maxY = Math.Max(anchor.Y, target.Y);

            var placed = new List<StationForestTree>();
            if (minX == maxX && minY == maxY) {
                placed.Add(new StationForestTree(
                    minX,
                    minY,
                    z,
                    RotationForCell(minX, minY, z, seed),
                    VariantForCell(minX, minY, z, seed)));
                return placed;
            }

            int width = maxX - minX + 1;
            int height = maxY - minY + 1;
            var candidates = new List<Candidate>(width * height);
            for (int x = minX; x <= maxX; x++) {
                for (int y = minY; y <= maxY; y++) {
                    string variant = VariantForCell(x, y, z, seed);
                    candidates.Add(new Candidate {
                        X = x,
                        Y = y,
                        Priority = CellHash(x, y, z, seed, 0),
                        Variant = variant,
                        Rotation = RotationForCell(x, y, z, seed),
                        Radius = RadiusForCell(x, y, z, seed, minSpacing, maxSpacing, variant),
                    });
                }
            }

            candidates.Sort((a, b) => {
                if (a.Priority != b.Priority) return b.Priority.CompareTo(a.Priority);
                if (a.X != b.X) return a.X.CompareTo(b.X);
                return a.Y.CompareTo(b.Y);
            });

            int bucketSize = Math.Max(1, (int)Math.Ceiling(maxSpacing));
            var buckets = new Dictionary<long, List<PlacedSpot>>();

            for (int cIdx = 0; cIdx < candidates.Count; cIdx++) {
                var c = candidates[cIdx];
                int bx = FloorDiv(c.X, bucketSize);
                int by = FloorDiv(c.Y, bucketSize);
                bool blocked = false;
                for (int dx = -1; dx <= 1 && !blocked; dx++) {
                    for (int dy = -1; dy <= 1 && !blocked; dy++) {
                        long key = PackBucket(bx + dx, by + dy);
                        if (!buckets.TryGetValue(key, out var list)) continue;
                        for (int i = 0; i < list.Count; i++) {
                            var other = list[i];
                            double rx = c.X - other.X;
                            double ry = c.Y - other.Y;
                            double minDist = (c.Radius + other.Radius) * 0.5;
                            if (rx * rx + ry * ry < minDist * minDist) {
                                blocked = true;
                                break;
                            }
                        }
                    }
                }
                if (blocked) continue;
                placed.Add(new StationForestTree(c.X, c.Y, z, c.Rotation, c.Variant));
                long ownKey = PackBucket(bx, by);
                if (!buckets.TryGetValue(ownKey, out var ownList)) {
                    ownList = new List<PlacedSpot>();
                    buckets[ownKey] = ownList;
                }
                ownList.Add(new PlacedSpot { X = c.X, Y = c.Y, Radius = c.Radius });
            }

            placed.Sort((a, b) => a.X != b.X ? a.X.CompareTo(b.X) : a.Y.CompareTo(b.Y));
            return placed;
        }

        static int FloorDiv(int value, int divisor) {
            int q = value / divisor;
            int r = value % divisor;
            return r < 0 ? q - 1 : q;
        }

        static long PackBucket(int bx, int by) => ((long)bx << 32) | (uint)by;
    }
}

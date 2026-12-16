using System;
using System.Collections.Generic;
using System.Collections.ObjectModel;
using System.Globalization;
using System.Runtime.CompilerServices;
using System.Text;

namespace Metro.Build {
    /// <summary>One custom-defined station floor level and its slab elevation in metres.</summary>
    [Serializable]
    public readonly struct StationFloorDef : IEquatable<StationFloorDef> {
        public StationFloorDef(string label, int z) {
            Label = label ?? "";
            Z = z;
        }

        public string Label { get; }
        public int Z { get; }

        public bool Equals(StationFloorDef other) =>
            Z == other.Z && string.Equals(Label, other.Label, StringComparison.Ordinal);

        public override bool Equals(object obj) => obj is StationFloorDef other && Equals(other);

        public override int GetHashCode() =>
            unchecked((Z * 397) ^ StringComparer.Ordinal.GetHashCode(Label ?? ""));

        public override string ToString() => Label + " (" + Z.ToString(CultureInfo.InvariantCulture) + "m)";

        public static bool operator ==(StationFloorDef left, StationFloorDef right) => left.Equals(right);
        public static bool operator !=(StationFloorDef left, StationFloorDef right) => !left.Equals(right);
    }

    /// <summary>
    /// Pure C# port of <c>game/src/sim/floors.ts</c>. Owns custom floor normalization,
    /// legacy 5 m fallback derivation, band/height lookups, and cache keys across all
    /// Unity runtime assemblies without touching <c>UnityEngine</c> or JSON.
    /// </summary>
    public static class StationFloors {
        public const int MinZ = -100;
        public const int MaxZ = 100;
        public const int LabelMaxLength = 16;
        public const int DefaultStep = 5;

        static readonly StationFloorDef[] DefaultArray = BuildPredefinedArray(0, DefaultStep);

        public static readonly IReadOnlyList<StationFloorDef> Default =
            new ReadOnlyCollection<StationFloorDef>(DefaultArray);

        static StationFloorDef[] BuildPredefinedArray(int levelBase, int step) {
            int s = step > 0 ? step : DefaultStep;
            int origin = NormalizeBase(levelBase, s);
            var list = new StationFloorDef[15];
            for (int i = 0; i < 15; i++) {
                int relIdx = i - 8;
                int z = relIdx * s + origin;
                string label = relIdx < 0
                    ? "B" + (-relIdx).ToString(CultureInfo.InvariantCulture)
                    : (relIdx + 1).ToString(CultureInfo.InvariantCulture) + "F";
                list[i] = new StationFloorDef(label, z);
            }
            return list;
        }

        public static int ClampZ(int z) => z < MinZ ? MinZ : (z > MaxZ ? MaxZ : z);

        public static int NormalizeBase(int value, int step = DefaultStep) {
            int s = step > 0 ? step : DefaultStep;
            return value < 0 ? 0 : (value > s - 1 ? s - 1 : value);
        }

        public static IReadOnlyList<StationFloorDef> Legacy(
            int levelBase = 0,
            IEnumerable<int> builtZs = null,
            int step = DefaultStep) {
            int s = step > 0 ? step : DefaultStep;
            int origin = NormalizeBase(levelBase, s);
            if (origin == 0 && s == DefaultStep) return Default;
            return new ReadOnlyCollection<StationFloorDef>(BuildPredefinedArray(origin, s));
        }

        public static IReadOnlyList<StationFloorDef> LegacyForDocument(
            int levelBase,
            IReadOnlyList<StationCellRecord> cells,
            IReadOnlyList<StationModuleRecord> modules,
            int step = DefaultStep) {
            return Legacy(levelBase, null, step);
        }

        public static IReadOnlyList<StationFloorDef> Normalize(
            IEnumerable<StationFloorDef> raw,
            int fallbackLevelBase = 0,
            IEnumerable<int> builtZs = null,
            int step = DefaultStep) {
            if (raw == null) return Legacy(fallbackLevelBase, builtZs, step);
            var seenZ = new HashSet<int>();
            var parsed = new List<StationFloorDef>();
            foreach (var item in raw) {
                int z = ClampZ(item.Z);
                if (!seenZ.Add(z)) continue;
                string label = (item.Label ?? "").Trim();
                if (label.Length > LabelMaxLength) label = label.Substring(0, LabelMaxLength);
                parsed.Add(new StationFloorDef(label, z));
            }
            if (parsed.Count == 0) return Legacy(fallbackLevelBase, builtZs, step);
            parsed.Sort((a, b) => a.Z.CompareTo(b.Z));

            var usedLabels = new HashSet<string>(StringComparer.Ordinal);
            for (int i = 0; i < parsed.Count; i++) {
                if (parsed[i].Label.Length > 0) usedLabels.Add(parsed[i].Label);
            }
            for (int i = 0; i < parsed.Count; i++) {
                if (parsed[i].Label.Length > 0) continue;
                string auto = AutoLabelForZ(parsed[i].Z, usedLabels);
                usedLabels.Add(auto);
                parsed[i] = new StationFloorDef(auto, parsed[i].Z);
            }
            return new ReadOnlyCollection<StationFloorDef>(parsed);
        }

        static string AutoLabelForZ(int z, HashSet<string> used) {
            if (z < 0) {
                int n = Math.Max(1, (int)Math.Round(-z / (double)DefaultStep));
                while (used.Contains("B" + n.ToString(CultureInfo.InvariantCulture))) n++;
                return "B" + n.ToString(CultureInfo.InvariantCulture);
            }
            int f = Math.Max(1, (int)Math.Round(z / (double)DefaultStep) + 1);
            while (used.Contains(f.ToString(CultureInfo.InvariantCulture) + "F")) f++;
            return f.ToString(CultureInfo.InvariantCulture) + "F";
        }

        const int LutSpan = MaxZ - MinZ + 1;

        sealed class FloorLut {
            public readonly short[] Index;
            public readonly short[] Band;
            public readonly bool HasGround;
            public readonly int GroundBand;
            public readonly bool Valid;

            public FloorLut(short[] index, short[] band, bool hasGround, int groundBand, bool valid) {
                Index = index;
                Band = band;
                HasGround = hasGround;
                GroundBand = groundBand;
                Valid = valid;
            }
        }

        static readonly FloorLut InvalidLut = new FloorLut(null, null, false, 0, false);
        static readonly ConditionalWeakTable<IReadOnlyList<StationFloorDef>, FloorLut> LutCache =
            new ConditionalWeakTable<IReadOnlyList<StationFloorDef>, FloorLut>();

        static FloorLut GetLut(IReadOnlyList<StationFloorDef> floors) {
            if (floors == null || floors.Count == 0) return InvalidLut;
            return LutCache.GetValue(floors, BuildLut);
        }

        static FloorLut BuildLut(IReadOnlyList<StationFloorDef> floors) {
            int n = floors.Count;
            if (n == 0) return InvalidLut;
            bool hasGround = false;
            int groundBand = 0;
            bool foundGroundBand = false;
            for (int i = 0; i < n; i++) {
                int z = floors[i].Z;
                if (z < MinZ || z > MaxZ || (i > 0 && z < floors[i - 1].Z)) return InvalidLut;
                if (z == 0) hasGround = true;
                if (!foundGroundBand && z >= 0) { groundBand = z; foundGroundBand = true; }
            }
            var index = new short[LutSpan];
            var band = new short[LutSpan];
            int cur = 0;
            for (int z = MinZ; z <= MaxZ; z++) {
                while (cur + 1 < n && z >= floors[cur + 1].Z) cur++;
                int slot = z - MinZ;
                index[slot] = (short)cur;
                band[slot] = (short)floors[cur].Z;
            }
            return new FloorLut(index, band, hasGround, groundBand, true);
        }

        public static bool HasGroundFloor(IReadOnlyList<StationFloorDef> floors, int levelBase = 0, int step = DefaultStep) {
            if (floors != null && floors.Count > 0) {
                var lut = GetLut(floors);
                if (lut.Valid) return lut.HasGround;
                for (int i = 0; i < floors.Count; i++) {
                    if (floors[i].Z == 0) return true;
                }
                return false;
            }
            return NormalizeBase(levelBase, step) == 0;
        }

        /// <summary>
        /// Display storey band for the immutable 0 m ground plane and external 0 m ground-based
        /// objects when 1F is not at 0 m. Maps 0 m to the lowest at-or-above-ground floor (1F)
        /// so 0 m ground and external 0 m objects display cleanly with 1F and never leak into B1.
        /// </summary>
        public static int GroundDisplayBand(IReadOnlyList<StationFloorDef> floors, int levelBase = 0, int step = DefaultStep) {
            if (floors != null && floors.Count > 0) {
                var lut = GetLut(floors);
                if (lut.Valid) return lut.GroundBand;
                for (int i = 0; i < floors.Count; i++) {
                    if (floors[i].Z >= 0) return floors[i].Z;
                }
                return 0;
            }
            return Band(0, null, levelBase, step);
        }

        public static int BandIndex(double z, IReadOnlyList<StationFloorDef> floors) {
            var lut = GetLut(floors);
            if (lut.Valid && !double.IsNaN(z)) {
                int iz = (int)Math.Floor(z);
                if (iz >= MinZ && iz <= MaxZ) return lut.Index[iz - MinZ];
                if (iz < MinZ) return 0;
                return floors.Count - 1;
            }
            for (int i = floors.Count - 1; i >= 0; i--) {
                if (z >= floors[i].Z) return i;
            }
            return 0;
        }

        public static int Band(double z, IReadOnlyList<StationFloorDef> floors, int levelBase = 0, int step = DefaultStep) {
            if (floors != null && floors.Count > 0) {
                var lut = GetLut(floors);
                if (lut.Valid && !double.IsNaN(z)) {
                    int iz = (int)Math.Floor(z);
                    if (iz >= MinZ && iz <= MaxZ) return lut.Band[iz - MinZ];
                    if (iz < MinZ) return floors[0].Z;
                    return floors[floors.Count - 1].Z;
                }
                for (int i = floors.Count - 1; i >= 0; i--) {
                    if (z >= floors[i].Z) return floors[i].Z;
                }
                return floors[0].Z;
            }
            int s = step > 0 ? step : DefaultStep;
            int origin = NormalizeBase(levelBase, s);
            int low = -8 * s + origin;
            int high = 6 * s + origin;
            int band = (int)Math.Floor((z - origin) / (double)s) * s + origin;
            return band < low ? low : (band > high ? high : band);
        }

        /// <summary>
        /// Display band for ground-aware objects: maps the 0 m ground datum (<c>Floor(z) == 0</c>)
        /// to <see cref="GroundDisplayBand"/> when 1F is not at 0 m; otherwise returns <see cref="Band"/>.
        /// </summary>
        public static int BandOrGround(double z, IReadOnlyList<StationFloorDef> floors, int levelBase = 0, int step = DefaultStep) {
            if (floors != null && floors.Count > 0 && !HasGroundFloor(floors, levelBase, step) && (int)Math.Floor(z) == 0) {
                return GroundDisplayBand(floors, levelBase, step);
            }
            return Band(z, floors, levelBase, step);
        }

        public static int BandHeight(double z, IReadOnlyList<StationFloorDef> floors, int levelBase = 0, int fallbackHeight = DefaultStep) {
            int fallback = fallbackHeight > 0 ? fallbackHeight : DefaultStep;
            if (floors != null && floors.Count > 0) {
                int idx = BandIndex(z, floors);
                if (idx + 1 < floors.Count) {
                    int diff = floors[idx + 1].Z - floors[idx].Z;
                    return diff > 0 ? diff : 1;
                }
                return fallback;
            }
            return fallback;
        }

        public static int BandTop(double z, IReadOnlyList<StationFloorDef> floors, int levelBase = 0, int fallbackHeight = DefaultStep) {
            int band = Band(z, floors, levelBase, fallbackHeight);
            return band + BandHeight(band, floors, levelBase, fallbackHeight);
        }

        public static int[] Elevations(IReadOnlyList<StationFloorDef> floors, int levelBase = 0, int step = DefaultStep) {
            if (floors != null && floors.Count > 0) {
                var outLevels = new int[floors.Count];
                for (int i = 0; i < floors.Count; i++) outLevels[i] = floors[i].Z;
                return outLevels;
            }
            int s = step > 0 ? step : DefaultStep;
            int origin = NormalizeBase(levelBase, s);
            var legacy = new int[15];
            for (int i = 0; i < 15; i++) legacy[i] = (i - 8) * s + origin;
            return legacy;
        }

        public static int NearestLevel(double z, IReadOnlyList<StationFloorDef> floors, int levelBase = 0, int step = DefaultStep) {
            var levels = Elevations(floors, levelBase, step);
            int best = levels[0];
            for (int i = 1; i < levels.Length; i++) {
                if (Math.Abs(levels[i] - z) < Math.Abs(best - z)) best = levels[i];
            }
            return best;
        }

        public static string LabelAt(double z, IReadOnlyList<StationFloorDef> floors, int levelBase = 0, int step = DefaultStep) {
            if (floors != null && floors.Count > 0) {
                return floors[BandIndex(z, floors)].Label;
            }
            int s = step > 0 ? step : DefaultStep;
            int origin = NormalizeBase(levelBase, s);
            int band = Band(z, null, origin, s);
            int rel = band - origin;
            if (rel < 0) return "B" + Math.Max(1, (int)Math.Round(-rel / (double)s)).ToString(CultureInfo.InvariantCulture);
            return ((int)Math.Round(rel / (double)s) + 1).ToString(CultureInfo.InvariantCulture) + "F";
        }

        public static bool AreNear(IReadOnlyList<int> levelsZ, int activeZ, IReadOnlyList<StationFloorDef> floors, int fallbackHeight = DefaultStep) {
            if (levelsZ == null || levelsZ.Count == 0) return true;
            if (floors != null && floors.Count > 0) {
                int ai = BandIndex(activeZ, floors);
                for (int i = 0; i < levelsZ.Count; i++) {
                    if (Math.Abs(BandIndex(levelsZ[i], floors) - ai) <= 1) return true;
                }
                return false;
            }
            int step = fallbackHeight > 0 ? fallbackHeight : DefaultStep;
            for (int i = 0; i < levelsZ.Count; i++) {
                if (Math.Abs(levelsZ[i] - activeZ) <= step) return true;
            }
            return false;
        }

        public static bool SequenceEqual(IReadOnlyList<StationFloorDef> a, IReadOnlyList<StationFloorDef> b) {
            if (ReferenceEquals(a, b)) return true;
            if (a == null || b == null || a.Count != b.Count) return false;
            for (int i = 0; i < a.Count; i++) {
                if (!a[i].Equals(b[i])) return false;
            }
            return true;
        }

        public static IReadOnlyList<StationFloorDef> Shift(IReadOnlyList<StationFloorDef> floors, int delta) {
            if (floors == null || floors.Count == 0) return Legacy(delta);
            if (delta == 0) return floors;
            var shifted = new StationFloorDef[floors.Count];
            for (int i = 0; i < floors.Count; i++) {
                shifted[i] = new StationFloorDef(floors[i].Label, ClampZ(floors[i].Z + delta));
            }
            return Normalize(shifted);
        }

        public static string CacheKey(IReadOnlyList<StationFloorDef> floors) {
            if (floors == null || floors.Count == 0) return "";
            var sb = new StringBuilder(floors.Count * 8);
            for (int i = 0; i < floors.Count; i++) {
                if (i > 0) sb.Append(',');
                sb.Append(floors[i].Z.ToString(CultureInfo.InvariantCulture));
                sb.Append(':');
                sb.Append(floors[i].Label);
            }
            return sb.ToString();
        }
    }
}

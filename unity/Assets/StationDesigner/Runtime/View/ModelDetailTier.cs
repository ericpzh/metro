using System;
using UnityEngine;

namespace Metro.View {
    /// <summary>
    /// Independent model detail tier. Only the active tier's models and procedural
    /// geometry are loaded at any time; switching tiers unloads the previous tier
    /// before loading the next tier.
    /// <see cref="Ultra"/> is a Unity-only lossless tier selected by <c>auto</c> on high-end desktop systems.
    /// </summary>
    public enum ModelDetailTier {
        High = 0,
        Balanced = 1,
        Low = 2,
        Ultra = 3,
    }

    public static class ModelDetailTiers {
        public const string ResourcesRoot = "ModelTiers";

        static ModelDetailTier active = ModelDetailTier.High;

        /// <summary>Currently resident model detail tier.</summary>
        public static ModelDetailTier Active {
            get => active;
            set => active = value;
        }

        public static string FolderName(ModelDetailTier tier) {
            switch (tier) {
                case ModelDetailTier.Ultra: return "Ultra";
                case ModelDetailTier.Balanced: return "Balanced";
                case ModelDetailTier.Low: return "Low";
                default: return "High";
            }
        }

        public static string ProfileName(ModelDetailTier tier) {
            switch (tier) {
                case ModelDetailTier.Ultra: return "ultra";
                case ModelDetailTier.Balanced: return "balanced";
                case ModelDetailTier.Low: return "low";
                default: return "high";
            }
        }

        public static bool TryParse(string profile, out ModelDetailTier tier) {
            if (string.Equals(profile, "ultra", StringComparison.OrdinalIgnoreCase)) {
                tier = ModelDetailTier.Ultra;
                return true;
            }
            if (string.Equals(profile, "high", StringComparison.OrdinalIgnoreCase)) {
                tier = ModelDetailTier.High;
                return true;
            }
            if (string.Equals(profile, "balanced", StringComparison.OrdinalIgnoreCase)) {
                tier = ModelDetailTier.Balanced;
                return true;
            }
            if (string.Equals(profile, "low", StringComparison.OrdinalIgnoreCase)) {
                tier = ModelDetailTier.Low;
                return true;
            }
            tier = ModelDetailTier.High;
            return false;
        }

        public static string ResourcePath(string resourceName, ModelDetailTier? tier = null) {
            if (string.IsNullOrEmpty(resourceName)) return "";
            return ResourcesRoot + "/" + FolderName(tier ?? active) + "/" + resourceName;
        }

        /// <summary>
        /// Load the prefab for <paramref name="resourceName"/> at <paramref name="tier"/>.
        /// For <see cref="ModelDetailTier.Ultra"/>, loads <c>Resources/ModelTiers/Ultra/&lt;name&gt;</c>
        /// when present and falls back to <c>High</c> for models whose canonical High asset is already lossless.
        /// </summary>
        public static GameObject LoadPrefab(string resourceName, ModelDetailTier? tier = null) {
            if (string.IsNullOrEmpty(resourceName)) return null;
            var resolved = tier ?? active;
            var prefab = Resources.Load<GameObject>(ResourcePath(resourceName, resolved));
            if (prefab == null && resolved == ModelDetailTier.Ultra) {
                prefab = Resources.Load<GameObject>(ResourcePath(resourceName, ModelDetailTier.High));
            }
            return prefab;
        }

        /// <summary>
        /// Procedural detail rank matching legacy <c>lastTier</c> thresholds:
        /// <c>0</c> for <see cref="ModelDetailTier.Ultra"/> and <see cref="ModelDetailTier.High"/>,
        /// <c>1</c> for <see cref="ModelDetailTier.Balanced"/>, and <c>2</c> for <see cref="ModelDetailTier.Low"/>.
        /// </summary>
        public static int Rank(ModelDetailTier? tier = null) {
            switch (tier ?? active) {
                case ModelDetailTier.Balanced: return 1;
                case ModelDetailTier.Low: return 2;
                default: return 0;
            }
        }

        public static int Select(int high, int balanced, int low, ModelDetailTier? tier = null) {
            switch (tier ?? active) {
                case ModelDetailTier.Balanced: return balanced;
                case ModelDetailTier.Low: return low;
                default: return high;
            }
        }

        public static float Select(float high, float balanced, float low, ModelDetailTier? tier = null) {
            switch (tier ?? active) {
                case ModelDetailTier.Balanced: return balanced;
                case ModelDetailTier.Low: return low;
                default: return high;
            }
        }

        public static T Select<T>(T high, T balanced, T low, ModelDetailTier? tier = null) {
            switch (tier ?? active) {
                case ModelDetailTier.Balanced: return balanced;
                case ModelDetailTier.Low: return low;
                default: return high;
            }
        }

        public static bool IsUltra(ModelDetailTier? tier = null) => (tier ?? active) == ModelDetailTier.Ultra;
        public static bool IsHigh(ModelDetailTier? tier = null) {
            var resolved = tier ?? active;
            return resolved == ModelDetailTier.High || resolved == ModelDetailTier.Ultra;
        }
        public static bool IsBalanced(ModelDetailTier? tier = null) => (tier ?? active) == ModelDetailTier.Balanced;
        public static bool IsLow(ModelDetailTier? tier = null) => (tier ?? active) == ModelDetailTier.Low;
        public static bool AtLeastBalanced(ModelDetailTier? tier = null) => (tier ?? active) != ModelDetailTier.Low;
    }
}

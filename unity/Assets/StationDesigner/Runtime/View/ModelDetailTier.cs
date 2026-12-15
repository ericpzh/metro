using System;
using UnityEngine;

namespace Metro.View {
    /// <summary>
    /// Independent model detail tier. Only the active tier's models and procedural
    /// geometry are loaded at any time; switching tiers unloads the previous tier
    /// before loading the next tier.
    /// </summary>
    public enum ModelDetailTier {
        High = 0,
        Balanced = 1,
        Low = 2,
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
                case ModelDetailTier.Balanced: return "Balanced";
                case ModelDetailTier.Low: return "Low";
                default: return "High";
            }
        }

        public static string ProfileName(ModelDetailTier tier) {
            switch (tier) {
                case ModelDetailTier.Balanced: return "balanced";
                case ModelDetailTier.Low: return "low";
                default: return "high";
            }
        }

        public static bool TryParse(string profile, out ModelDetailTier tier) {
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

        public static bool IsHigh(ModelDetailTier? tier = null) => (tier ?? active) == ModelDetailTier.High;
        public static bool IsBalanced(ModelDetailTier? tier = null) => (tier ?? active) == ModelDetailTier.Balanced;
        public static bool IsLow(ModelDetailTier? tier = null) => (tier ?? active) == ModelDetailTier.Low;
        public static bool AtLeastBalanced(ModelDetailTier? tier = null) => (tier ?? active) != ModelDetailTier.Low;
    }
}

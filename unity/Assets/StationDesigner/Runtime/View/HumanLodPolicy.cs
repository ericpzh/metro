using UnityEngine;

namespace Metro.View {
    /// <summary>
    /// Shared distance and quality LOD policy for all Unity human renderers (passengers and staff),
    /// mirroring <c>game/src/render/humanLod.ts</c>.
    /// Uses projected screen-height fraction (<c>RefHeight / viewSpan</c>) with hysteresis so the
    /// transition stays consistent across FOV settings, orthographic views, Walk Mode, and overviews.
    /// </summary>
    public static class HumanLodPolicy {
        /// <summary>Canonical adult height (m) used to convert world distance to screen-height fraction.</summary>
        public const float RefHeight = 1.70f;

        /// <summary>Screen-height fraction below which a Near human drops to Far (Low) LOD (~57 m at 45° FOV).</summary>
        public const float DropFrac = 0.036f;

        /// <summary>Screen-height fraction above which a Far human promotes back to Near (Active) LOD (~47 m at 45° FOV).</summary>
        public const float PromoteFrac = 0.044f;

        /// <summary>
        /// Decide whether a human at <paramref name="worldPos"/> should render at <see cref="ModelDetailTier.Low"/>.
        /// </summary>
        public static bool UseFarLod(
            ModelDetailTier activeTier,
            bool hasCam,
            in Vector3 camPos,
            bool orthographic,
            float viewScale,
            in Vector3 worldPos,
            bool otherLevel,
            bool wasFar,
            bool isFollowed = false) {
            if (activeTier == ModelDetailTier.Ultra) return false;
            if (activeTier == ModelDetailTier.Low) return true;
            if (isFollowed) return false;
            if (otherLevel) return true;
            if (!hasCam || viewScale <= 1e-4f) return false;

            float span = orthographic
                ? viewScale
                : Vector3.Distance(worldPos, camPos) * viewScale;
            if (span <= 1e-4f) return false;

            float frac = RefHeight / span;
            return wasFar ? frac < PromoteFrac : frac < DropFrac;
        }

        /// <summary>Resolve the target <see cref="ModelDetailTier"/> for a human actor.</summary>
        public static ModelDetailTier ResolveTier(ModelDetailTier activeTier, bool useFar) {
            return useFar ? ModelDetailTier.Low : activeTier;
        }

        /// <summary>Resolve GPU skinning weight quality for a human actor's active LOD tier.</summary>
        public static SkinQuality SkinQualityFor(ModelDetailTier tier) {
            return tier switch {
                ModelDetailTier.Ultra => SkinQuality.Bone4,
                ModelDetailTier.High => SkinQuality.Bone4,
                ModelDetailTier.Balanced => SkinQuality.Bone2,
                _ => SkinQuality.Bone1,
            };
        }
    }
}

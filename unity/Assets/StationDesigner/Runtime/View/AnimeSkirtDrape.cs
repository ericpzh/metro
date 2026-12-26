using System;
using UnityEngine;

namespace Metro.View {
    public static class AnimeSkirtDrape {
        // Run immediately after sampling. Pose by the actual thigh direction,
        // so pause, seeking, seat height and standing back up use the same path.
        public static void Apply(SkinnedMeshRenderer skin, Transform[] bones, string clip, string bag) {
            if (skin.sharedMesh.blendShapeCount == 0) return;
            if (!clip.StartsWith("Sit", StringComparison.Ordinal) && !clip.StartsWith("Toilet", StringComparison.Ordinal)) {
                skin.SetBlendShapeWeight(0, 0);
                return;
            }
            var hips = bones[0];
            var axis = bones[5].localRotation * bones[6].localPosition + bones[8].localRotation * bones[9].localPosition;
            float pitch = Mathf.Clamp01(Mathf.Atan2(axis.z, -axis.y) * (2f / Mathf.PI));
            skin.SetBlendShapeWeight(0, 100f * pitch);
            // The drape already contains the entire bend. Leave the two
            // pendulum bones to the walk and standing clips.
            bones[20].localRotation = bones[21].localRotation = Quaternion.identity;

            // Keep non-bag relaxed fingers gently above the seated lap without twisting
            // handheld bags sideways through the thigh (handled by AnimeContactRig).
            float settle = Mathf.SmoothStep(0, 1, Mathf.InverseLerp(.58f, .94f, pitch));
            bool child = bones[6].localPosition.magnitude < .36f;
            for (int side = -1; side <= 1; side += 2) {
                int fore = side < 0 ? 12 : 16;
                bool held = side < 0 ? bag is "purse-left" or "handbag-left" : bag is "purse-right" or "handbag-right";
                if (held) continue;
                float lift = child ? 8f : 2f;
                bones[fore].rotation = Quaternion.AngleAxis(-lift * settle, hips.right) * bones[fore].rotation;
            }
        }
    }
}

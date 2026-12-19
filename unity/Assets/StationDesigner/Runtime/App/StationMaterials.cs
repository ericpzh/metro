using System;
using UnityEngine;

namespace Metro.App {
    /// <summary>
    /// The station palette shared by the authored cell batching and the runtime
    /// assemblies, so a generated stair and a committed block read as one material
    /// family and the whole station keeps one small material list. Public because a
    /// sign/board builder takes it as a parameter in its own public surface.
    /// </summary>
    public sealed class StationMaterials : IDisposable {
        public static readonly Color32[] Colours = {
            new Color32(184,185,178,255), new Color32(141,151,153,255), new Color32(219,212,195,255),
            new Color32(79,113,67,255), new Color32(93,106,110,255), new Color32(61,69,76,255),
            new Color32(181,192,195,255), new Color32(42,107,118,255), new Color32(217,169,61,255),
            new Color32(139,77,59,255), new Color32(79,140,148,255), new Color32(83,60,49,255),
            new Color32(75,120,58,255), new Color32(215,227,225,255),
        };
        // Generated glass and steel read apart from the block greys without adding gloss.
        public const int Glass = 10, Steel = 6, Dark = 5, Light = 13, Line = 7, Warm = 8, Track = 5, Platform = 2;

        readonly Material[] materials;

        StationMaterials(Material[] materials) {
            this.materials = materials;
        }

        public StationMaterials(Shader shader) {
            if (!shader) throw new ArgumentNullException(nameof(shader));
            materials = new Material[Colours.Length];
            for (int i = 0; i < materials.Length; i++) {
                // Glass and stainless steel use the shared physically-based station materials
                // so procedural roofs, hangers, sign rods, pillar collars, and glazing read as
                // one coherent material family with promoted models.
                materials[i] = i == Glass
                    ? StationGlazing.Pane(shader, "glass", .26f)
                    : i == Steel
                        ? (StationCommonMaterials.CreateStainless(shader, "station-steel", StationStainlessPreset.Brushed304)
                            ?? new Material(shader) { color = Colours[i] })
                        : new Material(shader) { color = Colours[i] };
            }
        }

        /// <summary>
        /// Translucent ghost palette matching the web renderer's <c>GhostSystem.tintModuleGhost</c>:
        /// every slot keeps its base contrast, washed 72% toward <paramref name="tint"/> with
        /// straight-alpha URP Lit materials so counter rims, screens and glass panels remain
        /// distinct inside a translucent room preview.
        /// </summary>
        public static StationMaterials CreateGhost(Shader shader, Color tint, float solidOpacity = 0.62f,
            float glassOpacity = 0.34f, float tintStrength = 0.72f, bool doubleSided = true) {
            if (!shader) throw new ArgumentNullException(nameof(shader));
            var mats = new Material[Colours.Length];
            for (int i = 0; i < mats.Length; i++) {
                Color baseColour = i == Glass ? (Color)StationGlass.DefaultTint : (Color)Colours[i];
                Color washed = Color.Lerp(baseColour, tint, tintStrength);
                float alpha = i == Glass ? glassOpacity : solidOpacity;
                float smoothness = i == Glass ? 0.85f : 0.25f;
                var mat = StationGlass.Create(shader, "ghost palette " + i, washed, alpha, smoothness, 0f, doubleSided);
                if (!doubleSided && i != Glass && mat.HasProperty("_ZWrite")) {
                    mat.SetFloat("_ZWrite", 1f);
                }
                if (i == Glass) mat.renderQueue = StationGlass.TransparentQueue + 1;
                mats[i] = mat;
            }
            return new StationMaterials(mats);
        }

        public Material this[int colour] => materials[Mathf.Clamp(colour, 0, materials.Length - 1)];

        public void Dispose() {
            foreach (var material in materials) {
                if (!material) continue;
                if (Application.isPlaying) UnityEngine.Object.Destroy(material);
                else UnityEngine.Object.DestroyImmediate(material);
            }
        }
    }
}

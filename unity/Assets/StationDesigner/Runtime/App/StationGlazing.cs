using Metro.App.Views;
using UnityEngine;

namespace Metro.App {
    /// <summary>The UV-space finish shared by station glazing and its stainless fittings.</summary>
    internal static class StationGlazing {
        const string BaseMap = "_BaseMap";
        public const float ScreenOpacity = .64f;
        static readonly Color32 ClearTint = new Color32(214, 220, 217, 255);
        static readonly Color32 ScreenTint = new Color32(111, 117, 114, 255);

        public static Material Pane(Shader fallback, string name, float opacity, bool platformScreen = false, Color? authoredTint = null) {
            var shader = StationFinishLibrary.FindShader() ?? fallback;
            Color tint = authoredTint ?? (platformScreen ? ScreenTint : ClearTint);
            var pane = StationGlass.Create(shader, name, tint, opacity, .94f);
            SetMap(pane, "pane");
            if (pane.HasProperty("_VertexColorWeight")) pane.SetFloat("_VertexColorWeight", 0f);
            if (pane.HasProperty("_FixtureReflection"))
                pane.SetVector("_FixtureReflection", new Vector4(.88f, .38f, 3f, 0f));
            if (pane.HasProperty("_GlassOptics")) {
                // Fresnel reflectance, grazing strength, and the visible tint of the glass film.
                pane.SetVector("_GlassOptics", platformScreen
                    ? new Vector4(.12f, .84f, .032f, 1f) : new Vector4(.055f, .74f, .15f, 1f));
                // Each generated pane is a thin solid. Use the visible side of the sheet once.
                if (pane.HasProperty("_Cull")) pane.SetFloat("_Cull", 2f);
            }
            pane.EnableKeyword("_ENVIRONMENTREFLECTIONS_OFF");
            return pane;
        }

        public static bool IsPane(Material material) => material && material.HasProperty("_GlassOptics") &&
            material.GetVector("_GlassOptics").w > .5f;

        public static Material Steel(Shader fallback, string name, Color tint, Material source = null) {
            var shader = StationFinishLibrary.FindShader() ?? fallback;
            var steel = new Material(shader) { name = name, color = tint };
            SetMap(steel, "brushed-steel");
            float metallic = .30f;
            float smoothness = .65f;
            if (source) {
                if (source.HasProperty("baseColorFactor")) steel.color = source.GetColor("baseColorFactor");
                if (source.HasProperty("baseColorTexture") && source.GetTexture("baseColorTexture") is Texture map &&
                    map && steel.HasProperty(BaseMap)) steel.SetTexture(BaseMap, map);
                if (source.HasProperty("metallicFactor")) metallic = source.GetFloat("metallicFactor");
                if (source.HasProperty("roughnessFactor")) smoothness = 1f - source.GetFloat("roughnessFactor");
            }
            if (steel.HasProperty("_VertexColorWeight")) steel.SetFloat("_VertexColorWeight", 0f);
            if (steel.HasProperty("_Metallic")) steel.SetFloat("_Metallic", metallic);
            if (steel.HasProperty("_Smoothness")) steel.SetFloat("_Smoothness", smoothness);
            if (steel.HasProperty("_FixtureReflection"))
                steel.SetVector("_FixtureReflection", new Vector4(.85f, .6f, 4f, 0f));
            steel.EnableKeyword("_ENVIRONMENTREFLECTIONS_OFF");
            return steel;
        }

        static void SetMap(Material material, string name) {
            var map = Resources.Load<Texture2D>("StationGlazing/" + name);
            if (map && material.HasProperty(BaseMap)) material.SetTexture(BaseMap, map);
        }
    }
}

using System;
using System.Reflection;
using UnityEngine;
using UnityEngine.Rendering;

namespace Metro.App {
    /// <summary>
    /// Runtime FSR 1.0 upscaling controller for Station Designer (Unity 6 URP desktop).
    ///
    /// Configures the active URP asset's <c>renderScale</c> and <c>upscalingFilter</c>
    /// (<c>UpscalingFilterSelection.FSR = 3</c>).
    /// </summary>
    public static class StationFsrUpscaler {
        public const float DefaultSharpness = 0.2f;

        const int UrpFilterAuto = 0;
        const int UrpFilterFsr = 3;

        public static bool IsValidMode(string value) =>
            value == "native" || value == "ultra" || value == "quality" || value == "balanced" || value == "performance";

        public static float ScaleFor(string mode) {
            switch (mode) {
                case "ultra": return 1f / 1.3f;
                case "quality": return 1f / 1.5f;
                case "balanced": return 1f / 1.7f;
                case "performance": return 0.5f;
                default: return 1f;
            }
        }

        public static string BackendFor(string mode) {
            if (!IsValidMode(mode) || mode == "native") return "off";
            return "urp-fsr1";
        }

        public static void Apply(string mode) {
            string normalized = IsValidMode(mode) ? mode : "native";
            float scale = ScaleFor(normalized);
            ConfigureUrpAsset(scale, normalized == "native" ? UrpFilterAuto : UrpFilterFsr);
        }

        static void ConfigureUrpAsset(float renderScale, int upscalingFilter) {
            ApplyToPipelineAsset(QualitySettings.renderPipeline, renderScale, upscalingFilter);
            var current = GraphicsSettings.currentRenderPipeline;
            if (current != null && current != QualitySettings.renderPipeline) {
                ApplyToPipelineAsset(current, renderScale, upscalingFilter);
            }
        }

        static void ApplyToPipelineAsset(RenderPipelineAsset asset, float renderScale, int upscalingFilter) {
            if (asset == null) return;
            var type = asset.GetType();
            PropertyInfo scaleProp = type.GetProperty("renderScale", BindingFlags.Instance | BindingFlags.Public);
            if (scaleProp != null && scaleProp.CanWrite && scaleProp.PropertyType == typeof(float)) {
                scaleProp.SetValue(asset, renderScale);
            }
            PropertyInfo filterProp = type.GetProperty("upscalingFilter", BindingFlags.Instance | BindingFlags.Public);
            if (filterProp != null && filterProp.CanWrite && filterProp.PropertyType.IsEnum) {
                try {
                    object enumValue = Enum.ToObject(filterProp.PropertyType, upscalingFilter);
                    filterProp.SetValue(asset, enumValue);
                } catch {
                    // Older/custom pipeline asset without this enum member.
                }
            }
        }

        public static void ReleaseResources() { }
    }
}

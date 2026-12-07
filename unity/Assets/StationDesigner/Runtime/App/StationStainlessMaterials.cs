using UnityEngine;

namespace Metro.App {
    /// <summary>
    /// Backwards-compatible stainless steel entry point delegating to
    /// <see cref="StationCommonMaterials"/>. Kept so existing runtime callers and tests
    /// continue compiling cleanly while all models share one common-materials registry.
    /// </summary>
    public static class StationStainlessMaterials {
        public const string AlbedoResourcePath = StationCommonMaterials.StainlessAlbedoPath;
        public const string SurfaceResourcePath = StationCommonMaterials.StainlessSurfacePath;

        /// <summary>Shared 1024x1024 sRGB #4 hairline-brushed 304 stainless albedo texture.</summary>
        public static Texture2D AlbedoMap() => StationCommonMaterials.StainlessAlbedoMap();

        /// <summary>Shared 1024x1024 linear packed normal-slope (RG), roughness (B), cavity (A) texture.</summary>
        public static Texture2D SurfaceMap() => StationCommonMaterials.StainlessSurfaceMap();

        /// <summary>Primary #4 hairline-brushed 304 stainless steel material (benches, frames, fixtures).</summary>
        public static Material BrushedSteel => StationCommonMaterials.SharedStainless(StationStainlessPreset.Brushed304);

        /// <summary>Softer satin 304 stainless steel for broad cabinet panels (<c>binSteel</c>).</summary>
        public static Material SatinSteel => StationCommonMaterials.SharedStainless(StationStainlessPreset.SatinSheet);

        /// <summary>Polished stainless / chrome fittings (faucets, flush valves, AC chrome, bolts).</summary>
        public static Material ChromeSteel => StationCommonMaterials.SharedStainless(StationStainlessPreset.Chrome);

        /// <summary>Double-sided brushed 304 stainless (train cabin interiors, thin double-sided trim).</summary>
        public static Material CabinSteel => StationCommonMaterials.SharedStainless(StationStainlessPreset.CabinDoubleSided);

        /// <summary>True when <paramref name="source"/> is an imported opaque stainless steel slot.</summary>
        public static bool IsImportedStainless(Material source, out bool satinPanel) {
            bool matched = StationCommonMaterials.TryClassifyImportedStainless(source, out var preset);
            satinPanel = matched && preset == StationStainlessPreset.SatinSheet;
            return matched;
        }

        /// <summary>
        /// Return the shared physically-based brushed stainless steel replacement material for an
        /// imported prefab sub-mesh material, or <paramref name="source"/> unchanged otherwise.
        /// </summary>
        public static Material ResolvePartMaterial(Material source) =>
            StationCommonMaterials.ResolveStainlessMaterial(source);

        /// <summary>Upgrade imported stainless steel slots in an instantiated prefab hierarchy.</summary>
        public static void UpgradeHierarchy(GameObject instance) =>
            StationCommonMaterials.UpgradePrefabHierarchy(instance);
    }
}

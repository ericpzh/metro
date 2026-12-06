using System;
using System.IO;
using System.Linq;
using Metro.Build;
using Unity.Pipeline.Commands;
using UnityEditor;
using UnityEngine;

namespace Metro.Editor {
    /// <summary>
    /// Imports the 22 non-Guangzhou city bus stop GLBs (11 cities x short/long) exported by
    /// <c>tools/unity-assets/export-city-busstops.mjs</c>, wraps each in a 180-degree Y-basis
    /// prefab under <c>Assets/StationDesigner/Generated/Prefabs/</c>, verifies bounds parity,
    /// and bakes its native 3-tier rigid Mesh LOD sidecar.
    /// </summary>
    public static class CityBusstopImporter {
        const string Generated = "Assets/StationDesigner/Generated";

        [Serializable] sealed class Manifest { public Asset[] assets; }
        [Serializable] sealed class Asset {
            public string kind, cityStyle, variant, file, prefab, key;
            public int cells;
            public float[] min, max;
        }

        [CliGroupCommand("metro",
            "Import the 22 non-Guangzhou city bus stop GLBs, create prefabs, and bake rigid LODs.",
            Effect = CommandEffect.Destructive, Tags = new[] { "assets" })]
        internal static ExitCode ImportCityBusstops(
            CommandContext cmd,
            [CliArg("export-path", "Directory containing the city bus stop manifest.json and GLBs.")] string exportPath = null) {
            string directory = string.IsNullOrWhiteSpace(exportPath)
                ? Path.GetFullPath(Path.Combine(Application.dataPath, "..", "..", ".preview", "unity", "city-busstops"))
                : Path.GetFullPath(exportPath);
            int count = ImportDirectory(directory);
            cmd.Log.Info($"Imported {count} city bus stop prefabs and baked rigid Mesh LODs from {directory}.");
            return ExitCode.Success;
        }

        [CliGroupCommand("metro",
            "Regenerate and validate RuntimeCatalogue.asset from unity/asset-recipes/runtime-views.json.",
            Effect = CommandEffect.Destructive, Tags = new[] { "assets" })]
        internal static ExitCode GenerateRuntimeCatalogue(CommandContext cmd) {
            RuntimeCatalogue.Generate();
            RuntimeCatalogue.Validate();
            cmd.Log.Info("Regenerated and validated RuntimeCatalogue.asset.");
            return ExitCode.Success;
        }

        [CliGroupCommand("metro",
            "Write .preview/unity/model-lod-rigid-coverage.csv for every generated rigid prefab.",
            Effect = CommandEffect.ReadOnly, Tags = new[] { "assets", "tests" })]
        internal static ExitCode AuditRigidModelLodCoverage(CommandContext cmd) {
            StationMeshLodImporter.AuditRigidCoverage();
            cmd.Log.Info("Wrote rigid model LOD coverage CSV.");
            return ExitCode.Success;
        }

        public static void Run() {
            var args = Environment.GetCommandLineArgs();
            int flag = Array.IndexOf(args, "-metroManifest");
            if (flag < 0 || flag + 1 == args.Length)
                throw new ArgumentException("Pass -metroManifest <exportDir>.");
            ImportDirectory(Path.GetFullPath(args[flag + 1]));
        }

        public static int ImportDirectory(string directory) {
            string manifestPath = Path.Combine(directory, "manifest.json");
            if (!File.Exists(manifestPath))
                throw new FileNotFoundException("City bus stop manifest not found.", manifestPath);
            var manifest = JsonUtility.FromJson<Manifest>(File.ReadAllText(manifestPath));
            var assets = manifest?.assets;
            if (assets == null || assets.Length == 0)
                throw new InvalidDataException("City bus stop manifest has no assets: " + manifestPath);

            int importedCount = 0;
            foreach (var asset in assets) {
                ImportAsset(directory, asset);
                importedCount++;
            }
            AssetDatabase.SaveAssets();
            Debug.Log($"CITY_BUSSTOPS_IMPORTED {importedCount} prefabs");
            return importedCount;
        }

        static GameObject ImportModel(string directory, string file, string modelPath) {
            var sourcePath = Path.Combine(directory, file);
            var data = File.ReadAllBytes(sourcePath);
            if (!File.Exists(modelPath) || !File.ReadAllBytes(modelPath).SequenceEqual(data))
                File.WriteAllBytes(modelPath, data);
            AssetDatabase.ImportAsset(modelPath, ImportAssetOptions.ForceSynchronousImport);
            var imported = AssetDatabase.LoadAssetAtPath<GameObject>(modelPath);
            if (!imported) throw new InvalidDataException("glTF import failed: " + file);
            return imported;
        }

        static void ImportAsset(string directory, Asset asset) {
            if (asset == null || asset.kind != "busstop")
                throw new InvalidDataException("Unexpected asset kind in city bus stop manifest.");
            string city = asset.cityStyle ?? "";
            if (!StationCityStyles.CityIds.Contains(city) || string.Equals(city, "guangzhou", StringComparison.Ordinal))
                throw new InvalidDataException("Unexpected city in city bus stop export: " + city);
            if (asset.variant != "short" && asset.variant != "long")
                throw new InvalidDataException("Unexpected bus stop variant: " + asset.variant);

            string title = char.ToUpperInvariant(city[0]) + city.Substring(1);
            string suffix = asset.variant == "long" ? "Long" : "Short";
            string expectedFile = $"city-busstop-{city}-{asset.variant}.glb";
            string expectedPrefab = $"CityBusstop{title}{suffix}";
            if (asset.file != expectedFile || asset.prefab != expectedPrefab)
                throw new InvalidDataException($"Invalid city bus stop export name: {asset.file} -> {asset.prefab}");

            string modelPath = Generated + "/Models/" + asset.file;
            string prefabPath = Generated + "/Prefabs/" + asset.prefab + ".prefab";
            var imported = ImportModel(directory, asset.file, modelPath);
            var wrapper = new GameObject(asset.prefab);
            try {
                var basis = new GameObject("Unity orientation").transform;
                basis.SetParent(wrapper.transform, false);
                basis.localRotation = Quaternion.Euler(0, 180, 0);
                PrefabUtility.InstantiatePrefab(imported, basis);
                var renderers = wrapper.GetComponentsInChildren<MeshRenderer>();
                if (renderers.Length == 0)
                    throw new InvalidDataException("No mesh renderers: " + asset.file);
                var bounds = renderers[0].bounds;
                foreach (var renderer in renderers) bounds.Encapsulate(renderer.bounds);
                var size = new Vector3(asset.max[0] - asset.min[0], asset.max[2] - asset.min[2], asset.max[1] - asset.min[1]);
                if (Vector3.Distance(bounds.size, size) > .02f)
                    throw new InvalidDataException($"Imported bounds differ from export for {asset.file}: actual {bounds.size} vs expected {size}");
                var prefab = PrefabUtility.SaveAsPrefabAsset(wrapper, prefabPath);
                if (!prefab)
                    throw new InvalidDataException("Could not save: " + prefabPath);
                StationMeshLodImporter.BakeRigidPrefab(prefab);
                Debug.Log("CITY_BUSSTOP_IMPORTED " + prefabPath);
            } finally {
                UnityEngine.Object.DestroyImmediate(wrapper);
            }
        }
    }
}

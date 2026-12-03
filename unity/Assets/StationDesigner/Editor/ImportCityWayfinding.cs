using System;
using System.IO;
using System.Linq;
using Metro.Build;
using UnityEditor;
using UnityEngine;

namespace Metro.Editor {
    public static class ImportCityWayfinding {
        const string Generated = "Assets/StationDesigner/Generated";

        [Serializable] sealed class Manifest { public Asset[] assets; }
        [Serializable] sealed class Asset {
            public string kind, cityStyle, file, prefab, style;
            public float[] min, max;
        }

        public static void Run() {
            var args = Environment.GetCommandLineArgs();
            int flag = Array.IndexOf(args, "-metroManifest");
            if (flag < 0 || flag + 1 == args.Length) throw new ArgumentException("Pass the city model export directory.");
            string directory = args[flag + 1];
            var civic = Read(Path.Combine(directory, "civic"));
            var wayfinding = Read(Path.Combine(directory, "wayfinding"));
            if (civic.Length == 0 || !wayfinding.Any(asset => asset.kind == "guidepost"))
                throw new InvalidDataException("The city canopy and guidepost exports are required.");
            foreach (var asset in civic) Import(Path.Combine(directory, "civic"), asset);
            foreach (var asset in wayfinding.Where(asset => asset.kind == "guidepost"))
                Import(Path.Combine(directory, "wayfinding"), asset);
            RefreshPromotedGuideposts(Path.Combine(directory, "base-wayfinding"));
            RefreshPromotedExits(Path.Combine(directory, "base-civic"), true);
            RefreshPromotedExits(Path.Combine(directory, "exit"), false);
            AssetDatabase.SaveAssets();
        }

        static Asset[] Read(string directory) =>
            JsonUtility.FromJson<Manifest>(File.ReadAllText(Path.Combine(directory, "manifest.json"))).assets;

        static void RefreshPromotedGuideposts(string directory) {
            if (!Directory.Exists(directory)) return;
            foreach (var asset in Read(directory).Where(asset => asset.kind == "guidepost")) {
                var city = asset.cityStyle;
                if (!StationCityStyles.CityIds.Contains(city) || StationCityStyles.HasReferenceWayfinding(city) ||
                    asset.file != $"city-guidepost-{city}.glb" ||
                    asset.prefab != "CityGuidepost" + char.ToUpperInvariant(city[0]) + city.Substring(1))
                    throw new InvalidDataException("Invalid promoted guidepost export name: " + asset.file);
                RefreshPromotedModel(directory, asset);
            }
        }

        static void RefreshPromotedExits(string directory, bool cityCanopies) {
            if (!Directory.Exists(directory)) return;
            foreach (var asset in Read(directory)) {
                if (!cityCanopies && asset.style == "virtual") continue;
                bool matches;
                if (cityCanopies) {
                    var city = asset.cityStyle;
                    matches = StationCityStyles.CityIds.Contains(city) && !StationCityStyles.HasReferenceWayfinding(city) &&
                        asset.file == $"city-exit-{city}.glb" &&
                        asset.prefab == "CityExit" + char.ToUpperInvariant(city[0]) + city.Substring(1);
                } else {
                    matches = (asset.file == "exit.glb" && asset.prefab == "Exit") ||
                        Enumerable.Range(1, 4).Any(bays =>
                            (asset.file == $"exit-doorway-{bays}.glb" && asset.prefab == $"ExitDoorway{bays}") ||
                            (asset.file == $"exit-covered-{bays}.glb" && asset.prefab == $"ExitCovered{bays}") ||
                            (asset.file == $"exit-uncovered-{bays}.glb" && asset.prefab == $"ExitUncovered{bays}"));
                }
                if (!matches) throw new InvalidDataException("Invalid promoted exit export name: " + asset.file);
                RefreshPromotedModel(directory, asset);
            }
        }

        static void RefreshPromotedModel(string directory, Asset asset) {
            string modelPath = Generated + "/Models/" + asset.file;
            string prefabPath = Generated + "/Prefabs/" + asset.prefab + ".prefab";
            var prefab = AssetDatabase.LoadAssetAtPath<GameObject>(prefabPath);
            if (!prefab || !File.Exists(modelPath))
                throw new InvalidDataException("No promoted model to refresh: " + asset.file);
            ImportModel(directory, asset.file, modelPath);
            if (prefab.GetComponentsInChildren<MeshRenderer>(true).Length == 0)
                throw new InvalidDataException("No mesh renderers: " + prefabPath);
            StationMeshLodImporter.BakeRigidPrefab(prefab);
            Debug.Log("CITY_WAYFINDING_IMPORTED " + prefabPath);
        }

        static GameObject ImportModel(string directory, string file, string modelPath) {
            var data = File.ReadAllBytes(Path.Combine(directory, file));
            if (!File.Exists(modelPath) || !File.ReadAllBytes(modelPath).SequenceEqual(data))
                File.WriteAllBytes(modelPath, data);
            AssetDatabase.ImportAsset(modelPath, ImportAssetOptions.ForceSynchronousImport);
            var imported = AssetDatabase.LoadAssetAtPath<GameObject>(modelPath);
            if (!imported) throw new InvalidDataException("glTF import failed: " + file);
            return imported;
        }

        static void Import(string directory, Asset asset) {
            string city = asset.cityStyle;
            if (!StationCityStyles.HasReferenceWayfinding(city))
                throw new InvalidDataException("Unexpected city in the wayfinding export: " + city);
            string title = char.ToUpperInvariant(city[0]) + city.Substring(1);
            bool nameMatches = asset.kind == "guidepost"
                ? asset.file == "city-guidepost-" + city + ".glb" && asset.prefab == "CityGuidepost" + title
                : Enumerable.Range(1, 4).Any(bays =>
                    asset.file == $"city-exit-{city}-{bays}.glb" && asset.prefab == $"CityExit{title}{bays}");
            if (!nameMatches)
                throw new InvalidDataException("Invalid city model export name.");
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
                if (renderers.Length == 0) throw new InvalidDataException("No mesh renderers: " + asset.file);
                var bounds = renderers[0].bounds;
                foreach (var renderer in renderers) bounds.Encapsulate(renderer.bounds);
                var size = new Vector3(asset.max[0] - asset.min[0], asset.max[2] - asset.min[2], asset.max[1] - asset.min[1]);
                if (Vector3.Distance(bounds.size, size) > .02f)
                    throw new InvalidDataException("Imported bounds differ from export: " + asset.file);
                var prefab = PrefabUtility.SaveAsPrefabAsset(wrapper, prefabPath);
                if (!prefab)
                    throw new InvalidDataException("Could not save: " + prefabPath);
                StationMeshLodImporter.BakeRigidPrefab(prefab);
                Debug.Log("CITY_WAYFINDING_IMPORTED " + prefabPath);
            } finally {
                UnityEngine.Object.DestroyImmediate(wrapper);
            }
        }
    }
}

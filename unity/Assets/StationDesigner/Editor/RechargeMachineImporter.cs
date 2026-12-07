using System;
using System.IO;
using Unity.Pipeline.Commands;
using UnityEditor;
using UnityEngine;

namespace Metro.Editor {
    /// <summary>Promotes the two shared recharge machines exported by export-display.mjs.</summary>
    public static class RechargeMachineImporter {
        const string Generated = "Assets/StationDesigner/Generated";

        [Serializable] sealed class Manifest { public Asset[] assets; }
        [Serializable] sealed class Asset {
            public string paletteId, file, prefab;
            public float[] min, max;
        }

        [CliGroupCommand("metro", "Import and bake both card recharge machine prefabs.",
            Effect = CommandEffect.Destructive, Tags = new[] { "assets" })]
        internal static ExitCode ImportRechargeMachines(
            CommandContext cmd,
            [CliArg("export-path", "Directory containing the recharge manifest and GLBs.")] string exportPath) {
            ImportDirectory(exportPath);
            cmd.Log.Info("Imported both recharge machine prefabs and baked their rigid Mesh LODs.");
            return ExitCode.Success;
        }

        public static void Run() {
            var args = Environment.GetCommandLineArgs();
            int flag = Array.IndexOf(args, "-metroManifest");
            if (flag < 0 || flag + 1 == args.Length)
                throw new ArgumentException("Pass -metroManifest <exportDir>.");
            ImportDirectory(Path.GetFullPath(args[flag + 1]));
        }

        static void ImportDirectory(string exportPath) {
            var manifest = JsonUtility.FromJson<Manifest>(File.ReadAllText(Path.Combine(exportPath, "manifest.json")));
            if (manifest?.assets?.Length != 2 || manifest.assets[0].paletteId == manifest.assets[1].paletteId)
                throw new InvalidDataException("Expected one freestanding and one wall-mounted recharge machine.");
            foreach (var asset in manifest.assets) ImportAsset(exportPath, asset);
            AssetDatabase.SaveAssets();
        }

        static void ImportAsset(string directory, Asset asset) {
            string prefabName = asset.paletteId switch {
                "tvm-recharge" => "TvmRecharge",
                "tvm-recharge-wall" => "TvmRechargeWall",
                _ => throw new InvalidDataException("Unexpected recharge machine: " + asset.paletteId),
            };
            if (asset.file != asset.paletteId + ".glb" || asset.prefab != prefabName)
                throw new InvalidDataException("Unexpected recharge machine file or prefab name: " + asset.paletteId);
            string modelPath = Generated + "/Models/" + asset.file;
            string prefabPath = Generated + "/Prefabs/" + prefabName + ".prefab";
            File.Copy(Path.Combine(directory, asset.file), modelPath, true);
            AssetDatabase.ImportAsset(modelPath, ImportAssetOptions.ForceSynchronousImport);
            var model = AssetDatabase.LoadAssetAtPath<GameObject>(modelPath);
            if (!model) throw new InvalidDataException("Could not import " + modelPath);

            var wrapper = new GameObject(prefabName);
            try {
                var basis = new GameObject("Unity basis").transform;
                basis.SetParent(wrapper.transform, false);
                basis.localRotation = Quaternion.Euler(0, 180, 0);
                PrefabUtility.InstantiatePrefab(model, basis);
                var renderers = wrapper.GetComponentsInChildren<MeshRenderer>();
                if (renderers.Length == 0) throw new InvalidDataException("No mesh renderers in " + modelPath);
                var bounds = renderers[0].bounds;
                foreach (var renderer in renderers) bounds.Encapsulate(renderer.bounds);
                var min = new Vector3(asset.min[0], asset.min[2], asset.min[1]);
                var max = new Vector3(asset.max[0], asset.max[2], asset.max[1]);
                if (Vector3.Distance(bounds.min, min) > 0.01f || Vector3.Distance(bounds.max, max) > 0.01f)
                    throw new InvalidDataException($"Imported bounds differ from the web model for {modelPath}: {bounds}");
                var prefab = PrefabUtility.SaveAsPrefabAsset(wrapper, prefabPath);
                if (!prefab) throw new InvalidDataException("Could not save " + prefabPath);
                StationMeshLodImporter.BakeRigidPrefab(prefab);
            } finally {
                UnityEngine.Object.DestroyImmediate(wrapper);
            }
        }
    }
}

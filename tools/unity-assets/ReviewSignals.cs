using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;

namespace Metro.AssetExample
{
    /// <summary>
    /// Import the six Chinese traffic light variant GLBs exported by export-signals.mjs,
    /// wrap each in a prefab under the Unity gameplay basis, verify digest, bounds,
    /// triangles, materials, embedded LED textures and anchors, and save Signals.unity.
    /// </summary>
    public static class ReviewSignals
    {
        private const string Folder = "Assets/SignalsProof";
        private const string Scene = Folder + "/Signals.unity";

        [Serializable]
        private class Manifest
        {
            public Asset[] assets;
        }

        [Serializable]
        private class Asset
        {
            public string id, paletteId, variant, file, prefab, sha256;
            public float[] min, max;
            public int triangles, meshes, textures;
            public string[] materials;
            public Anchors anchors;
            public float heightMetres;
        }

        [Serializable]
        private class Anchors { public float[] AxisX, Front, Up, Approach; }

        public static void Import()
        {
            string evidence = Environment.GetEnvironmentVariable("METRO_BENCH_PROOF");
            Require(!string.IsNullOrEmpty(evidence), "METRO_BENCH_PROOF is not set");
            var manifest = JsonUtility.FromJson<Manifest>(
                File.ReadAllText(Path.Combine(evidence, "export", "manifest.json")));
            Require(manifest?.assets != null, "The signals manifest has no asset list");
            Require(manifest.assets.Length == 6, $"Expected 6 traffic light variants, got {manifest.assets.Length}");

            Directory.CreateDirectory(Folder);
            var summary = new List<string>();
            foreach (var asset in manifest.assets)
            {
                string model = $"{Folder}/{asset.file}";
                byte[] bytes = File.ReadAllBytes(Path.Combine(evidence, "export", asset.file));
                string digest = BitConverter.ToString(SHA256.Create().ComputeHash(bytes)).Replace("-", "").ToLowerInvariant();
                Require(digest == asset.sha256, $"{asset.id}: GLB digest differs from manifest");
                if (!File.Exists(model) || !bytes.SequenceEqual(File.ReadAllBytes(model)))
                    File.WriteAllBytes(model, bytes);

                AssetDatabase.ImportAsset(model, ImportAssetOptions.ForceSynchronousImport);
                var imported = AssetDatabase.LoadAssetAtPath<GameObject>(model);
                Require(imported != null, $"{asset.id}: glTFast did not produce a model");

                EditorSceneManager.NewScene(NewSceneSetup.EmptyScene);
                var root = new GameObject(Path.GetFileNameWithoutExtension(asset.prefab));
                var orientation = new GameObject("Unity basis").transform;
                orientation.SetParent(root.transform, false);
                PrefabUtility.InstantiatePrefab(imported, orientation);
                orientation.localRotation = Quaternion.Euler(0, 180, 0);

                CheckAnchor(root, "AxisX", Basis(asset.anchors.AxisX));
                CheckAnchor(root, "Front", Basis(asset.anchors.Front));
                CheckAnchor(root, "Up", Basis(asset.anchors.Up));
                CheckAnchor(root, "Approach", Basis(asset.anchors.Approach));

                var renderers = root.GetComponentsInChildren<MeshRenderer>();
                Require(renderers.Length == asset.meshes, $"{asset.id}: expected {asset.meshes} renderers, got {renderers.Length}");
                var bounds = renderers[0].bounds;
                foreach (var renderer in renderers) bounds.Encapsulate(renderer.bounds);
                Near(bounds.min, Basis(asset.min), $"{asset.id} minimum bounds");
                Near(bounds.max, Basis(asset.max), $"{asset.id} maximum bounds");

                int triangles = root.GetComponentsInChildren<MeshFilter>().Sum(f => f.sharedMesh.triangles.Length / 3);
                Require(triangles == asset.triangles, $"{asset.id}: expected {asset.triangles} triangles, got {triangles}");

                var importedMaterials = renderers.SelectMany(r => r.sharedMaterials).Distinct().ToArray();
                var materials = importedMaterials.Select(m => m.name).OrderBy(n => n, StringComparer.Ordinal).ToArray();
                Require(materials.SequenceEqual(asset.materials),
                    $"{asset.id}: unexpected materials {string.Join(", ", materials)}");
                foreach (var material in importedMaterials)
                {
                    Require(material.renderQueue < (int)RenderQueue.Transparent,
                        $"{asset.id}: {material.name} should stay opaque ({material.renderQueue})");
                }

                var textures = importedMaterials
                    .SelectMany(m => m.GetTexturePropertyNames().Select(m.GetTexture))
                    .Where(t => t != null).Distinct().ToArray();
                Require(textures.Length == asset.textures,
                    $"{asset.id}: expected {asset.textures} textures, got {textures.Length}");

                var front = FindAnchor(root, "Front");
                var approach = FindAnchor(root, "Approach");
                for (int i = 0; i < 4; i++)
                {
                    var rotation = Quaternion.Euler(0, i * 90, 0);
                    root.transform.rotation = rotation;
                    Near(front.position, rotation * Vector3.forward, $"{asset.id} front at facing {i}");
                    Near(approach.position, rotation * Vector3.back, $"{asset.id} approach at facing {i}");
                }
                root.transform.rotation = Quaternion.identity;

                string prefabPath = $"{Folder}/{asset.prefab}";
                Require(PrefabUtility.SaveAsPrefabAsset(root, prefabPath) != null,
                    $"{asset.id}: could not save wrapper prefab");
                UnityEngine.Object.DestroyImmediate(root);

                summary.Add($"{asset.variant}={triangles}t/{textures.Length}tex");
            }

            if (!File.Exists(Scene)) BuildReviewScene(manifest.assets);
            Debug.Log($"SIGNALS_IMPORT_OK {manifest.assets.Length} models {string.Join(" ", summary)}");
        }

        public static void BuildWeb()
        {
            PlayerSettings.WebGL.compressionFormat = WebGLCompressionFormat.Disabled;
            PlayerSettings.WebGL.decompressionFallback = false;
            PlayerSettings.WebGL.template = "APPLICATION:Default";
            var report = BuildPipeline.BuildPlayer(
                new[] { Scene }, Environment.GetEnvironmentVariable("METRO_BENCH_WEB"),
                BuildTarget.WebGL, BuildOptions.None);
            Require(report.summary.result == UnityEditor.Build.Reporting.BuildResult.Succeeded, report.summary.result.ToString());
        }

        private static void BuildReviewScene(Asset[] assets)
        {
            EditorSceneManager.NewScene(NewSceneSetup.EmptyScene);
            float cursor = 0f;
            foreach (var asset in assets)
            {
                var prefab = AssetDatabase.LoadAssetAtPath<GameObject>($"{Folder}/{asset.prefab}");
                Require(prefab != null, $"Missing prefab for {asset.id}");
                var instance = (GameObject)PrefabUtility.InstantiatePrefab(prefab);
                instance.name = Path.GetFileNameWithoutExtension(asset.prefab);
                instance.transform.position = new Vector3(cursor - asset.min[0], 0f, 0f);
                instance.transform.rotation = Quaternion.identity;
                float width = asset.max[0] - asset.min[0];
                cursor += Mathf.Max(2.5f, width + 1.2f);
            }

            float centre = cursor / 2f;
            var camera = new GameObject("Review camera").AddComponent<Camera>();
            camera.transform.position = new Vector3(centre, 4.5f, -46f);
            camera.transform.LookAt(new Vector3(centre, 3.2f, 0f));
            camera.fieldOfView = 34f;
            camera.nearClipPlane = 0.05f;
            camera.farClipPlane = 200f;
            camera.clearFlags = CameraClearFlags.SolidColor;
            camera.backgroundColor = new Color(0.22f, 0.30f, 0.38f);

            var light = new GameObject("Key light").AddComponent<Light>();
            light.type = LightType.Directional;
            light.intensity = 2.4f;
            light.transform.rotation = Quaternion.Euler(35, -35, 0);
            RenderSettings.ambientMode = UnityEngine.Rendering.AmbientMode.Flat;
            RenderSettings.ambientLight = Color.white * 0.45f;

            Require(EditorSceneManager.SaveScene(EditorSceneManager.GetActiveScene(), Scene),
                "Could not save the signals review scene");
        }

        private static Vector3 Basis(float[] v) => new Vector3(v[0], v[2], v[1]);

        private static Transform FindAnchor(GameObject root, string name) =>
            root.GetComponentsInChildren<Transform>().Single(child => child.name == name);

        private static void CheckAnchor(GameObject root, string name, Vector3 expected) =>
            Near(FindAnchor(root, name).position, expected, name);

        private static void Near(Vector3 actual, Vector3 expected, string field) =>
            Require(Vector3.Distance(actual, expected) < 0.002f, $"{field}: expected {expected:F4}, got {actual:F4}");

        private static void Require(bool condition, string reason)
        {
            if (!condition) throw new InvalidOperationException(reason);
        }
    }
}

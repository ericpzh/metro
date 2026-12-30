using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using Metro.App;
using Metro.App.Views;
using Metro.Build;
using Metro.View;
using Newtonsoft.Json.Linq;
using Unity.Pipeline.Commands;
using UnityEditor;
using UnityEngine;
using Object = UnityEngine.Object;

namespace Metro.Editor {
    /// <summary>
    /// Packages independent single-tier prefabs into
    /// <c>Assets/StationDesigner/Resources/ModelTiers/{Ultra,High,Balanced,Low}/&lt;PrefabName&gt;.prefab</c>.
    ///
    /// - Ultra prefabs preserve lossless geometry (canonical authored prefabs under <c>Generated/Prefabs/</c>
    ///   plus optional lossless GLB overrides from <c>ultra/</c>, e.g. unsimplified Blender trains).
    /// - High prefabs mirror canonical prefabs or apply optional simplified GLB overrides from <c>high/</c>.
    /// - Balanced and Low prefabs are built from direct tier GLB exports (matching Web's
    ///   direct 3-tier builders), extracting only the tier's meshes into
    ///   <c>Generated/ModelTierMeshes/{Ultra,High,Balanced,Low}/</c> and binding every renderer to the
    ///   canonical shared High URP materials so textures are never duplicated across tiers.
    /// </summary>
    public static class ModelTierPrefabBuilder {
        const string SourcePrefabsRoot = "Assets/StationDesigner/Generated/Prefabs/";
        const string SourceModelsRoot = "Assets/StationDesigner/Generated/Models/";
        const string ResourcesTiersRoot = "Assets/StationDesigner/Resources/ModelTiers/";
        const string TierMeshesRoot = "Assets/StationDesigner/Generated/ModelTierMeshes/";
        const string LegacyModelLodsRoot = "Assets/StationDesigner/Resources/ModelLods";

        [MenuItem("Metro/Station Game/Build Model Tiers")]
        public static void BuildAllDefault() {
            string exportRoot = Path.GetFullPath(Path.Combine(Application.dataPath, "..", "Build", "model-tiers"));
            BuildAllFromExport(exportRoot);
        }

        public static void BuildAllFromCommandLine() {
            string[] args = Environment.GetCommandLineArgs();
            int flag = Array.IndexOf(args, "-metroModelTierExport");
            string exportRoot = flag >= 0 && flag + 1 < args.Length
                ? Path.GetFullPath(args[flag + 1])
                : Path.GetFullPath(Path.Combine(Application.dataPath, "..", "Build", "model-tiers"));
            int onlyFlag = Array.IndexOf(args, "-metroModelTierOnly");
            string[] onlyFilter = onlyFlag >= 0 && onlyFlag + 1 < args.Length && !string.IsNullOrWhiteSpace(args[onlyFlag + 1])
                ? args[onlyFlag + 1].Split(',').Select(s => s.Trim()).Where(s => s.Length > 0).ToArray()
                : null;
            BuildAllFromExport(exportRoot, onlyFilter);
        }

        [CliGroupCommand("metro", "Install collector-shoe.glb onto every third-rail Formation prefab at each pantograph bogie.",
            Effect = CommandEffect.Destructive, Tags = new[] { "assets" })]
        internal static ExitCode InstallCollectorShoesCli(CommandContext cmd) {
            int updated = InstallCollectorShoesOnThirdRailFormations();
            cmd.Log.Info($"Installed collector-shoe.glb onto {updated} third-rail formation prefabs.");
            return ExitCode.Success;
        }

        public static int InstallCollectorShoesOnThirdRailFormations() {
            const float bogieInsetFromPantograph = 0.925f;
            string shoeModelPath = SourceModelsRoot + "collector-shoe.glb";
            AssetDatabase.ImportAsset(shoeModelPath, ImportAssetOptions.ForceSynchronousImport);
            var shoeModel = AssetDatabase.LoadAssetAtPath<GameObject>(shoeModelPath);
            if (shoeModel == null) {
                throw new InvalidOperationException("Missing promoted collector-shoe model at " + shoeModelPath);
            }

            var thirdRailRegex = new Regex(@"^Formation(?<stock>[A-Z])(?<cars>\d)ThirdRail(?<suffix>[A-Za-z0-9]*)$", RegexOptions.CultureInvariant);
            var panRegex = new Regex(@"^Pan(?<car>\d+)$", RegexOptions.CultureInvariant);
            var carRegex = new Regex(@"^Car(?<car>\d+)-", RegexOptions.CultureInvariant);

            var prefabs = AssetDatabase.FindAssets("t:Prefab", new[] { SourcePrefabsRoot.TrimEnd('/') })
                .Select(AssetDatabase.GUIDToAssetPath)
                .OrderBy(p => p, StringComparer.OrdinalIgnoreCase)
                .ToArray();

            int updated = 0;
            foreach (string path in prefabs) {
                string stem = Path.GetFileNameWithoutExtension(path);
                var match = thirdRailRegex.Match(stem);
                if (!match.Success) continue;

                string stock = match.Groups["stock"].Value;
                string cars = match.Groups["cars"].Value;
                string overheadPath = $"{SourcePrefabsRoot}Formation{stock}{cars}Overhead.prefab";
                var overheadPrefab = AssetDatabase.LoadAssetAtPath<GameObject>(overheadPath);
                if (overheadPrefab == null) {
                    throw new InvalidOperationException("Missing matching overhead formation prefab: " + overheadPath);
                }

                var overheadConsist = overheadPrefab.GetComponentsInChildren<Transform>(true)
                    .FirstOrDefault(t => t.name == "Consist");
                if (overheadConsist == null) {
                    throw new InvalidOperationException("Overhead formation has no Consist node: " + overheadPath);
                }

                var carXByIndex = new Dictionary<int, float>();
                var panXByIndex = new SortedDictionary<int, float>();
                for (int i = 0; i < overheadConsist.childCount; i++) {
                    var child = overheadConsist.GetChild(i);
                    var cm = carRegex.Match(child.name);
                    if (cm.Success) {
                        carXByIndex[int.Parse(cm.Groups["car"].Value)] = child.localPosition.x;
                        continue;
                    }
                    var pm = panRegex.Match(child.name);
                    if (pm.Success) {
                        panXByIndex[int.Parse(pm.Groups["car"].Value)] = child.localPosition.x;
                    }
                }
                if (panXByIndex.Count == 0) {
                    throw new InvalidOperationException("Overhead formation has zero Pan nodes: " + overheadPath);
                }

                var root = PrefabUtility.LoadPrefabContents(path);
                try {
                    var consist = root.GetComponentsInChildren<Transform>(true)
                        .FirstOrDefault(t => t.name == "Consist");
                    if (consist == null) {
                        throw new InvalidOperationException("Third-rail formation has no Consist node: " + path);
                    }

                    // Idempotent: remove any previous Shoe* children before installing fresh instances.
                    for (int i = consist.childCount - 1; i >= 0; i--) {
                        var child = consist.GetChild(i);
                        if (child.name.StartsWith("Shoe", StringComparison.Ordinal)) {
                            Object.DestroyImmediate(child.gameObject);
                        }
                    }

                    foreach (var kv in panXByIndex) {
                        int carIdx = kv.Key;
                        float panX = kv.Value;
                        if (!carXByIndex.TryGetValue(carIdx, out float carX)) {
                            throw new InvalidOperationException($"Missing Car{carIdx} in {overheadPath}");
                        }
                        float shoeX = panX + (carX >= panX ? 1f : -1f) * bogieInsetFromPantograph;
                        var shoeRoot = new GameObject("Shoe" + carIdx);
                        shoeRoot.transform.SetParent(consist, false);
                        shoeRoot.transform.localPosition = new Vector3(shoeX, 0f, 0f);
                        shoeRoot.transform.localRotation = Quaternion.identity;
                        shoeRoot.transform.localScale = Vector3.one;
                        PrefabUtility.InstantiatePrefab(shoeModel, shoeRoot.transform);
                    }

                    PrefabUtility.SaveAsPrefabAsset(root, path);
                    updated++;
                } finally {
                    PrefabUtility.UnloadPrefabContents(root);
                }
            }

            AssetDatabase.SaveAssets();
            AssetDatabase.Refresh(ImportAssetOptions.ForceSynchronousImport);
            Debug.Log($"COLLECTOR_SHOES_INSTALLED {updated} third-rail formations");
            return updated;
        }

        [CliGroupCommand("metro", "Build independent Ultra/High/Balanced/Low tier prefabs from exported tier GLBs.",
            Effect = CommandEffect.Destructive, Tags = new[] { "assets" })]
        internal static ExitCode BuildModelTiersCli(
            CommandContext cmd,
            [CliArg("export-path", "Directory containing optional ultra/high and balanced/low exported GLBs.")] string exportPath = null,
            [CliArg("only", "Optional comma-separated prefab stems to rebuild without touching other prefabs.")] string only = null) {
            string root = string.IsNullOrWhiteSpace(exportPath)
                ? Path.GetFullPath(Path.Combine(Application.dataPath, "..", "Build", "model-tiers"))
                : Path.GetFullPath(exportPath);
            var filter = string.IsNullOrWhiteSpace(only)
                ? null
                : only.Split(',').Select(s => s.Trim()).Where(s => s.Length > 0).ToArray();
            BuildAllFromExport(root, filter);
            cmd.Log.Info("Built independent Ultra/High/Balanced/Low model tier prefabs from " + root);
            return ExitCode.Success;
        }

        public static void BuildAllFromExport(string exportRoot, IEnumerable<string> onlyPrefabs = null) {
            EnsureFolder("Assets/StationDesigner/Resources");
            EnsureFolder("Assets/StationDesigner/Resources/ModelTiers");
            EnsureFolder(ResourcesTiersRoot + "Ultra");
            EnsureFolder(ResourcesTiersRoot + "High");
            EnsureFolder(ResourcesTiersRoot + "Balanced");
            EnsureFolder(ResourcesTiersRoot + "Low");
            EnsureFolder("Assets/StationDesigner/Generated/ModelTierMeshes");
            EnsureFolder(TierMeshesRoot + "Ultra");
            EnsureFolder(TierMeshesRoot + "High");
            EnsureFolder(TierMeshesRoot + "Balanced");
            EnsureFolder(TierMeshesRoot + "Low");

            var prefabs = RuntimeAndTrainPrefabPaths().ToList();
            if (onlyPrefabs != null) {
                var patterns = onlyPrefabs.Where(s => !string.IsNullOrWhiteSpace(s)).ToArray();
                prefabs = prefabs.Where(p => {
                    string stem = Path.GetFileNameWithoutExtension(p);
                    for (int i = 0; i < patterns.Length; i++) {
                        string pat = patterns[i];
                        if (pat.EndsWith("*", StringComparison.Ordinal)) {
                            if (stem.StartsWith(pat.Substring(0, pat.Length - 1), StringComparison.OrdinalIgnoreCase)) return true;
                        } else if (string.Equals(stem, pat, StringComparison.OrdinalIgnoreCase)) {
                            return true;
                        }
                    }
                    return false;
                }).ToList();
            }
            Debug.Log($"MODEL_TIERS_START prefabs={prefabs.Count} exportRoot={exportRoot}");

            // 1. Canonical material map across all Generated/Models/*.glb so all tiers reuse shared materials/textures.
            var globalMaterialsByName = CollectGlobalCanonicalMaterials();

            // 2. Lossless Ultra tier prefabs (canonical prefabs + optional ultra/ lossless overrides, unclamped).
            string ultraDir = Path.Combine(exportRoot, "ultra");
            if (Directory.Exists(ultraDir)) {
                BuildTierPrefabsFromExport(prefabs, ModelDetailTier.Ultra, ultraDir, globalMaterialsByName, clampToCanonical: false);
            } else {
                BuildCanonicalTierPrefabs(prefabs, ModelDetailTier.Ultra);
            }

            // 3. High tier prefabs (canonical prefabs, or reduced high/ overrides when present).
            string highDir = Path.Combine(exportRoot, "high");
            if (Directory.Exists(highDir)) {
                BuildTierPrefabsFromExport(prefabs, ModelDetailTier.High, highDir, globalMaterialsByName, clampToCanonical: true);
            } else {
                BuildCanonicalTierPrefabs(prefabs, ModelDetailTier.High);
            }

            // 4. Balanced & Low tier prefabs from exported GLBs.
            BuildTierPrefabsFromExport(prefabs, ModelDetailTier.Balanced, Path.Combine(exportRoot, "balanced"), globalMaterialsByName, clampToCanonical: true);
            BuildTierPrefabsFromExport(prefabs, ModelDetailTier.Low, Path.Combine(exportRoot, "low"), globalMaterialsByName, clampToCanonical: true);

            // 5. Regenerate RuntimeCatalogue & TrainCatalogue using resourceName (zero serialized GameObject prefab references).
            RuntimeCatalogue.Generate();
            TrainCatalogueBuilder.Generate();

            AssetDatabase.SaveAssets();
            AssetDatabase.Refresh(ImportAssetOptions.ForceSynchronousImport);

            // 6. Write fresh inventory and coverage CSVs.
            WriteDefaultModelLodInventory();
            AuditRigidCoverage();
            Debug.Log("MODEL_TIERS_OK built Ultra/High/Balanced/Low prefabs for " + prefabs.Count + " prefabs.");
        }

        static void BuildCanonicalTierPrefabs(List<string> prefabs, ModelDetailTier tier) {
            string folder = ModelDetailTiers.FolderName(tier);
            int copied = 0;
            foreach (var srcPath in prefabs) {
                string fileName = Path.GetFileName(srcPath);
                string dstPath = ResourcesTiersRoot + folder + "/" + fileName;
                if (File.Exists(dstPath)) AssetDatabase.DeleteAsset(dstPath);
                if (!AssetDatabase.CopyAsset(srcPath, dstPath))
                    throw new IOException($"Could not copy {folder} tier prefab: {srcPath} -> {dstPath}");
                copied++;
            }
            Debug.Log($"MODEL_TIERS_{folder.ToUpperInvariant()} copied={copied}");
        }

        static Dictionary<string, Material> CollectGlobalCanonicalMaterials() {
            var map = new Dictionary<string, Material>(StringComparer.Ordinal);
            foreach (var guid in AssetDatabase.FindAssets("", new[] { SourceModelsRoot.TrimEnd('/') })) {
                var path = AssetDatabase.GUIDToAssetPath(guid);
                if (!path.EndsWith(".glb", StringComparison.OrdinalIgnoreCase)) continue;
                foreach (var obj in AssetDatabase.LoadAllAssetsAtPath(path)) {
                    if (obj is Material mat && !string.IsNullOrEmpty(mat.name) && !map.ContainsKey(mat.name)) {
                        map[mat.name] = mat;
                    }
                }
            }
            return map;
        }

        static Dictionary<string, Material> CollectModelMaterials(string highModelPath) {
            var map = new Dictionary<string, Material>(StringComparer.Ordinal);
            if (string.IsNullOrEmpty(highModelPath) || !File.Exists(highModelPath)) return map;
            foreach (var obj in AssetDatabase.LoadAllAssetsAtPath(highModelPath)) {
                if (obj is Material mat && !string.IsNullOrEmpty(mat.name)) {
                    map[mat.name] = mat;
                }
            }
            return map;
        }

        static void BuildTierPrefabsFromExport(
            List<string> prefabs,
            ModelDetailTier tier,
            string tierExportDir,
            Dictionary<string, Material> globalMaterialsByName,
            bool clampToCanonical) {
            string folder = ModelDetailTiers.FolderName(tier);
            string stageRoot = "Assets/__TierStage_" + folder + "_" + Guid.NewGuid().ToString("N");
            var exportedTemplates = new Dictionary<string, GameObject>(StringComparer.OrdinalIgnoreCase);

            try {
                if (Directory.Exists(tierExportDir)) {
                    var glbFiles = Directory.GetFiles(tierExportDir, "*.glb", SearchOption.TopDirectoryOnly)
                        .OrderBy(p => p, StringComparer.OrdinalIgnoreCase)
                        .ToArray();
                    if (glbFiles.Length > 0) {
                        Directory.CreateDirectory(stageRoot);
                        foreach (var srcGlb in glbFiles) {
                            string fileName = Path.GetFileName(srcGlb);
                            string dstGlb = stageRoot + "/" + fileName;
                            File.Copy(srcGlb, dstGlb, overwrite: true);
                            string canonicalMeta = SourceModelsRoot + fileName + ".meta";
                            if (File.Exists(canonicalMeta)) {
                                string metaText = File.ReadAllText(canonicalMeta);
                                metaText = Regex.Replace(metaText, @"(?m)^guid: [a-f0-9]+", "guid: " + Guid.NewGuid().ToString("N"));
                                File.WriteAllText(dstGlb + ".meta", metaText);
                            }
                        }
                        AssetDatabase.Refresh(ImportAssetOptions.ForceSynchronousImport);

                        foreach (var srcGlb in glbFiles) {
                            string fileName = Path.GetFileName(srcGlb);
                            string stem = Path.GetFileNameWithoutExtension(fileName);
                            string stagedGlbPath = stageRoot + "/" + fileName;
                            var importedRoot = AssetDatabase.LoadAssetAtPath<GameObject>(stagedGlbPath);
                            if (importedRoot == null) {
                                Debug.LogWarning($"MODEL_TIERS_{folder}_SKIP could not import {stagedGlbPath}");
                                continue;
                            }
                            string highModelPath = SourceModelsRoot + fileName;
                            var localMaterials = CollectModelMaterials(highModelPath);
                            var meshLibPath = TierMeshesRoot + folder + "/" + stem + ".asset";
                            var template = ExtractDetachedModelTemplate(importedRoot, stem, tier, meshLibPath, localMaterials, globalMaterialsByName);
                            exportedTemplates[fileName] = template;
                        }
                    }
                }

                int rebuilt = 0, copiedFallback = 0;
                foreach (var srcPrefabPath in prefabs) {
                    string prefabFileName = Path.GetFileName(srcPrefabPath);
                    string dstPrefabPath = ResourcesTiersRoot + folder + "/" + prefabFileName;
                    var srcPrefab = AssetDatabase.LoadAssetAtPath<GameObject>(srcPrefabPath);
                    if (srcPrefab == null) continue;

                    var instance = (GameObject)PrefabUtility.InstantiatePrefab(srcPrefab);
                    try {
                        bool replacedAny = ReplaceModelInstancesWithTierTemplates(instance.transform, exportedTemplates);
                        int canonicalTris = MeasurePrefab(srcPrefab).tris;
                        int candidateTris = replacedAny ? MeasurePrefab(instance).tris : canonicalTris;
                        if (replacedAny && (!clampToCanonical || candidateTris <= canonicalTris)) {
                            PrefabUtility.SaveAsPrefabAsset(instance, dstPrefabPath);
                            rebuilt++;
                        } else {
                            if (File.Exists(dstPrefabPath)) AssetDatabase.DeleteAsset(dstPrefabPath);
                            AssetDatabase.CopyAsset(srcPrefabPath, dstPrefabPath);
                            copiedFallback++;
                        }
                    } finally {
                        Object.DestroyImmediate(instance);
                    }
                }
                Debug.Log($"MODEL_TIERS_{folder} templates={exportedTemplates.Count} rebuiltPrefabs={rebuilt} copiedFallback={copiedFallback}");
            } finally {
                exportedTemplates.Clear();
                if (AssetDatabase.IsValidFolder(stageRoot)) {
                    AssetDatabase.DeleteAsset(stageRoot);
                }
            }
        }

        static GameObject ExtractDetachedModelTemplate(
            GameObject importedRoot,
            string stem,
            ModelDetailTier tier,
            string meshLibPath,
            Dictionary<string, Material> localMaterials,
            Dictionary<string, Material> globalMaterials) {
            var meshLib = AssetDatabase.LoadAssetAtPath<ModelTierMeshLibrary>(meshLibPath);
            if (meshLib == null) {
                meshLib = ScriptableObject.CreateInstance<ModelTierMeshLibrary>();
                AssetDatabase.CreateAsset(meshLib, meshLibPath);
            }
            var oldMeshes = AssetDatabase.LoadAllAssetsAtPath(meshLibPath).OfType<Mesh>().ToArray();
            var clonedMeshes = new Dictionary<Mesh, Mesh>();
            var meshList = new List<Mesh>();

            var clone = Object.Instantiate(importedRoot);
            clone.name = importedRoot.name;
            try {
                // Keep canonical AnimationClips from the High model if any exist so train door animations never depend on temp GLBs.
                var highModel = AssetDatabase.LoadAssetAtPath<GameObject>(SourceModelsRoot + stem + ".glb");
                Dictionary<string, AnimationClip> canonicalClips = null;
                if (highModel != null) {
                    canonicalClips = AssetDatabase.LoadAllAssetsAtPath(SourceModelsRoot + stem + ".glb")
                        .OfType<AnimationClip>()
                        .Where(c => c != null && !c.name.StartsWith("__preview__", StringComparison.Ordinal))
                        .GroupBy(c => c.name, StringComparer.Ordinal)
                        .ToDictionary(g => g.Key, g => g.First(), StringComparer.Ordinal);
                }

                foreach (var mf in clone.GetComponentsInChildren<MeshFilter>(true)) {
                    var srcMesh = mf.sharedMesh;
                    if (srcMesh == null) continue;
                    if (!clonedMeshes.TryGetValue(srcMesh, out var savedMesh)) {
                        savedMesh = Object.Instantiate(srcMesh);
                        savedMesh.name = string.IsNullOrEmpty(srcMesh.name) ? (stem + "_mesh_" + meshList.Count) : srcMesh.name;
                        AssetDatabase.AddObjectToAsset(savedMesh, meshLib);
                        clonedMeshes[srcMesh] = savedMesh;
                        meshList.Add(savedMesh);
                    }
                    mf.sharedMesh = savedMesh;
                }

                foreach (var mr in clone.GetComponentsInChildren<MeshRenderer>(true)) {
                    var mats = mr.sharedMaterials;
                    if (mats == null || mats.Length == 0) continue;
                    var mapped = new Material[mats.Length];
                    for (int i = 0; i < mats.Length; i++) {
                        var srcMat = mats[i];
                        if (srcMat == null) continue;
                        if (localMaterials.TryGetValue(srcMat.name, out var canonical) ||
                            globalMaterials.TryGetValue(srcMat.name, out canonical)) {
                            mapped[i] = canonical;
                        } else if (localMaterials.Count > 0) {
                            mapped[i] = localMaterials.Values.First();
                        } else {
                            mapped[i] = srcMat;
                        }
                    }
                    mr.sharedMaterials = mapped;
                }

                if (canonicalClips != null && canonicalClips.Count > 0) {
                    foreach (var anim in clone.GetComponentsInChildren<Animation>(true)) {
                        var clipNames = new List<string>();
                        foreach (AnimationState state in anim) {
                            if (state != null && !string.IsNullOrEmpty(state.name)) clipNames.Add(state.name);
                        }
                        foreach (var name in clipNames) {
                            anim.RemoveClip(name);
                            if (canonicalClips.TryGetValue(name, out var canonicalClip)) {
                                anim.AddClip(canonicalClip, name);
                            }
                        }
                        if (anim.clip != null && canonicalClips.TryGetValue(anim.clip.name, out var defaultClip)) {
                            anim.clip = defaultClip;
                        }
                    }
                }

                meshLib.sourceModel = stem + ".glb";
                meshLib.tier = tier;
                meshLib.meshes = meshList.ToArray();
                EditorUtility.SetDirty(meshLib);
                foreach (var stale in oldMeshes) {
                    if (stale != null && !meshList.Contains(stale)) Object.DestroyImmediate(stale, true);
                }
                AssetDatabase.SaveAssetIfDirty(meshLib);

                string tierModelPrefabPath = Path.ChangeExtension(meshLibPath, ".prefab");
                return PrefabUtility.SaveAsPrefabAsset(clone, tierModelPrefabPath);
            } finally {
                Object.DestroyImmediate(clone);
            }
        }

        static bool ReplaceModelInstancesWithTierTemplates(Transform root, Dictionary<string, GameObject> templates) {
            if (templates.Count == 0) return false;
            var targets = new List<(Transform Node, string ModelFile)>();
            CollectNestedModelInstances(root, templates, targets);
            if (targets.Count == 0) return false;

            // Unpack the outer prefab instance so child nodes can be replaced cleanly without PrefabInstance override conflicts.
            if (PrefabUtility.IsPartOfPrefabInstance(root.gameObject)) {
                PrefabUtility.UnpackPrefabInstance(root.gameObject, PrefabUnpackMode.Completely, InteractionMode.AutomatedAction);
            }

            bool replacedAny = false;
            foreach (var (node, modelFile) in targets) {
                if (node == null || !templates.TryGetValue(modelFile, out var template) || template == null) continue;
                var parent = node.parent;
                int siblingIndex = node.GetSiblingIndex();
                string nodeName = node.name;
                Vector3 localPos = node.localPosition;
                Quaternion localRot = node.localRotation;
                Vector3 localScale = node.localScale;
                bool activeSelf = node.gameObject.activeSelf;

                var replacement = (GameObject)PrefabUtility.InstantiatePrefab(template, parent);
                replacement.name = nodeName;
                replacement.transform.SetSiblingIndex(siblingIndex);
                replacement.transform.localPosition = localPos;
                replacement.transform.localRotation = localRot;
                replacement.transform.localScale = localScale;
                replacement.SetActive(activeSelf);

                Object.DestroyImmediate(node.gameObject);
                replacedAny = true;
            }
            return replacedAny;
        }

        static void CollectNestedModelInstances(
            Transform node,
            Dictionary<string, GameObject> templates,
            List<(Transform Node, string ModelFile)> results) {
            if (node == null) return;
            if (PrefabUtility.IsAnyPrefabInstanceRoot(node.gameObject)) {
                string assetPath = PrefabUtility.GetPrefabAssetPathOfNearestInstanceRoot(node.gameObject);
                if (!string.IsNullOrEmpty(assetPath) &&
                    assetPath.StartsWith(SourceModelsRoot, StringComparison.OrdinalIgnoreCase) &&
                    assetPath.EndsWith(".glb", StringComparison.OrdinalIgnoreCase)) {
                    string modelFile = Path.GetFileName(assetPath);
                    if (templates.ContainsKey(modelFile)) {
                        results.Add((node, modelFile));
                        return;
                    }
                }
            }
            for (int i = 0; i < node.childCount; i++) {
                CollectNestedModelInstances(node.GetChild(i), templates, results);
            }
        }

        static IEnumerable<string> RuntimeAndTrainPrefabPaths() => AssetDatabase.GetAllAssetPaths()
            .Where(path => path.StartsWith(SourcePrefabsRoot, StringComparison.Ordinal) &&
                           path.EndsWith(".prefab", StringComparison.Ordinal))
            .OrderBy(path => path, StringComparer.Ordinal);

        static IEnumerable<string> RigidPrefabPaths() => RuntimeAndTrainPrefabPaths()
            .Where(path => !Path.GetFileName(path).StartsWith("Formation", StringComparison.Ordinal));

        static IEnumerable<string> FormationPrefabPaths() => RuntimeAndTrainPrefabPaths()
            .Where(path => Path.GetFileName(path).StartsWith("Formation", StringComparison.Ordinal));

        static void EnsureFolder(string assetFolderPath) {
            assetFolderPath = assetFolderPath.TrimEnd('/');
            if (AssetDatabase.IsValidFolder(assetFolderPath)) return;
            string parent = Path.GetDirectoryName(assetFolderPath)?.Replace('\\', '/');
            string leaf = Path.GetFileName(assetFolderPath);
            if (!string.IsNullOrEmpty(parent) && !AssetDatabase.IsValidFolder(parent)) EnsureFolder(parent);
            AssetDatabase.CreateFolder(parent, leaf);
        }

        [MenuItem("Metro/Station Game/Audit Rigid Model Tier Coverage")]
        public static void AuditRigidCoverage() {
            var lines = new List<string> { "prefab,meshes,threeTiers,reused,unresolved,hasMeshSource" };
            foreach (var path in RigidPrefabPaths()) {
                string name = Path.GetFileNameWithoutExtension(path);
                var high = AssetDatabase.LoadAssetAtPath<GameObject>(ResourcesTiersRoot + "High/" + name + ".prefab");
                var balanced = AssetDatabase.LoadAssetAtPath<GameObject>(ResourcesTiersRoot + "Balanced/" + name + ".prefab");
                var low = AssetDatabase.LoadAssetAtPath<GameObject>(ResourcesTiersRoot + "Low/" + name + ".prefab");
                if (high == null) continue;
                var sources = high.GetComponentsInChildren<MeshFilter>(true)
                    .Select(f => f.sharedMesh).Where(m => m != null).Distinct().ToArray();
                bool hasAll = balanced != null && low != null;
                int reduced = hasAll ? sources.Length : 0;
                int unresolved = hasAll ? 0 : sources.Length;
                lines.Add($"\"{path.Replace("\"", "\"\"")}\",{sources.Length},{reduced},0,{unresolved},{sources.Length != 0}");
            }
            const string output = "../.preview/unity/model-lod-rigid-coverage.csv";
            Directory.CreateDirectory(Path.GetDirectoryName(output));
            File.WriteAllLines(output, lines);
            Debug.Log($"Recorded {lines.Count - 1} rigid prefabs in {Path.GetFullPath(output)}.");
        }

        [CliGroupCommand("metro",
            "Write the Unity per-model independent-tier triangle inventory JSON.",
            Effect = CommandEffect.ReadOnly, Tags = new[] { "tests" })]
        internal static ExitCode ModelLodInventory(
            CommandContext cmd,
            [CliArg("output-path", "Output JSON path; defaults to .preview/unity/model-lod-inventory.json.")] string outputPath = null) {
            string path = string.IsNullOrWhiteSpace(outputPath)
                ? Path.GetFullPath(Path.Combine(Application.dataPath, "..", "..", ".preview", "unity", "model-lod-inventory.json"))
                : Path.GetFullPath(outputPath);
            WriteModelLodInventory(path);
            cmd.Log.Info("Wrote Unity model tier inventory to " + path);
            return ExitCode.Success;
        }

        [MenuItem("Metro/Station Game/Write Model LOD Inventory")]
        public static void WriteDefaultModelLodInventory() {
            string path = Path.GetFullPath(Path.Combine(Application.dataPath, "..", "..", ".preview", "unity", "model-lod-inventory.json"));
            WriteModelLodInventory(path);
            Debug.Log("Wrote Unity model tier inventory to " + path);
        }

        static (int tris, int nonTri, int filterCount, int distinctMeshes) MeasurePrefab(GameObject prefab) {
            if (prefab == null) return (0, 0, 0, 0);
            var filters = prefab.GetComponentsInChildren<MeshFilter>(true);
            var distinct = new HashSet<Mesh>();
            int tris = 0, nonTri = 0, filterCount = 0;
            foreach (var f in filters) {
                var m = f.sharedMesh;
                if (m == null) continue;
                filterCount++;
                distinct.Add(m);
                for (int s = 0; s < m.subMeshCount; s++) {
                    if (m.GetTopology(s) != MeshTopology.Triangles) {
                        nonTri++;
                        continue;
                    }
                    tris += (int)(m.GetIndexCount(s) / 3);
                }
            }
            return (tris, nonTri, filterCount, distinct.Count);
        }

        public static void WriteModelLodInventory(string outputPath) {
            var rigid = new JArray();
            foreach (var path in RigidPrefabPaths()) {
                string name = Path.GetFileNameWithoutExtension(path);
                var high = AssetDatabase.LoadAssetAtPath<GameObject>(ResourcesTiersRoot + "High/" + name + ".prefab")
                    ?? AssetDatabase.LoadAssetAtPath<GameObject>(path);
                var balanced = AssetDatabase.LoadAssetAtPath<GameObject>(ResourcesTiersRoot + "Balanced/" + name + ".prefab") ?? high;
                var low = AssetDatabase.LoadAssetAtPath<GameObject>(ResourcesTiersRoot + "Low/" + name + ".prefab") ?? high;
                if (high == null || high.GetComponentInChildren<SkinnedMeshRenderer>(true) != null) continue;
                var m0 = MeasurePrefab(high);
                var m1 = MeasurePrefab(balanced);
                var m2 = MeasurePrefab(low);
                rigid.Add(new JObject {
                    ["name"] = name,
                    ["prefab"] = path,
                    ["meshFilters"] = m0.filterCount,
                    ["distinctMeshes"] = m0.distinctMeshes,
                    ["threeTiers"] = (balanced != high && low != high) ? m0.distinctMeshes : 0,
                    ["reused"] = (balanced == high && low == high) ? m0.distinctMeshes : 0,
                    ["lod0"] = m0.tris,
                    ["lod1"] = m1.tris,
                    ["lod2"] = m2.tris,
                    ["nonTriangleSubmeshes"] = m0.nonTri,
                });
            }

            var trains = new JArray();
            foreach (var path in FormationPrefabPaths()) {
                string name = Path.GetFileNameWithoutExtension(path);
                var high = AssetDatabase.LoadAssetAtPath<GameObject>(ResourcesTiersRoot + "High/" + name + ".prefab")
                    ?? AssetDatabase.LoadAssetAtPath<GameObject>(path);
                var balanced = AssetDatabase.LoadAssetAtPath<GameObject>(ResourcesTiersRoot + "Balanced/" + name + ".prefab") ?? high;
                var low = AssetDatabase.LoadAssetAtPath<GameObject>(ResourcesTiersRoot + "Low/" + name + ".prefab") ?? high;
                var m0 = MeasurePrefab(high);
                var m1 = MeasurePrefab(balanced);
                var m2 = MeasurePrefab(low);
                trains.Add(new JObject {
                    ["name"] = name,
                    ["prefab"] = path,
                    ["lod0"] = m0.tris,
                    ["lod1"] = m1.tris,
                    ["lod2"] = m2.tris,
                });
            }

            var generated = MeasureProceduralProbes();

            var root = new JObject {
                ["unityVersion"] = Application.unityVersion,
                ["architecture"] = "independent-model-tiers",
                ["rigidPrefabs"] = rigid,
                ["generatedModules"] = generated,
                ["trains"] = trains,
            };
            Directory.CreateDirectory(Path.GetDirectoryName(outputPath));
            File.WriteAllText(outputPath, root.ToString(Newtonsoft.Json.Formatting.Indented) + "\n");
        }

        static JArray MeasureProceduralProbes() {
            var list = new JArray();
            var prev = ModelDetailTiers.Active;
            try {
                int[] MeasureTrack(bool ballast) {
                    var counts = new int[3];
                    for (int t = 0; t < 3; t++) {
                        ModelDetailTiers.Active = (ModelDetailTier)t;
                        var geom = RailRunGeometry.Build(
                            width: 4f, depth: 3f, scale: 1f, thirdRailSide: 0, catenary: true,
                            bridge: null,
                            catenaryOptions: new RailCatenaryOptions { Style = "gantry", VehicleWidth = 3.0f },
                            ballasted: ballast);
                        counts[t] = geom.Bed.TriangleCount + geom.Deck.TriangleCount + geom.Ballast.TriangleCount +
                            geom.BallastSleeper.TriangleCount + geom.Steel.TriangleCount + geom.Dark.TriangleCount +
                            geom.Power.TriangleCount + geom.Insulator.TriangleCount + geom.Panel.TriangleCount +
                            geom.Copper.TriangleCount + geom.Stopper.TriangleCount;
                    }
                    return counts;
                }
                var slabTrack = MeasureTrack(false);
                list.Add(new JObject {
                    ["name"] = "track (4-cell slab + catenary)",
                    ["lod0"] = slabTrack[0], ["lod1"] = slabTrack[1], ["lod2"] = slabTrack[2],
                    ["note"] = "Direct per-tier fasteners, clips, bolts, insulators, and tubes.",
                });
                var ballastTrack = MeasureTrack(true);
                list.Add(new JObject {
                    ["name"] = "track (4-cell ballast + catenary)",
                    ["lod0"] = ballastTrack[0], ["lod1"] = ballastTrack[1], ["lod2"] = ballastTrack[2],
                    ["note"] = "Direct per-tier crushed stone rocks, fasteners, and tubes.",
                });
                var grassCounts = new int[3];
                for (int t = 0; t < 3; t++) {
                    ModelDetailTiers.Active = (ModelDetailTier)t;
                    var mesh = StationLawnGrass.GetMesh("meadow", (ModelDetailTier)t);
                    grassCounts[t] = mesh != null ? (int)(mesh.GetIndexCount(0) / 3) : 0;
                }
                StationLawnGrass.ClearCache();
                list.Add(new JObject {
                    ["name"] = "lawn grass (meadow tile)",
                    ["lod0"] = grassCounts[0], ["lod1"] = grassCounts[1], ["lod2"] = grassCounts[2],
                    ["note"] = "High curved blades+flowers, Balanced tapered blades, Low slab-only.",
                });
            } finally {
                ModelDetailTiers.Active = prev;
            }
            return list;
        }
    }
}

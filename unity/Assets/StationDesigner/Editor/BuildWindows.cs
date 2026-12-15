using System;
using System.Collections.Generic;
using System.IO;
using Metro.App;
using Metro.View;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;

namespace Metro.Editor {
    /// <summary>
    /// The Windows standalone player (plan 27 §7). Mirrors <see cref="BuildWeb"/> so the two players
    /// are built the same way: the one project scene, an output directory that must be fresh and
    /// beneath the isolated project parent, a machine-readable summary beside the build, and a hard
    /// failure when the executable is not there. The React overlay is staged by
    /// <see cref="StationEditorReactOverlay"/>'s own post-build hook for
    /// <see cref="BuildTarget.StandaloneWindows64"/>.
    /// </summary>
    public static class BuildWindows {
        [Serializable] class Summary { public string result; public ulong totalSize; public string unityVersion; public string output; public string executable; }
        public static void Run() {
            string[] args = Environment.GetCommandLineArgs();
            var index = Array.IndexOf(args, "-metroOut");
            if (index < 0 || index + 1 >= args.Length) throw new ArgumentException("-metroOut is required");
            string output = Path.GetFullPath(args[index + 1]);
            var root = new DirectoryInfo(Path.GetFullPath(Path.Combine(Application.dataPath, "..")));
            while (root != null && !Directory.Exists(Path.Combine(root.FullName, ".git")) && !File.Exists(Path.Combine(root.FullName, ".git"))) root = root.Parent;
            if (root == null) throw new Exception("Cannot locate repository root");
            string allowed = Path.GetFullPath(Path.Combine(root.FullName, ".preview", "unity")) + Path.DirectorySeparatorChar;
            if (!output.StartsWith(allowed, StringComparison.OrdinalIgnoreCase) || Directory.Exists(output))
                throw new ArgumentException("Output must be a new directory beneath the isolated project parent");
            if (EditorUserBuildSettings.activeBuildTarget != BuildTarget.StandaloneWindows64)
                throw new Exception("Active build target is not StandaloneWindows64");
            var sceneIndex = Array.IndexOf(args, "-metroScene");
            string sceneName = sceneIndex >= 0 && sceneIndex + 1 < args.Length ? args[sceneIndex + 1] : "StationGameLocal";
            string scenePath = sceneName.StartsWith("Assets/", StringComparison.Ordinal) ? sceneName
                : string.Equals(sceneName, "StationGameLocal", StringComparison.Ordinal) ? StationGameScene.ScenePath
                : throw new ArgumentException("Only the project scene may be built as a player");
            if (!File.Exists(scenePath)) throw new Exception("Selected scene missing");
            if (sceneName.StartsWith("Assets/", StringComparison.Ordinal) && sceneName.IndexOf("/Scenes/", StringComparison.Ordinal) < 0)
                throw new ArgumentException("An explicit metroScene path must point at a scene under Assets/.../Scenes/");
            var configIndex = Array.IndexOf(args, "-metroConfiguration");
            string configuration = configIndex >= 0 && configIndex + 1 < args.Length ? args[configIndex + 1] : "Release";
            if (configuration != "Development" && configuration != "Release") throw new ArgumentException("Invalid build configuration");
            Directory.CreateDirectory(output);
            string executable = Path.Combine(output, "MetroStation.exe");
            var options = new BuildPlayerOptions {
                locationPathName = executable,
                target = BuildTarget.StandaloneWindows64,
                options = configuration == "Development" ? BuildOptions.Development : BuildOptions.CompressWithLz4HC,
            };
            var report = BuildWithDeferredTrains(options, scenePath, "MetroWindowsTrains", applyWindowsIcons: true);
            File.WriteAllText(output + ".report.json", JsonUtility.ToJson(new Summary {
                result = report.summary.result.ToString(),
                totalSize = report.summary.totalSize,
                unityVersion = Application.unityVersion,
                output = output,
                executable = executable,
            }, true));
            if (report.summary.result != BuildResult.Succeeded || !File.Exists(executable))
                throw new Exception("Windows build did not succeed");
        }

        const string AppIconAssetPath = "Assets/StationDesigner/Editor/StationDesignerIcon.png";

        internal static BuildReport BuildWithDeferredTrains(BuildPlayerOptions options, string scenePath, string resourceFolder, bool applyWindowsIcons) {
            // RuntimeCatalogue and TrainCatalogue load only the active tier's prefabs on demand
            // from Resources/ModelTiers/{High,Balanced,Low}/ without eager scene references.
            var previousIcons = applyWindowsIcons ? PlayerSettings.GetIcons(NamedBuildTarget.Standalone, IconKind.Any) : null;
            try {
                if (applyWindowsIcons) {
                    var appIcon = AssetDatabase.LoadAssetAtPath<Texture2D>(AppIconAssetPath);
                    if (appIcon != null) {
                        int[] iconSizes = PlayerSettings.GetIconSizes(NamedBuildTarget.Standalone, IconKind.Any);
                        var icons = new Texture2D[Math.Max(1, iconSizes.Length)];
                        for (int i = 0; i < icons.Length; i++) icons[i] = appIcon;
                        PlayerSettings.SetIcons(NamedBuildTarget.Standalone, icons, IconKind.Any);
                    }
                }
                options.scenes = new[] { scenePath };
                return BuildPipeline.BuildPlayer(options);
            } finally {
                if (applyWindowsIcons && previousIcons != null)
                    PlayerSettings.SetIcons(NamedBuildTarget.Standalone, previousIcons, IconKind.Any);
            }
        }
    }
}

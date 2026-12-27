using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using Metro.Build;
using Metro.View;
using Newtonsoft.Json.Linq;
using Unity.Pipeline.Commands;
using UnityEditor;
using UnityEngine;
using Debug = UnityEngine.Debug;

namespace Metro.Editor {
    /// <summary>
    /// Bakes the modular runtime <see cref="AnimePeopleCatalogue"/> (4 shared articulated body rigs,
    /// 49 procedural clips per body, 80 modular hair meshes + 20 per-hair 2048×2048 ink atlases + shared
    /// hair ramp, 40 sculpted modular bag meshes + 1 shared neutral bag atlas, 112 passenger body+outfit
    /// assets, and 12 per-city staff uniform packs covering all 7 roles × 2 adult bodies).
    ///
    /// Automatically imports promoted Blender 5.3 ANPM v1/v2 meshes and 2048×2048 atlases from
    /// the git-tracked <c>model/public/anime-people/manifest.json</c> library by default (or from
    /// an explicit <c>-metroAnimeManifest</c> / <c>--manifest</c> override when promoting fresh
    /// Blender exports), falling back to <see cref="TurnaroundPassenger"/> only for missing slots.
    /// Zero third-party assets are touched or referenced.
    /// </summary>
    public static class AnimePeopleLibraryBuilder {
        public const string GeneratedRoot = "Assets/StationDesigner/Generated/AnimePeople";
        public const string ResourcesRoot = AnimePeopleCatalogue.ResourceRoot;
        public const string StaffResourcesRoot = ResourcesRoot + "/Staff";
        const uint AnpmMagic = 0x4D504E41u; // "ANPM"

        sealed class BlenderPromotionIndex {
            public string StagingRoot;
            public readonly Dictionary<string, string> HairAtlases = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            public readonly Dictionary<(string body, int cut, bool hat), (string mesh, string atlas)> Hairs =
                new Dictionary<(string, int, bool), (string, string)>();
            public readonly Dictionary<(string body, string bagId), string> Bags =
                new Dictionary<(string, string), string>();
            public readonly Dictionary<(string body, string outfitId), (string mesh, string atlas)> Outfits =
                new Dictionary<(string, string), (string, string)>();
            public readonly Dictionary<(string city, string role, string body), (string mesh, string atlas)> Staff =
                new Dictionary<(string, string, string), (string, string)>();
        }

        static BlenderPromotionIndex TryLoadBlenderPromotion(string manifestOverride = null) {
            string manifestPath = manifestOverride;
            if (string.IsNullOrWhiteSpace(manifestPath)) {
                string[] args = Environment.GetCommandLineArgs();
                int flag = Array.IndexOf(args, "-metroAnimeManifest");
                if (flag >= 0 && flag + 1 < args.Length && !string.IsNullOrWhiteSpace(args[flag + 1])) {
                    manifestPath = args[flag + 1];
                }
            }
            if (string.IsNullOrWhiteSpace(manifestPath)) {
                manifestPath = Path.Combine(Application.dataPath, "..", "..", "model", "public", "anime-people", "manifest.json");
            }
            manifestPath = Path.GetFullPath(manifestPath);
            if (!File.Exists(manifestPath)) return null;

            string stagingRoot = Path.GetDirectoryName(manifestPath);
            var root = JObject.Parse(File.ReadAllText(manifestPath));
            var idx = new BlenderPromotionIndex { StagingRoot = stagingRoot };

            if (root["hairAtlases"] is JObject haObj) {
                foreach (var prop in haObj.Properties()) {
                    string rel = prop.Value?.ToString();
                    if (!string.IsNullOrEmpty(rel)) idx.HairAtlases[prop.Name] = Path.Combine(stagingRoot, rel);
                }
            }
            if (root["hairs"] is JArray hairsArr) {
                foreach (var item in hairsArr) {
                    string body = item["body"]?.ToString();
                    int cut = item["cutIndex"]?.Value<int>() ?? -1;
                    bool hat = item["hatCompressed"]?.Value<bool>() ?? false;
                    string code = item["code"]?.ToString();
                    string mesh = item["mesh"]?.ToString();
                    string atlas = item["atlas"]?.ToString();
                    if (!string.IsNullOrEmpty(body) && cut >= 0 && !string.IsNullOrEmpty(mesh)) {
                        string atlasFull = string.IsNullOrEmpty(atlas) ? null : Path.Combine(stagingRoot, atlas);
                        idx.Hairs[(body, cut, hat)] = (Path.Combine(stagingRoot, mesh), atlasFull);
                        if (!string.IsNullOrEmpty(code) && atlasFull != null &&
                            !atlas.EndsWith("AnimeHairRamp.png", StringComparison.OrdinalIgnoreCase) &&
                            !idx.HairAtlases.ContainsKey(code)) {
                            idx.HairAtlases[code] = atlasFull;
                        }
                    }
                }
            }
            var bagsArr = (root["bags"] ?? root["bagMeshes"]) as JArray;
            if (bagsArr != null) {
                foreach (var item in bagsArr) {
                    string body = item["body"]?.ToString();
                    string bagId = item["bagId"]?.ToString();
                    string mesh = item["mesh"]?.ToString();
                    if (!string.IsNullOrEmpty(body) && !string.IsNullOrEmpty(bagId) && !string.IsNullOrEmpty(mesh)) {
                        idx.Bags[(body, bagId)] = Path.Combine(stagingRoot, mesh);
                    }
                }
            }
            var outfitsArr = (root["outfits"] ?? root["outfitMeshes"]) as JArray;
            if (outfitsArr != null) {
                foreach (var item in outfitsArr) {
                    string body = item["body"]?.ToString();
                    string outfitId = item["outfitId"]?.ToString();
                    string mesh = item["mesh"]?.ToString();
                    string atlas = item["atlas"]?.ToString();
                    if (!string.IsNullOrEmpty(body) && !string.IsNullOrEmpty(outfitId) &&
                        !string.IsNullOrEmpty(mesh) && !string.IsNullOrEmpty(atlas)) {
                        idx.Outfits[(body, outfitId)] = (Path.Combine(stagingRoot, mesh), Path.Combine(stagingRoot, atlas));
                    }
                }
            }
            if (root["staff"] is JArray staffArr) {
                foreach (var item in staffArr) {
                    string city = item["city"]?.ToString();
                    string role = item["role"]?.ToString();
                    string body = item["body"]?.ToString();
                    string mesh = item["mesh"]?.ToString();
                    string atlas = item["atlas"]?.ToString();
                    if (!string.IsNullOrEmpty(city) && !string.IsNullOrEmpty(role) && !string.IsNullOrEmpty(body) &&
                        !string.IsNullOrEmpty(mesh) && !string.IsNullOrEmpty(atlas)) {
                        idx.Staff[(city, role, body)] = (Path.Combine(stagingRoot, mesh), Path.Combine(stagingRoot, atlas));
                    }
                }
            } else if (root["staffMeshes"] is JArray staffMeshesArr && root["staffCities"] is JObject staffCitiesObj) {
                foreach (var cityProp in staffCitiesObj.Properties()) {
                    string city = cityProp.Name;
                    if (cityProp.Value is not JObject rolesObj) continue;
                    foreach (var roleProp in rolesObj.Properties()) {
                        string role = roleProp.Name;
                        if (roleProp.Value is not JObject roleSpec) continue;
                        foreach (string body in new[] { "woman", "man" }) {
                            if (roleSpec[body] is not JObject bodyObj) continue;
                            int meshIndex = bodyObj["meshIndex"]?.Value<int>() ?? -1;
                            string atlas = bodyObj["atlas"]?.ToString();
                            if (meshIndex >= 0 && meshIndex < staffMeshesArr.Count && !string.IsNullOrEmpty(atlas)) {
                                string mesh = staffMeshesArr[meshIndex]?.ToString();
                                if (!string.IsNullOrEmpty(mesh)) {
                                    idx.Staff[(city, role, body)] = (Path.Combine(stagingRoot, mesh), Path.Combine(stagingRoot, atlas));
                                }
                            }
                        }
                    }
                }
            }
            return idx;
        }

        /// <summary>
        /// Load a right-handed Three.js/Blender ANPM v1 or v2 binary mesh into a Unity left-handed
        /// <see cref="Mesh"/> bound to <paramref name="bindposes"/> (X negated, winding flipped,
        /// UV v flipped, and all <c>SeatedDrape</c> blendshape frames preserved).
        /// </summary>
        static Mesh LoadAnpmMesh(string filePath, Matrix4x4[] bindposes, string meshName) {
            using var fs = File.OpenRead(filePath);
            using var br = new BinaryReader(fs);
            uint magic = br.ReadUInt32();
            if (magic != AnpmMagic) throw new InvalidOperationException($"Invalid ANPM magic in {filePath}: 0x{magic:X8}");
            uint version = br.ReadUInt32();
            if (version != 1u && version != 2u) throw new InvalidOperationException($"Unsupported ANPM version {version} in {filePath}");
            int vCount = (int)br.ReadUInt32();
            int iCount = (int)br.ReadUInt32();

            var verts = new Vector3[vCount];
            for (int i = 0; i < vCount; i++) {
                float x = br.ReadSingle();
                float y = br.ReadSingle();
                float z = br.ReadSingle();
                verts[i] = new Vector3(-x, y, z);
            }
            var norms = new Vector3[vCount];
            for (int i = 0; i < vCount; i++) {
                float nx = br.ReadSingle();
                float ny = br.ReadSingle();
                float nz = br.ReadSingle();
                var n = new Vector3(-nx, ny, nz);
                norms[i] = n.sqrMagnitude > 1e-8f ? n.normalized : Vector3.up;
            }
            var uv0 = new Vector2[vCount];
            for (int i = 0; i < vCount; i++) {
                float u = br.ReadSingle();
                float v = br.ReadSingle();
                uv0[i] = new Vector2(u, 1f - v);
            }
            var uv1 = new Vector2[vCount];
            for (int i = 0; i < vCount; i++) {
                float u = br.ReadSingle();
                float v = br.ReadSingle();
                uv1[i] = new Vector2(u, v);
            }
            var rawIdx = br.ReadBytes(vCount * 4);
            var weights = new BoneWeight[vCount];
            for (int i = 0; i < vCount; i++) {
                float w0 = br.ReadSingle();
                float w1 = br.ReadSingle();
                float w2 = br.ReadSingle();
                float w3 = br.ReadSingle();
                float sum = w0 + w1 + w2 + w3;
                float inv = sum > 1e-6f ? 1f / sum : 1f;
                weights[i] = new BoneWeight {
                    boneIndex0 = rawIdx[i * 4 + 0],
                    boneIndex1 = rawIdx[i * 4 + 1],
                    boneIndex2 = rawIdx[i * 4 + 2],
                    boneIndex3 = rawIdx[i * 4 + 3],
                    weight0 = sum > 1e-6f ? w0 * inv : 1f,
                    weight1 = sum > 1e-6f ? w1 * inv : 0f,
                    weight2 = sum > 1e-6f ? w2 * inv : 0f,
                    weight3 = sum > 1e-6f ? w3 * inv : 0f,
                };
            }
            var tris = new int[iCount];
            for (int i = 0; i + 2 < iCount; i += 3) {
                int a = (int)br.ReadUInt32();
                int b = (int)br.ReadUInt32();
                int c = (int)br.ReadUInt32();
                tris[i + 0] = a;
                tris[i + 1] = c;
                tris[i + 2] = b;
            }

            var mesh = new Mesh {
                name = meshName,
                indexFormat = vCount > 65535 ? UnityEngine.Rendering.IndexFormat.UInt32 : UnityEngine.Rendering.IndexFormat.UInt16,
            };
            mesh.vertices = verts;
            mesh.normals = norms;
            mesh.uv = uv0;
            mesh.uv2 = uv1;
            mesh.boneWeights = weights;
            mesh.bindposes = bindposes;
            mesh.SetTriangles(tris, 0, calculateBounds: true);

            if (version >= 2u && fs.Position + 4 <= fs.Length) {
                int frames = br.ReadInt32();
                for (int f = 0; f < frames; f++) {
                    float stop = br.ReadSingle();
                    var dp = new Vector3[vCount];
                    var dn = new Vector3[vCount];
                    while (true) {
                        int vi = br.ReadInt32();
                        if (vi < 0) break;
                        float dx = br.ReadSingle(), dy = br.ReadSingle(), dz = br.ReadSingle();
                        float dnx = br.ReadSingle(), dny = br.ReadSingle(), dnz = br.ReadSingle();
                        if ((uint)vi < (uint)vCount) {
                            dp[vi] = new Vector3(-dx, dy, dz);
                            dn[vi] = new Vector3(-dnx, dny, dnz);
                        }
                    }
                    mesh.AddBlendShapeFrame("SeatedDrape", stop * 100f, dp, dn, null);
                }
            }
            return mesh;
        }

        static void CopyPngFile(string srcFullPath, string destAssetPath) {
            string destFull = Path.GetFullPath(destAssetPath);
            string dir = Path.GetDirectoryName(destFull);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            File.Copy(srcFullPath, destFull, overwrite: true);
        }

        [MenuItem("Metro/Passengers/Build Anime People Runtime Library")]
        public static void BuildAll() => BuildAll(null);

        public static void BuildAll(string manifestOverride) {
            var sw = Stopwatch.StartNew();
            var promoted = TryLoadBlenderPromotion(manifestOverride);
            if (promoted != null) {
                Debug.Log($"[AnimePeopleLibraryBuilder] Using promoted Blender 5.3 assets from {promoted.StagingRoot} " +
                    $"(hairs={promoted.Hairs.Count}, hairAtlases={promoted.HairAtlases.Count}, bags={promoted.Bags.Count}, outfits={promoted.Outfits.Count}, staff={promoted.Staff.Count})");
            }
            EnsureFolder("Assets/StationDesigner/Generated");
            EnsureFolder(GeneratedRoot);
            EnsureFolder(GeneratedRoot + "/Bodies");
            EnsureFolder(GeneratedRoot + "/Textures");
            EnsureFolder(GeneratedRoot + "/Textures/Hair");
            EnsureFolder(GeneratedRoot + "/Outfits");
            EnsureFolder(GeneratedRoot + "/Staff");
            for (int bi = 0; bi < 4; bi++) EnsureFolder($"{GeneratedRoot}/Outfits/{AnimeHairCatalog.BodyKey((AnimePersonBody)bi)}");
            foreach (var city in StationCityStyles.CityIds) EnsureFolder($"{GeneratedRoot}/Staff/{city}");
            EnsureFolder("Assets/StationDesigner/Resources");
            EnsureFolder(ResourcesRoot);
            EnsureFolder(StaffResourcesRoot);

            bool inAssetEdit = false;
            var pendingTexturePaths = new List<(string path, bool uncompressed, bool mipmaps)>();
            var savedTextures = new Dictionary<string, Texture2D>(StringComparer.Ordinal);
            try {
                // 1. Shared HairRamp (256×64 linear RGBA uncompressed)
                string hairRampPath = GeneratedRoot + "/Textures/AnimeHairRamp.png";
                var hairRampTemp = TurnaroundPassenger.BuildSharedHairRampTexture();
                try {
                    WritePng(hairRampPath, hairRampTemp);
                    pendingTexturePaths.Add((hairRampPath, true, false));
                } finally {
                    UnityEngine.Object.DestroyImmediate(hairRampTemp);
                }

                // 2. Build 4 body rigs, bindposes, and 49 procedural clips per body
                var bodyBindposes = new Matrix4x4[4][];
                var bodyAssets = new AnimeBodyRigAsset[4];
                for (int bi = 0; bi < 4; bi++) {
                    var body = (AnimePersonBody)bi;
                    string key = AnimeHairCatalog.BodyKey(body);
                    var rigGo = new GameObject("anime-rig-" + key);
                    try {
                        var (bones, bindposes) = TurnaroundPassenger.BuildRuntimeRigHierarchy(body, rigGo.transform);
                        bodyBindposes[bi] = bindposes;

                        var anim = rigGo.AddComponent<Animation>();
                        anim.playAutomatically = false;
                        anim.enabled = false;

                        var clips = AnimePeopleClipBaker.BakeBodyClips(body);
                        string clipsAssetPath = $"{GeneratedRoot}/Bodies/anime-clips-{key}.asset";
                        SaveSubAssets(clipsAssetPath, clips, "clips-" + key);

                        var clipNames = new string[clips.Length];
                        var clipDurations = new float[clips.Length];
                        for (int c = 0; c < clips.Length; c++) {
                            clipNames[c] = clips[c].name;
                            clipDurations[c] = clips[c].length;
                            anim.AddClip(clips[c], clips[c].name);
                        }

                        string prefabPath = $"{GeneratedRoot}/Bodies/anime-rig-{key}.prefab";
                        var prefab = PrefabUtility.SaveAsPrefabAsset(rigGo, prefabPath);
                        if (prefab == null) throw new InvalidOperationException("Failed to save rig prefab: " + prefabPath);

                        bodyAssets[bi] = new AnimeBodyRigAsset {
                            body = body,
                            rigPrefab = prefab,
                            boneNames = (string[])AnimePeopleCatalogue.RuntimeBoneNames.Clone(),
                            clips = clips,
                            clipNames = clipNames,
                            clipDurations = clipDurations,
                            walkProfiles = (PassengerWalkProfileSpec[])PassengerAppearance.DefaultWalkProfiles.Clone(),
                            baseHeightMetres = AnimeHairCatalog.BaseHeightMetres(body),
                            eyeHeightMetres = AnimeHairCatalog.EyeHeightMetres(body),
                        };
                    } finally {
                        UnityEngine.Object.DestroyImmediate(rigGo);
                    }
                }

                // 3. Build 80 modular hair meshes (4 bodies × 10 cuts × 2 hat-compressed flags) + 20 per-hair 2048×2048 ink atlases
                var hairAtlasAssetPaths = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                if (promoted != null) {
                    foreach (var kv in promoted.HairAtlases) {
                        string codeLower = kv.Key.ToLowerInvariant();
                        string destPath = $"{GeneratedRoot}/Textures/Hair/{codeLower}.png";
                        CopyPngFile(kv.Value, destPath);
                        pendingTexturePaths.Add((destPath, false, true));
                        hairAtlasAssetPaths[kv.Key] = destPath;
                    }
                }
                var hairEntries = new List<(AnimePersonBody body, int cut, bool hat, Mesh mesh, string atlasPath)>(80);
                var hairMeshes = new List<Mesh>(80);
                int promotedHairs = 0;
                for (int bi = 0; bi < 4; bi++) {
                    var body = (AnimePersonBody)bi;
                    string bodyKey = AnimeHairCatalog.BodyKey(body);
                    for (int cut = 0; cut < AnimeHairCatalog.CutsPerSex; cut++) {
                        string code = AnimeHairCatalog.Code(body, cut);
                        hairAtlasAssetPaths.TryGetValue(code, out string hairAtlasPath);
                        for (int hatFlag = 0; hatFlag < 2; hatFlag++) {
                            bool hat = hatFlag == 1;
                            Mesh mesh;
                            if (promoted != null && promoted.Hairs.TryGetValue((bodyKey, cut, hat), out var ph) && File.Exists(ph.mesh)) {
                                mesh = LoadAnpmMesh(ph.mesh, bodyBindposes[bi], $"hair-{bodyKey}-{code}{(hat ? "-hat" : "")}");
                                promotedHairs++;
                            } else {
                                mesh = TurnaroundPassenger.BuildRuntimeHairMesh(body, cut, hat, bodyBindposes[bi]);
                            }
                            hairMeshes.Add(mesh);
                            hairEntries.Add((body, cut, hat, mesh, hairAtlasPath));
                        }
                    }
                }
                SaveSubAssets(GeneratedRoot + "/Bodies/anime-hair-meshes.asset", hairMeshes.ToArray(), "hair-meshes");

                // 4. Build 40 modular sculpted bag meshes + 1 shared neutral bag atlas
                var bagAtlasTemp = TurnaroundPassenger.BuildRuntimeBagLibrary(bodyBindposes, out var bagAssets);
                string bagAtlasPath = GeneratedRoot + "/Textures/AnimeBagAtlas.png";
                try {
                    WritePng(bagAtlasPath, bagAtlasTemp);
                    pendingTexturePaths.Add((bagAtlasPath, true, true));
                } finally {
                    UnityEngine.Object.DestroyImmediate(bagAtlasTemp);
                }
                int promotedBags = 0;
                var bagMeshes = new Mesh[bagAssets.Count];
                for (int i = 0; i < bagAssets.Count; i++) {
                    string bodyKey = AnimeHairCatalog.BodyKey(bagAssets[i].body);
                    if (promoted != null && promoted.Bags.TryGetValue((bodyKey, bagAssets[i].bagId), out string bagMeshPath) && File.Exists(bagMeshPath)) {
                        UnityEngine.Object.DestroyImmediate(bagAssets[i].mesh);
                        bagAssets[i].mesh = LoadAnpmMesh(bagMeshPath, bodyBindposes[(int)bagAssets[i].body], $"bag-{bodyKey}-{bagAssets[i].bagId}");
                        promotedBags++;
                    }
                    bagMeshes[i] = bagAssets[i].mesh;
                }
                SaveSubAssets(GeneratedRoot + "/Bodies/anime-bag-meshes.asset", bagMeshes, "bag-meshes");

                // 5. Build passenger body+outfit meshes + 2048×2048 PNG atlases
                var outfitEntries = new List<(AnimePersonBody body, string outfitId, Mesh mesh, string texPath)>(112);
                int promotedOutfits = 0;
                for (int bi = 0; bi < 4; bi++) {
                    var body = (AnimePersonBody)bi;
                    string key = AnimeHairCatalog.BodyKey(body);
                    string bodyTexDir = $"{GeneratedRoot}/Outfits/{key}";
                    EnsureFolder(bodyTexDir);
                    var eligible = AnimeOutfitCatalog.EligibleFor(body);
                    var eligibleIds = new HashSet<string>(StringComparer.Ordinal);
                    for (int oi = 0; oi < eligible.Length; oi++) eligibleIds.Add(eligible[oi].Id);

                    // Prune stale outfit atlases no longer eligible for this body (e.g. adult-only suits on boy/girl).
                    string bodyTexFullDir = Path.GetFullPath(bodyTexDir);
                    if (Directory.Exists(bodyTexFullDir)) {
                        foreach (string existingPng in Directory.GetFiles(bodyTexFullDir, "*.png")) {
                            string stem = Path.GetFileNameWithoutExtension(existingPng);
                            if (!eligibleIds.Contains(stem)) {
                                AssetDatabase.DeleteAsset($"{bodyTexDir}/{stem}.png");
                            }
                        }
                    }

                    var bodyMeshes = new Mesh[eligible.Length];
                    for (int oi = 0; oi < eligible.Length; oi++) {
                        var outfit = eligible[oi];
                        string texPath = $"{bodyTexDir}/{outfit.Id}.png";
                        Mesh mesh;
                        if (promoted != null && promoted.Outfits.TryGetValue((key, outfit.Id), out var po) &&
                            File.Exists(po.mesh) && File.Exists(po.atlas)) {
                            mesh = LoadAnpmMesh(po.mesh, bodyBindposes[bi], $"outfit-{key}-{outfit.Id}");
                            CopyPngFile(po.atlas, texPath);
                            pendingTexturePaths.Add((texPath, false, true));
                            promotedOutfits++;
                        } else {
                            mesh = TurnaroundPassenger.BuildRuntimePassengerOutfit(body, outfit, bodyBindposes[bi], out var atlas);
                            try {
                                WritePng(texPath, atlas);
                                pendingTexturePaths.Add((texPath, false, true));
                            } finally {
                                UnityEngine.Object.DestroyImmediate(atlas);
                            }
                        }
                        bodyMeshes[oi] = mesh;
                        outfitEntries.Add((body, outfit.Id, mesh, texPath));
                    }
                    SaveSubAssets($"{GeneratedRoot}/Outfits/anime-outfits-{key}.asset", bodyMeshes, "outfits-" + key);
                }

                // 6. Build 12 per-city staff uniform packs (14 atlases per city, sharing bit-identical uniform meshes across cities)
                var staffCityEntries = new List<(string city, List<(AnimePersonBody body, StaffRole role, Mesh mesh, string texPath)> rows)>();
                var uniqueStaffMeshes = new Dictionary<ulong, List<Mesh>>();
                var sharedStaffMeshList = new List<Mesh>(128);
                int promotedStaff = 0;
                foreach (var city in StationCityStyles.CityIds) {
                    // Clean up any legacy per-city mesh container from earlier bakes.
                    string legacyMeshContainer = $"{GeneratedRoot}/Staff/anime-staff-meshes-{city}.asset";
                    if (File.Exists(Path.GetFullPath(legacyMeshContainer))) AssetDatabase.DeleteAsset(legacyMeshContainer);

                    string cityTexDir = $"{GeneratedRoot}/Staff/{city}";
                    EnsureFolder(cityTexDir);
                    var rows = new List<(AnimePersonBody body, StaffRole role, Mesh mesh, string texPath)>(14);
                    foreach (var body in new[] { AnimePersonBody.Woman, AnimePersonBody.Man }) {
                        int bi = (int)body;
                        string bodyKey = AnimeHairCatalog.BodyKey(body);
                        foreach (StaffRole role in Enum.GetValues(typeof(StaffRole))) {
                            string roleKey = StaffRoleNames.Key(role);
                            var spec = StationStaffUniforms.For(city, role);
                            string texPath = $"{cityTexDir}/{roleKey}-{bodyKey}.png";
                            Mesh mesh;
                            if (promoted != null && promoted.Staff.TryGetValue((city, roleKey, bodyKey), out var ps) &&
                                File.Exists(ps.mesh) && File.Exists(ps.atlas)) {
                                mesh = LoadAnpmMesh(ps.mesh, bodyBindposes[bi], $"staff-{city}-{roleKey}-{bodyKey}");
                                CopyPngFile(ps.atlas, texPath);
                                pendingTexturePaths.Add((texPath, false, true));
                                promotedStaff++;
                            } else {
                                mesh = TurnaroundPassenger.BuildRuntimeStaffUniform(body, role, spec, city, bodyBindposes[bi], out var atlas);
                                try {
                                    WritePng(texPath, atlas);
                                    pendingTexturePaths.Add((texPath, false, true));
                                } finally {
                                    UnityEngine.Object.DestroyImmediate(atlas);
                                }
                            }
                            var shared = DeduplicateMesh(mesh, uniqueStaffMeshes, sharedStaffMeshList);
                            rows.Add((body, role, shared, texPath));
                        }
                    }
                    staffCityEntries.Add((city, rows));
                }
                SaveSubAssets($"{GeneratedRoot}/Staff/anime-staff-meshes.asset", sharedStaffMeshList.ToArray(), "staff-meshes");

                // Flush created mesh/clip/prefab assets and import all freshly written PNGs.
                AssetDatabase.SaveAssets();
                AssetDatabase.Refresh(ImportAssetOptions.ForceSynchronousImport);

                AssetDatabase.StartAssetEditing();
                inAssetEdit = true;
                for (int i = 0; i < pendingTexturePaths.Count; i++) {
                    var (path, uncompressed, mipmaps) = pendingTexturePaths[i];
                    ConfigureAtlasImporter(path, uncompressed, mipmaps);
                }
                AssetDatabase.StopAssetEditing();
                inAssetEdit = false;
                AssetDatabase.Refresh(ImportAssetOptions.ForceSynchronousImport);

                // Load imported Texture2D assets
                for (int i = 0; i < pendingTexturePaths.Count; i++) {
                    var path = pendingTexturePaths[i].path;
                    var tex = AssetDatabase.LoadAssetAtPath<Texture2D>(path);
                    if (tex == null) throw new InvalidOperationException("Failed to import anime atlas texture: " + path);
                    savedTextures[path] = tex;
                }

                // Wire up and save the 12 per-city staff packs under Resources/AnimePeople/Staff/<city>.asset
                foreach (var (city, rows) in staffCityEntries) {
                    string packPath = $"{StaffResourcesRoot}/{city}.asset";
                    var pack = AssetDatabase.LoadAssetAtPath<AnimeStaffCityPack>(packPath);
                    if (pack == null) {
                        pack = ScriptableObject.CreateInstance<AnimeStaffCityPack>();
                        AssetDatabase.CreateAsset(pack, packPath);
                    }
                    pack.city = city;
                    var uniforms = new AnimeStaffUniformAsset[rows.Count];
                    for (int i = 0; i < rows.Count; i++) {
                        uniforms[i] = new AnimeStaffUniformAsset {
                            body = rows[i].body,
                            role = rows[i].role,
                            mesh = rows[i].mesh,
                            atlas = savedTextures[rows[i].texPath],
                        };
                    }
                    pack.uniforms = uniforms;
                    pack.Invalidate();
                    EditorUtility.SetDirty(pack);
                }

                // Wire up and save the master Resources/AnimePeople/AnimePeopleCatalogue.asset
                var catalogue = AssetDatabase.LoadAssetAtPath<AnimePeopleCatalogue>(AnimePeopleCatalogue.AssetPath);
                if (catalogue == null) {
                    catalogue = ScriptableObject.CreateInstance<AnimePeopleCatalogue>();
                    AssetDatabase.CreateAsset(catalogue, AnimePeopleCatalogue.AssetPath);
                }
                catalogue.schemaVersion = 1;
                catalogue.rights = "ORIGINAL_PROCEDURAL";
                catalogue.bodies = bodyAssets;
                catalogue.hairRamp = savedTextures[hairRampPath];
                catalogue.bagAtlas = savedTextures[bagAtlasPath];
                var finalHairs = new AnimeHairMeshAsset[hairEntries.Count];
                for (int i = 0; i < hairEntries.Count; i++) {
                    var he = hairEntries[i];
                    Texture2D hairAtlas = !string.IsNullOrEmpty(he.atlasPath) && savedTextures.TryGetValue(he.atlasPath, out var ha)
                        ? ha
                        : catalogue.hairRamp;
                    finalHairs[i] = new AnimeHairMeshAsset {
                        body = he.body,
                        cutIndex = he.cut,
                        hatCompressed = he.hat,
                        mesh = he.mesh,
                        atlas = hairAtlas,
                    };
                }
                catalogue.hairs = finalHairs;
                catalogue.bags = bagAssets.ToArray();

                var finalOutfits = new AnimeOutfitAsset[outfitEntries.Count];
                for (int i = 0; i < outfitEntries.Count; i++) {
                    finalOutfits[i] = new AnimeOutfitAsset {
                        body = outfitEntries[i].body,
                        outfitId = outfitEntries[i].outfitId,
                        mesh = outfitEntries[i].mesh,
                        atlas = savedTextures[outfitEntries[i].texPath],
                    };
                }
                catalogue.outfits = finalOutfits;
                catalogue.Invalidate();
                EditorUtility.SetDirty(catalogue);
                AssetDatabase.SaveAssets();
                AnimePeopleCatalogueAnchor.ReleaseLoaded();

                var report = catalogue.Verify();
                if (!report.Ok) {
                    throw new InvalidOperationException("AnimePeopleCatalogue verification failed: " + string.Join("; ", report.Problems));
                }
                sw.Stop();
                Debug.Log($"ANIME_PEOPLE_LIBRARY_OK {report} promoted(hairs={promotedHairs},bags={promotedBags},outfits={promotedOutfits},staff={promotedStaff}) staffCities={staffCityEntries.Count} uniqueStaffMeshes={sharedStaffMeshList.Count} elapsedMs={sw.ElapsedMilliseconds}");
            } finally {
                if (inAssetEdit) AssetDatabase.StopAssetEditing();
            }
        }

        /// <summary>CLI: <c>metro build_anime_people</c>.</summary>
        [CliGroupCommand("metro",
            "Build and verify the modular runtime AnimePeopleCatalogue (4 rigs, 49 clips/body, 80 hairs, 40 bags, 110 outfits, 12 city staff packs).",
            Effect = CommandEffect.Destructive, Tags = new[] { "assets" })]
        internal static ExitCode BuildAnimePeople(
            CommandContext cmd,
            [CliArg("manifest", "Optional ANPM manifest path (defaults to tracked model/public/anime-people/manifest.json).")] string manifest = null) {
            try {
                BuildAll(manifest);
                var cat = AssetDatabase.LoadAssetAtPath<AnimePeopleCatalogue>(AnimePeopleCatalogue.AssetPath);
                var report = cat != null ? cat.Verify() : default;
                cmd.Result.Write(new Newtonsoft.Json.Linq.JObject {
                    ["status"] = report.Ok ? "passed" : "failed",
                    ["catalogue"] = AnimePeopleCatalogue.AssetPath,
                    ["detail"] = report.ToString(),
                });
                return report.Ok ? ExitCode.Success : ExitCode.Failed;
            } catch (Exception error) {
                cmd.Log.Error("Failed to build anime people library: " + error);
                return ExitCode.Failed;
            }
        }

        static void EnsureFolder(string assetPath) {
            if (AssetDatabase.IsValidFolder(assetPath)) return;
            int slash = assetPath.LastIndexOf('/');
            string parent = assetPath.Substring(0, slash);
            string name = assetPath.Substring(slash + 1);
            EnsureFolder(parent);
            AssetDatabase.CreateFolder(parent, name);
        }

        static void WritePng(string assetPath, Texture2D texture) {
            string full = Path.GetFullPath(assetPath);
            string dir = Path.GetDirectoryName(full);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            File.WriteAllBytes(full, texture.EncodeToPNG());
        }

        static void ConfigureAtlasImporter(string assetPath, bool uncompressed, bool mipmaps) {
            var importer = AssetImporter.GetAtPath(assetPath) as TextureImporter;
            if (importer == null) return;
            bool dirty = false;
            void Set<T>(T current, T desired, Action<T> assign) {
                if (!EqualityComparer<T>.Default.Equals(current, desired)) {
                    assign(desired);
                    dirty = true;
                }
            }
            Set(importer.textureType, TextureImporterType.Default, v => importer.textureType = v);
            // Critical: TurnaroundPassenger paints sRGB values into a linear texture with alpha=0.5 hair mask.
            Set(importer.sRGBTexture, false, v => importer.sRGBTexture = v);
            Set(importer.alphaSource, TextureImporterAlphaSource.FromInput, v => importer.alphaSource = v);
            Set(importer.alphaIsTransparency, false, v => importer.alphaIsTransparency = v);
            Set(importer.mipmapEnabled, mipmaps, v => importer.mipmapEnabled = v);
            Set(importer.wrapMode, TextureWrapMode.Clamp, v => importer.wrapMode = v);
            Set(importer.filterMode, mipmaps ? FilterMode.Trilinear : FilterMode.Bilinear, v => importer.filterMode = v);
            Set(importer.anisoLevel, mipmaps ? 4 : 1, v => importer.anisoLevel = v);
            Set(importer.maxTextureSize, 2048, v => importer.maxTextureSize = v);
            Set(importer.mipmapLimitGroupName, "AnimePeople", v => importer.mipmapLimitGroupName = v);
            var compression = uncompressed ? TextureImporterCompression.Uncompressed : TextureImporterCompression.CompressedHQ;
            Set(importer.textureCompression, compression, v => importer.textureCompression = v);
            if (dirty) importer.SaveAndReimport();
        }

        static Mesh DeduplicateMesh(Mesh candidate, Dictionary<ulong, List<Mesh>> buckets, List<Mesh> uniqueList) {
            ulong hash = HashMesh(candidate);
            if (buckets.TryGetValue(hash, out var list)) {
                for (int i = 0; i < list.Count; i++) {
                    if (MeshesIdentical(list[i], candidate)) {
                        UnityEngine.Object.DestroyImmediate(candidate);
                        return list[i];
                    }
                }
                list.Add(candidate);
            } else {
                buckets[hash] = new List<Mesh> { candidate };
            }
            uniqueList.Add(candidate);
            return candidate;
        }

        static ulong HashMesh(Mesh m) {
            ulong h = 14695981039346656037UL;
            void Mix(int v) { h ^= (uint)v; h *= 1099511628211UL; }
            void MixF(float f) => Mix(BitConverter.SingleToInt32Bits(f));
            var verts = m.vertices;
            var uv0 = m.uv;
            var tris = m.triangles;
            Mix(verts.Length);
            Mix(uv0.Length);
            Mix(tris.Length);
            int step = Math.Max(1, verts.Length / 64);
            for (int i = 0; i < verts.Length; i += step) {
                MixF(verts[i].x); MixF(verts[i].y); MixF(verts[i].z);
                if (i < uv0.Length) { MixF(uv0[i].x); MixF(uv0[i].y); }
            }
            return h;
        }

        static bool MeshesIdentical(Mesh a, Mesh b) {
            if (a.vertexCount != b.vertexCount) return false;
            var ta = a.triangles;
            var tb = b.triangles;
            if (ta.Length != tb.Length) return false;
            var va = a.vertices;
            var vb = b.vertices;
            for (int i = 0; i < va.Length; i++) if (va[i] != vb[i]) return false;
            var ua = a.uv;
            var ub = b.uv;
            if (ua.Length != ub.Length) return false;
            for (int i = 0; i < ua.Length; i++) if (ua[i] != ub[i]) return false;
            var wa = a.boneWeights;
            var wb = b.boneWeights;
            if (wa.Length != wb.Length) return false;
            for (int i = 0; i < wa.Length; i++) if (!wa[i].Equals(wb[i])) return false;
            for (int i = 0; i < ta.Length; i++) if (ta[i] != tb[i]) return false;
            return true;
        }

        static void SaveSubAssets<T>(string assetPath, T[] objects, string containerName) where T : UnityEngine.Object {
            if (File.Exists(Path.GetFullPath(assetPath))) {
                AssetDatabase.DeleteAsset(assetPath);
            }
            var holder = ScriptableObject.CreateInstance<AnimeAssetContainer>();
            holder.name = containerName;
            AssetDatabase.CreateAsset(holder, assetPath);
            for (int i = 0; i < objects.Length; i++) {
                AssetDatabase.AddObjectToAsset(objects[i], holder);
            }
            EditorUtility.SetDirty(holder);
        }
    }
}

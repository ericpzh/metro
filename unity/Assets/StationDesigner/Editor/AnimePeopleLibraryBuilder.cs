using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using Metro.Build;
using Metro.View;
using Unity.Pipeline.Commands;
using UnityEditor;
using UnityEngine;
using Debug = UnityEngine.Debug;

namespace Metro.Editor {
    /// <summary>
    /// Bakes the modular runtime <see cref="AnimePeopleCatalogue"/> (4 shared articulated body rigs,
    /// 49 procedural clips per body, 80 modular hair meshes + 1 shared hair ramp, 40 modular bag
    /// meshes + 1 shared neutral bag atlas, 110 passenger body+outfit assets, and 12 per-city
    /// staff uniform packs covering all 7 roles × 2 adult bodies).
    ///
    /// Zero third-party assets are touched or referenced.
    /// </summary>
    public static class AnimePeopleLibraryBuilder {
        public const string GeneratedRoot = "Assets/StationDesigner/Generated/AnimePeople";
        public const string ResourcesRoot = AnimePeopleCatalogue.ResourceRoot;
        public const string StaffResourcesRoot = ResourcesRoot + "/Staff";

        [MenuItem("Metro/Passengers/Build Anime People Runtime Library")]
        public static void BuildAll() {
            var sw = Stopwatch.StartNew();
            EnsureFolder("Assets/StationDesigner/Generated");
            EnsureFolder(GeneratedRoot);
            EnsureFolder(GeneratedRoot + "/Bodies");
            EnsureFolder(GeneratedRoot + "/Textures");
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

                // 3. Build 80 modular hair meshes (4 bodies × 10 cuts × 2 hat-compressed flags)
                var hairAssets = new List<AnimeHairMeshAsset>(80);
                var hairMeshes = new List<Mesh>(80);
                for (int bi = 0; bi < 4; bi++) {
                    var body = (AnimePersonBody)bi;
                    for (int cut = 0; cut < AnimeHairCatalog.CutsPerSex; cut++) {
                        for (int hatFlag = 0; hatFlag < 2; hatFlag++) {
                            bool hat = hatFlag == 1;
                            var mesh = TurnaroundPassenger.BuildRuntimeHairMesh(body, cut, hat, bodyBindposes[bi]);
                            hairMeshes.Add(mesh);
                            hairAssets.Add(new AnimeHairMeshAsset {
                                body = body,
                                cutIndex = cut,
                                hatCompressed = hat,
                                mesh = mesh,
                            });
                        }
                    }
                }
                SaveSubAssets(GeneratedRoot + "/Bodies/anime-hair-meshes.asset", hairMeshes.ToArray(), "hair-meshes");

                // 4. Build 40 modular Daywear bag meshes + 1 shared 512×512 neutral bag atlas
                var bagAtlasTemp = TurnaroundPassenger.BuildRuntimeBagLibrary(bodyBindposes, out var bagAssets);
                string bagAtlasPath = GeneratedRoot + "/Textures/AnimeBagAtlas.png";
                try {
                    WritePng(bagAtlasPath, bagAtlasTemp);
                    pendingTexturePaths.Add((bagAtlasPath, true, true));
                } finally {
                    UnityEngine.Object.DestroyImmediate(bagAtlasTemp);
                }
                var bagMeshes = new Mesh[bagAssets.Count];
                for (int i = 0; i < bagAssets.Count; i++) bagMeshes[i] = bagAssets[i].mesh;
                SaveSubAssets(GeneratedRoot + "/Bodies/anime-bag-meshes.asset", bagMeshes, "bag-meshes");

                // 5. Build 110 passenger body+outfit meshes + 512×512 PNG atlases
                var outfitEntries = new List<(AnimePersonBody body, string outfitId, Mesh mesh, string texPath)>(110);
                for (int bi = 0; bi < 4; bi++) {
                    var body = (AnimePersonBody)bi;
                    string key = AnimeHairCatalog.BodyKey(body);
                    string bodyTexDir = $"{GeneratedRoot}/Outfits/{key}";
                    EnsureFolder(bodyTexDir);
                    var eligible = AnimeOutfitCatalog.EligibleFor(body);
                    var bodyMeshes = new Mesh[eligible.Length];
                    for (int oi = 0; oi < eligible.Length; oi++) {
                        var outfit = eligible[oi];
                        var mesh = TurnaroundPassenger.BuildRuntimePassengerOutfit(body, outfit, bodyBindposes[bi], out var atlas);
                        string texPath = $"{bodyTexDir}/{outfit.Id}.png";
                        try {
                            WritePng(texPath, atlas);
                            pendingTexturePaths.Add((texPath, false, true));
                        } finally {
                            UnityEngine.Object.DestroyImmediate(atlas);
                        }
                        bodyMeshes[oi] = mesh;
                        outfitEntries.Add((body, outfit.Id, mesh, texPath));
                    }
                    SaveSubAssets($"{GeneratedRoot}/Outfits/anime-outfits-{key}.asset", bodyMeshes, "outfits-" + key);
                }

                // 6. Build 12 per-city staff uniform packs (14 atlases per city, sharing bit-identical uniform meshes across cities)
                var staffCityEntries = new List<(string city, List<(AnimePersonBody body, StaffRole role, Mesh mesh, string texPath)> rows)>();
                var uniqueStaffMeshes = new Dictionary<ulong, List<Mesh>>();
                var sharedStaffMeshList = new List<Mesh>(64);
                foreach (var city in StationCityStyles.CityIds) {
                    // Clean up any legacy per-city mesh container from earlier bakes.
                    string legacyMeshContainer = $"{GeneratedRoot}/Staff/anime-staff-meshes-{city}.asset";
                    if (File.Exists(Path.GetFullPath(legacyMeshContainer))) AssetDatabase.DeleteAsset(legacyMeshContainer);

                    string cityTexDir = $"{GeneratedRoot}/Staff/{city}";
                    EnsureFolder(cityTexDir);
                    var rows = new List<(AnimePersonBody body, StaffRole role, Mesh mesh, string texPath)>(14);
                    foreach (var body in new[] { AnimePersonBody.Woman, AnimePersonBody.Man }) {
                        int bi = (int)body;
                        foreach (StaffRole role in Enum.GetValues(typeof(StaffRole))) {
                            var spec = StationStaffUniforms.For(city, role);
                            var mesh = TurnaroundPassenger.BuildRuntimeStaffUniform(body, role, spec, city, bodyBindposes[bi], out var atlas);
                            string texPath = $"{cityTexDir}/{StaffRoleNames.Key(role)}-{AnimeHairCatalog.BodyKey(body)}.png";
                            try {
                                WritePng(texPath, atlas);
                                pendingTexturePaths.Add((texPath, false, true));
                            } finally {
                                UnityEngine.Object.DestroyImmediate(atlas);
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
                catalogue.hairs = hairAssets.ToArray();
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
                Debug.Log($"ANIME_PEOPLE_LIBRARY_OK {report} staffCities={staffCityEntries.Count} uniqueStaffMeshes={sharedStaffMeshList.Count} elapsedMs={sw.ElapsedMilliseconds}");
            } finally {
                if (inAssetEdit) AssetDatabase.StopAssetEditing();
            }
        }

        /// <summary>CLI: <c>metro build_anime_people</c>.</summary>
        [CliGroupCommand("metro",
            "Build and verify the modular runtime AnimePeopleCatalogue (4 rigs, 49 clips/body, 80 hairs, 40 bags, 110 outfits, 12 city staff packs).",
            Effect = CommandEffect.Destructive, Tags = new[] { "assets" })]
        internal static ExitCode BuildAnimePeople(CommandContext cmd) {
            try {
                BuildAll();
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

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using Metro.Build;
using Metro.View;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using Unity.Pipeline.Commands;
using UnityEditor;
using UnityEngine;
using Debug = UnityEngine.Debug;

namespace Metro.Editor {
    /// <summary>
    /// Exports the baked modular <see cref="AnimePeopleCatalogue"/> (4 shared 50-bone rigs,
    /// 46 sampled clips per body, 80 hair meshes, 40 bag meshes, 110 passenger outfits,
    /// deduplicated staff uniform meshes, and all 280 linear sRGB PNG atlases) into
    /// <c>model/public/anime-people/</c> for the Three.js web lab (<c>/anime-people</c>)
    /// and downstream web crowd pipelines.
    ///
    /// Converts Unity left-handed Y-up coordinates into right-handed Y-up Three.js/glTF space
    /// (X negated, triangle winding flipped, quaternions <c>(x, -y, -z, w)</c>, UVs <c>(u, 1 - v)</c>).
    /// </summary>
    public static class AnimePeopleWebExporter {
        const uint MeshMagic = 0x4D504E41u; // "ANPM"
        const uint MeshVersion = 1u;

        static string DefaultOutputRoot =>
            Path.GetFullPath(Path.Combine(Application.dataPath, "..", "..", "model", "public", "anime-people"));

        [MenuItem("Metro/Passengers/Export Anime People for Web")]
        public static void ExportMenu() => ExportAll(DefaultOutputRoot);

        /// <summary>Batchmode entry point: <c>-executeMethod Metro.Editor.AnimePeopleWebExporter.ExportBatch</c>.</summary>
        public static void ExportBatch() {
            ExportAll(DefaultOutputRoot);
        }

        /// <summary>Single-launch batchmode entry point exporting both the web library and 24 comparison snapshots.</summary>
        public static void ExportAllAndCompareBatch() {
            ExportAll(DefaultOutputRoot);
            AnimePeopleCompareSnapshots.ExportBatch();
        }

        /// <summary>Full Unity-to-Web batchmode pipeline: rebuild Unity runtime catalogue, export web library, and render 24 comparison snapshots.</summary>
        public static void RebuildAndExportAllBatch() {
            AnimePeopleLibraryBuilder.BuildAll();
            ExportAll(DefaultOutputRoot);
            AnimePeopleCompareSnapshots.ExportBatch();
        }

        /// <summary>CLI: <c>metro export_anime_people_web</c>.</summary>
        [CliGroupCommand("metro",
            "Export the baked AnimePeopleCatalogue into model/public/anime-people for the Three.js web lab.",
            Effect = CommandEffect.Destructive, Tags = new[] { "assets" })]
        internal static ExitCode ExportAnimePeopleWeb(CommandContext cmd) {
            try {
                var summary = ExportAll(DefaultOutputRoot);
                cmd.Result.Write(summary);
                return ExitCode.Success;
            } catch (Exception error) {
                cmd.Log.Error("Failed to export anime people for web: " + error);
                return ExitCode.Failed;
            }
        }

        public static JObject ExportAll(string outputRoot) {
            var sw = Stopwatch.StartNew();
            var catalogue = AssetDatabase.LoadAssetAtPath<AnimePeopleCatalogue>(AnimePeopleCatalogue.AssetPath);
            if (catalogue == null) {
                throw new InvalidOperationException("Missing baked catalogue at " + AnimePeopleCatalogue.AssetPath + ". Run metro build_anime_people first.");
            }
            var report = catalogue.Verify();
            if (!report.Ok) {
                throw new InvalidOperationException("AnimePeopleCatalogue verification failed: " + string.Join("; ", report.Problems));
            }

            Directory.CreateDirectory(outputRoot);
            // Prune stale generated binaries/textures while preserving compare/ snapshots.
            foreach (var sub in new[] { "bodies", "meshes", "textures" }) {
                string dir = Path.Combine(outputRoot, sub);
                if (Directory.Exists(dir)) Directory.Delete(dir, recursive: true);
            }
            Directory.CreateDirectory(Path.Combine(outputRoot, "bodies"));
            Directory.CreateDirectory(Path.Combine(outputRoot, "meshes", "hairs"));
            Directory.CreateDirectory(Path.Combine(outputRoot, "meshes", "bags"));
            Directory.CreateDirectory(Path.Combine(outputRoot, "meshes", "outfits"));
            Directory.CreateDirectory(Path.Combine(outputRoot, "meshes", "staff"));
            Directory.CreateDirectory(Path.Combine(outputRoot, "textures", "hairs"));
            Directory.CreateDirectory(Path.Combine(outputRoot, "textures", "outfits"));
            Directory.CreateDirectory(Path.Combine(outputRoot, "textures", "staff"));

            // 1. Copy shared textures bit-for-bit
            string hairRampRel = "textures/AnimeHairRamp.png";
            string bagAtlasRel = "textures/AnimeBagAtlas.png";
            CopyTextureAsset(catalogue.hairRamp, Path.Combine(outputRoot, hairRampRel));
            CopyTextureAsset(catalogue.bagAtlas, Path.Combine(outputRoot, bagAtlasRel));

            // 2. Export 4 bodies (50-bone hierarchy + sampled clips binary)
            var bodiesJson = new JArray();
            int totalClips = 0;
            for (int bi = 0; bi < 4; bi++) {
                var body = (AnimePersonBody)bi;
                if (!catalogue.TryGetBody(body, out var rig)) {
                    throw new InvalidOperationException("Missing body rig for " + body);
                }
                string bodyKey = AnimeHairCatalog.BodyKey(body);
                var bodyObj = ExportBodyAndClips(rig, bodyKey, outputRoot, out int clipCount);
                totalClips += clipCount;
                bodiesJson.Add(bodyObj);
            }

            // 3. Export 80 modular hair meshes + per-cut ink-line atlases
            var hairsJson = new JArray();
            var exportedHairAtlases = new Dictionary<Texture2D, string>();
            int hairCount = 0;
            for (int bi = 0; bi < 4; bi++) {
                var body = (AnimePersonBody)bi;
                string bodyKey = AnimeHairCatalog.BodyKey(body);
                Directory.CreateDirectory(Path.Combine(outputRoot, "meshes", "hairs", bodyKey));
                for (int cut = 0; cut < AnimeHairCatalog.CutsPerSex; cut++) {
                    string code = AnimeHairCatalog.Code(body, cut);
                    string hairAtlasRel = hairRampRel;
                    if (catalogue.TryGetHairAtlas(body, cut, out var hairAtlasTex) && hairAtlasTex != null && hairAtlasTex != catalogue.hairRamp) {
                        if (!exportedHairAtlases.TryGetValue(hairAtlasTex, out hairAtlasRel)) {
                            hairAtlasRel = $"textures/hairs/{code.ToLowerInvariant()}.png";
                            CopyTextureAsset(hairAtlasTex, Path.Combine(outputRoot, hairAtlasRel));
                            exportedHairAtlases[hairAtlasTex] = hairAtlasRel;
                        }
                    }
                    for (int hatFlag = 0; hatFlag < 2; hatFlag++) {
                        bool hat = hatFlag == 1;
                        if (!catalogue.TryGetHair(body, cut, hat, out var mesh)) continue;
                        string rel = $"meshes/hairs/{bodyKey}/cut-{cut:D2}{(hat ? "-hat" : "")}.mesh.bin";
                        WriteMeshBinary(mesh, Path.Combine(outputRoot, rel));
                        hairsJson.Add(new JObject {
                            ["body"] = bodyKey,
                            ["cutIndex"] = cut,
                            ["code"] = code,
                            ["label"] = AnimeHairCatalog.Label(body, cut),
                            ["hatCompressed"] = hat,
                            ["mesh"] = rel,
                            ["atlas"] = hairAtlasRel,
                        });
                        hairCount++;
                    }
                }
            }

            // 4. Export 40 modular bag meshes
            var bagsJson = new JArray();
            int bagMeshCount = 0;
            for (int bi = 0; bi < 4; bi++) {
                var body = (AnimePersonBody)bi;
                string bodyKey = AnimeHairCatalog.BodyKey(body);
                Directory.CreateDirectory(Path.Combine(outputRoot, "meshes", "bags", bodyKey));
                for (int gi = 0; gi < AnimeOutfitCatalog.Bags.Length; gi++) {
                    string bagId = AnimeOutfitCatalog.Bags[gi];
                    if (bagId == "none") continue;
                    if (!catalogue.TryGetBag(body, bagId, out var mesh)) continue;
                    string rel = $"meshes/bags/{bodyKey}/{bagId}.mesh.bin";
                    WriteMeshBinary(mesh, Path.Combine(outputRoot, rel));
                    bagsJson.Add(new JObject {
                        ["body"] = bodyKey,
                        ["bagId"] = bagId,
                        ["mesh"] = rel,
                    });
                    bagMeshCount++;
                }
            }

            // 5. Export 110 passenger outfit meshes + atlases
            var outfitDefsJson = new JArray();
            for (int i = 0; i < AnimeOutfitCatalog.All.Length; i++) {
                var def = AnimeOutfitCatalog.All[i];
                outfitDefsJson.Add(new JObject {
                    ["id"] = def.Id,
                    ["label"] = def.Label,
                    ["kind"] = def.Kind == AnimeOutfitKind.Streetwear ? "streetwear" : "daywear",
                    ["supportsBags"] = def.SupportsBags,
                    ["bagColorHex"] = $"#{def.BagColorHex:x6}",
                    ["hasHat"] = def.HasHat,
                    ["flared"] = def.Flared,
                    ["eligible"] = new JObject {
                        ["woman"] = def.EligibleWoman,
                        ["man"] = def.EligibleMan,
                        ["boy"] = def.EligibleBoy,
                        ["girl"] = def.EligibleGirl,
                    },
                });
            }

            var outfitMeshesJson = new JArray();
            int outfitCount = 0;
            for (int bi = 0; bi < 4; bi++) {
                var body = (AnimePersonBody)bi;
                string bodyKey = AnimeHairCatalog.BodyKey(body);
                Directory.CreateDirectory(Path.Combine(outputRoot, "meshes", "outfits", bodyKey));
                Directory.CreateDirectory(Path.Combine(outputRoot, "textures", "outfits", bodyKey));
                var eligible = AnimeOutfitCatalog.EligibleFor(body);
                for (int oi = 0; oi < eligible.Length; oi++) {
                    var def = eligible[oi];
                    if (!catalogue.TryGetOutfit(body, def.Id, out var oa) || oa.mesh == null || oa.atlas == null) continue;
                    string meshRel = $"meshes/outfits/{bodyKey}/{def.Id}.mesh.bin";
                    string texRel = $"textures/outfits/{bodyKey}/{def.Id}.png";
                    WriteMeshBinary(oa.mesh, Path.Combine(outputRoot, meshRel));
                    CopyTextureAsset(oa.atlas, Path.Combine(outputRoot, texRel));
                    outfitMeshesJson.Add(new JObject {
                        ["body"] = bodyKey,
                        ["outfitId"] = def.Id,
                        ["mesh"] = meshRel,
                        ["atlas"] = texRel,
                    });
                    outfitCount++;
                }
            }

            // 6. Export deduplicated staff uniform meshes + 12 per-city staff atlases
            var staffMeshIds = new Dictionary<Mesh, int>();
            var staffMeshFiles = new JArray();
            var staffCitiesJson = new JObject();
            int staffAtlasCount = 0;
            foreach (var city in StationCityStyles.CityIds) {
                var pack = Resources.Load<AnimeStaffCityPack>(AnimePeopleCatalogue.StaffPackResourcePrefix + city);
                if (pack == null) {
                    throw new InvalidOperationException("Missing staff city pack for " + city);
                }
                Directory.CreateDirectory(Path.Combine(outputRoot, "textures", "staff", city));
                var cityObj = new JObject();
                foreach (StaffRole role in Enum.GetValues(typeof(StaffRole))) {
                    string roleKey = StaffRoleNames.Key(role);
                    var spec = StationStaffUniforms.For(city, role);
                    var roleObj = new JObject {
                        ["hasHat"] = spec.Hat != StaffUniformHat.None,
                        ["hat"] = spec.Hat.ToString(),
                    };
                    foreach (var body in new[] { AnimePersonBody.Woman, AnimePersonBody.Man }) {
                        if (!pack.TryGet(body, role, out var asset) || asset.mesh == null || asset.atlas == null) continue;
                        if (!staffMeshIds.TryGetValue(asset.mesh, out int meshIdx)) {
                            meshIdx = staffMeshFiles.Count;
                            staffMeshIds[asset.mesh] = meshIdx;
                            string meshRel = $"meshes/staff/staff-{meshIdx:D2}.mesh.bin";
                            WriteMeshBinary(asset.mesh, Path.Combine(outputRoot, meshRel));
                            staffMeshFiles.Add(meshRel);
                        }
                        string bodyKey = AnimeHairCatalog.BodyKey(body);
                        string texRel = $"textures/staff/{city}/{roleKey}-{bodyKey}.png";
                        CopyTextureAsset(asset.atlas, Path.Combine(outputRoot, texRel));
                        roleObj[bodyKey] = new JObject {
                            ["meshIndex"] = meshIdx,
                            ["atlas"] = texRel,
                        };
                        staffAtlasCount++;
                    }
                    cityObj[roleKey] = roleObj;
                }
                staffCitiesJson[city] = cityObj;
            }

            // 7. Hair colour palette & hair labels
            var hairColorsJson = new JArray();
            for (int i = 0; i < AnimeHairPalette.Swatches.Length; i++) {
                var s = AnimeHairPalette.Swatches[i];
                hairColorsJson.Add(new JObject {
                    ["key"] = s.Key,
                    ["label"] = s.Label,
                    ["dyed"] = s.Color != AnimeHairColor.Black,
                    ["shadow"] = ColorToArray(s.Shadow),
                    ["mid"] = ColorToArray(s.Mid),
                    ["highlight"] = ColorToArray(s.Highlight),
                    ["shadowHex"] = ColorToHex(s.Shadow),
                    ["midHex"] = ColorToHex(s.Mid),
                    ["highlightHex"] = ColorToHex(s.Highlight),
                });
            }

            var staffRolesJson = new JArray();
            foreach (StaffRole role in Enum.GetValues(typeof(StaffRole))) {
                staffRolesJson.Add(new JObject {
                    ["key"] = StaffRoleNames.Key(role),
                    ["label"] = StaffRoleLabel(role),
                });
            }

            var manifest = new JObject {
                ["schemaVersion"] = 1,
                ["rights"] = catalogue.rights,
                ["clipBoneCount"] = AnimePeopleCatalogue.ClipBoneCount,
                ["boneNames"] = new JArray(AnimePeopleCatalogue.RuntimeBoneNames),
                ["sharedTextures"] = new JObject {
                    ["hairRamp"] = hairRampRel,
                    ["bagAtlas"] = bagAtlasRel,
                },
                ["hairColors"] = hairColorsJson,
                ["hairLabels"] = new JObject {
                    ["female"] = new JArray(AnimeHairCatalog.FeminineLabels),
                    ["male"] = new JArray(AnimeHairCatalog.MasculineLabels),
                    ["staffFemaleTucked"] = new JArray(AnimeHairCatalog.StaffFemaleTucked),
                    ["staffMaleShort"] = new JArray(AnimeHairCatalog.StaffMaleShort),
                },
                ["bags"] = new JArray(AnimeOutfitCatalog.Bags),
                ["cities"] = new JArray(StationCityStyles.CityIds),
                ["staffRoles"] = staffRolesJson,
                ["bodies"] = bodiesJson,
                ["hairs"] = hairsJson,
                ["bagMeshes"] = bagsJson,
                ["outfitDefs"] = outfitDefsJson,
                ["outfitMeshes"] = outfitMeshesJson,
                ["staffMeshes"] = staffMeshFiles,
                ["staffCities"] = staffCitiesJson,
            };

            string manifestPath = Path.Combine(outputRoot, "manifest.json");
            File.WriteAllText(manifestPath, manifest.ToString(Formatting.Indented));

            sw.Stop();
            var summary = new JObject {
                ["status"] = "passed",
                ["outputRoot"] = outputRoot,
                ["bodies"] = bodiesJson.Count,
                ["clips"] = totalClips,
                ["hairs"] = hairCount,
                ["bags"] = bagMeshCount,
                ["outfits"] = outfitCount,
                ["uniqueStaffMeshes"] = staffMeshFiles.Count,
                ["staffAtlases"] = staffAtlasCount,
                ["elapsedMs"] = sw.ElapsedMilliseconds,
            };
            Debug.Log($"ANIME_PEOPLE_WEB_EXPORT_OK bodies={bodiesJson.Count} clips={totalClips} hairs={hairCount} bags={bagMeshCount} outfits={outfitCount} staffMeshes={staffMeshFiles.Count} staffAtlases={staffAtlasCount} elapsedMs={sw.ElapsedMilliseconds}");
            return summary;
        }

        static JObject ExportBodyAndClips(AnimeBodyRigAsset rig, string bodyKey, string outputRoot, out int clipCount) {
            var instance = UnityEngine.Object.Instantiate(rig.rigPrefab);
            instance.name = "WebExportRig_" + bodyKey;
            try {
                var byName = new Dictionary<string, Transform>(StringComparer.Ordinal);
                foreach (var t in instance.GetComponentsInChildren<Transform>(true)) {
                    byName[t.name] = t;
                }
                int boneCount = rig.boneNames.Length;
                var bones = new Transform[boneCount];
                var indexByTransform = new Dictionary<Transform, int>(boneCount);
                for (int i = 0; i < boneCount; i++) {
                    if (!byName.TryGetValue(rig.boneNames[i], out var t)) {
                        throw new InvalidOperationException($"Bone '{rig.boneNames[i]}' missing from rig prefab {bodyKey}");
                    }
                    bones[i] = t;
                    indexByTransform[t] = i;
                }

                // Capture bind local positions before sampling any clips.
                var bindPositions = new Vector3[boneCount];
                var bindParents = new int[boneCount];
                var bonesJson = new JArray();
                for (int i = 0; i < boneCount; i++) {
                    int parent = bones[i].parent != null && indexByTransform.TryGetValue(bones[i].parent, out int pi) ? pi : -1;
                    bindParents[i] = parent;
                    bindPositions[i] = bones[i].localPosition;
                    var p = bindPositions[i];
                    bonesJson.Add(new JObject {
                        ["name"] = rig.boneNames[i],
                        ["parent"] = parent,
                        ["pos"] = new JArray(-p.x, p.y, p.z),
                    });
                }

                // Sample all clips into one compact binary per body.
                string clipsRel = $"bodies/{bodyKey}.clips.bin";
                string clipsPath = Path.Combine(outputRoot, clipsRel);
                var clipsJson = new JArray();
                int clipBones = AnimePeopleCatalogue.ClipBoneCount;
                clipCount = rig.clips != null ? rig.clips.Length : 0;

                using (var fs = File.Create(clipsPath))
                using (var bw = new BinaryWriter(fs)) {
                    for (int ci = 0; ci < clipCount; ci++) {
                        var clip = rig.clips[ci];
                        if (clip == null) continue;
                        string clipName = rig.clipNames != null && ci < rig.clipNames.Length ? rig.clipNames[ci] : clip.name;
                        float duration = Math.Max(0.01f, clip.length);
                        bool loop = clip.wrapMode == WrapMode.Loop;
                        int steps = clipName.StartsWith("Walk", StringComparison.Ordinal) ? 32
                            : clipName == "Idle" ? 32
                            : 48;

                        long byteOffset = fs.Position;
                        for (int f = 0; f <= steps; f++) {
                            // Reset all bones to bind pose before sampling each frame.
                            for (int b = 0; b < boneCount; b++) {
                                bones[b].localPosition = bindPositions[b];
                                bones[b].localRotation = Quaternion.identity;
                            }
                            float time = duration * f / steps;
                            clip.SampleAnimation(instance, time);

                            var hp = bones[0].localPosition;
                            bw.Write(-hp.x);
                            bw.Write(hp.y);
                            bw.Write(hp.z);
                            for (int b = 0; b < clipBones; b++) {
                                var q = bones[b].localRotation;
                                bw.Write(q.x);
                                bw.Write(-q.y);
                                bw.Write(-q.z);
                                bw.Write(q.w);
                            }
                        }
                        long byteLength = fs.Position - byteOffset;
                        clipsJson.Add(new JObject {
                            ["name"] = clipName,
                            ["duration"] = duration,
                            ["loop"] = loop,
                            ["steps"] = steps,
                            ["byteOffset"] = byteOffset,
                            ["byteLength"] = byteLength,
                        });
                    }
                }

                var walkProfilesJson = new JArray();
                if (rig.walkProfiles != null) {
                    for (int i = 0; i < rig.walkProfiles.Length; i++) {
                        var wp = rig.walkProfiles[i];
                        walkProfilesJson.Add(new JObject {
                            ["name"] = wp.name,
                            ["speed"] = wp.speed,
                            ["cycleSeconds"] = wp.cycleSeconds,
                            ["stride"] = wp.stride,
                        });
                    }
                }

                return new JObject {
                    ["key"] = bodyKey,
                    ["name"] = AnimeHairCatalog.BodyName(rig.body),
                    ["label"] = BodyLabel(rig.body),
                    ["isMale"] = AnimeHairCatalog.IsMale(rig.body),
                    ["isChild"] = AnimeHairCatalog.IsChild(rig.body),
                    ["baseHeightMetres"] = rig.baseHeightMetres,
                    ["eyeHeightMetres"] = rig.eyeHeightMetres,
                    ["bones"] = bonesJson,
                    ["clipsFile"] = clipsRel,
                    ["clips"] = clipsJson,
                    ["walkProfiles"] = walkProfilesJson,
                };
            } finally {
                UnityEngine.Object.DestroyImmediate(instance);
            }
        }

        static void WriteMeshBinary(Mesh mesh, string path) {
            var verts = mesh.vertices;
            var norms = mesh.normals;
            var uv0 = mesh.uv;
            var uv1 = mesh.uv2;
            var weights = mesh.boneWeights;
            var tris = mesh.triangles;

            int vCount = verts.Length;
            int iCount = tris.Length;

            using var fs = File.Create(path);
            using var bw = new BinaryWriter(fs);
            bw.Write(MeshMagic);
            bool drape = mesh.GetBlendShapeIndex("SeatedDrape") == 0;
            bw.Write(drape ? 2u : MeshVersion);
            bw.Write((uint)vCount);
            bw.Write((uint)iCount);

            for (int i = 0; i < vCount; i++) {
                var p = verts[i];
                bw.Write(-p.x);
                bw.Write(p.y);
                bw.Write(p.z);
            }
            for (int i = 0; i < vCount; i++) {
                var n = i < norms.Length ? norms[i] : Vector3.up;
                bw.Write(-n.x);
                bw.Write(n.y);
                bw.Write(n.z);
            }
            for (int i = 0; i < vCount; i++) {
                var u = i < uv0.Length ? uv0[i] : Vector2.zero;
                bw.Write(u.x);
                bw.Write(1f - u.y);
            }
            for (int i = 0; i < vCount; i++) {
                var s = i < uv1.Length ? uv1[i] : new Vector2(1f, 0f);
                bw.Write(s.x);
                bw.Write(s.y);
            }
            for (int i = 0; i < vCount; i++) {
                var w = i < weights.Length ? weights[i] : default;
                bw.Write((byte)Mathf.Clamp(w.boneIndex0, 0, 255));
                bw.Write((byte)Mathf.Clamp(w.boneIndex1, 0, 255));
                bw.Write((byte)Mathf.Clamp(w.boneIndex2, 0, 255));
                bw.Write((byte)Mathf.Clamp(w.boneIndex3, 0, 255));
            }
            for (int i = 0; i < vCount; i++) {
                var w = i < weights.Length ? weights[i] : new BoneWeight { weight0 = 1f };
                float sum = w.weight0 + w.weight1 + w.weight2 + w.weight3;
                float inv = sum > 1e-6f ? 1f / sum : 1f;
                bw.Write(sum > 1e-6f ? w.weight0 * inv : 1f);
                bw.Write(sum > 1e-6f ? w.weight1 * inv : 0f);
                bw.Write(sum > 1e-6f ? w.weight2 * inv : 0f);
                bw.Write(sum > 1e-6f ? w.weight3 * inv : 0f);
            }
            for (int i = 0; i < iCount; i += 3) {
                bw.Write((uint)tris[i]);
                bw.Write((uint)tris[i + 2]);
                bw.Write((uint)tris[i + 1]);
            }
            // ANPM v2 adds sparse, relative position/normal corrections.
            // Keep all non-skirt files byte-compatible with v1.
            if (drape) {
                var dp = new Vector3[vCount];
                var dn = new Vector3[vCount];
                int frames = mesh.GetBlendShapeFrameCount(0);
                bw.Write(frames);
                for (int f = 0; f < frames; f++) {
                    mesh.GetBlendShapeFrameVertices(0, f, dp, dn, null);
                    bw.Write(mesh.GetBlendShapeFrameWeight(0, f) * .01f);
                    for (int i = 0; i < vCount; i++) {
                        if (dp[i].sqrMagnitude == 0 && dn[i].sqrMagnitude == 0) continue;
                        bw.Write(i);
                        bw.Write(-dp[i].x); bw.Write(dp[i].y); bw.Write(dp[i].z);
                        bw.Write(-dn[i].x); bw.Write(dn[i].y); bw.Write(dn[i].z);
                    }
                    bw.Write(-1);
                }
            }
        }

        static void CopyTextureAsset(Texture2D tex, string destPath) {
            if (tex == null) throw new InvalidOperationException("Null texture for " + destPath);
            string assetPath = AssetDatabase.GetAssetPath(tex);
            if (string.IsNullOrEmpty(assetPath)) {
                throw new InvalidOperationException("Texture has no asset path: " + tex.name);
            }
            string srcFull = Path.GetFullPath(assetPath);
            string dir = Path.GetDirectoryName(destPath);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            File.Copy(srcFull, destPath, overwrite: true);
        }

        static JArray ColorToArray(Color c) => new JArray(
            Math.Round(c.r, 5),
            Math.Round(c.g, 5),
            Math.Round(c.b, 5));

        static string ColorToHex(Color c) =>
            $"#{Mathf.RoundToInt(Mathf.Clamp01(c.r) * 255f):x2}{Mathf.RoundToInt(Mathf.Clamp01(c.g) * 255f):x2}{Mathf.RoundToInt(Mathf.Clamp01(c.b) * 255f):x2}";

        static string BodyLabel(AnimePersonBody body) => body switch {
            AnimePersonBody.Woman => "Adult female · Lin / 成年女性",
            AnimePersonBody.Man => "Adult male · Jun / 成年男性",
            AnimePersonBody.Boy => "Boy · Haru / 男童",
            AnimePersonBody.Girl => "Girl · Yui / 女童",
            _ => body.ToString(),
        };

        static string StaffRoleLabel(StaffRole role) => role switch {
            StaffRole.Security => "Security / 安检员",
            StaffRole.Ticketing => "Ticketing / 票务员",
            StaffRole.Driver => "Train driver / 列车司机",
            StaffRole.Store => "Store clerk / 店员",
            StaffRole.Office => "Office staff / 办公人员",
            StaffRole.Mechanic => "Mechanic / 维修工",
            StaffRole.Cleaner => "Cleaner / 保洁员",
            _ => role.ToString(),
        };
    }
}

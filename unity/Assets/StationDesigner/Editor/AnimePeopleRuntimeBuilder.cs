using System;
using System.Collections.Generic;
using Metro.Build;
using Metro.View;
using UnityEngine;
using static UnityEngine.Mathf;

namespace Metro.Editor {
    internal sealed partial class TurnaroundPassenger {
        // Canonical articulated runtime skeleton shared across all modular meshes of one body.
        static readonly (string name, string parent)[] RuntimeBoneHierarchy = {
            ("Hips", null),
            ("Chest", "Hips"),
            ("Head", "Chest"),
            ("Fringe", "Head"),
            ("HairBack", "Head"),
            ("LeftThigh", "Hips"),
            ("LeftLeg", "LeftThigh"),
            ("LeftFoot", "LeftLeg"),
            ("RightThigh", "Hips"),
            ("RightLeg", "RightThigh"),
            ("RightFoot", "RightLeg"),
            ("LeftArm", "Chest"),
            ("LeftForearm", "LeftArm"),
            ("LeftWrist", "LeftForearm"),
            ("LeftCarry", "LeftWrist"),
            ("RightArm", "Chest"),
            ("RightForearm", "RightArm"),
            ("RightWrist", "RightForearm"),
            ("RightCarry", "RightWrist"),
            ("Satchel", "Hips"),
            ("SkirtFront", "Hips"),
            ("SkirtBack", "Hips"),
        };

        internal static Body ToStudyBody(AnimePersonBody body) => (Body)(int)body;
        internal static AnimePersonBody FromStudyBody(Body body) => (AnimePersonBody)(int)body;

        /// <summary>Construct a full-resolution study model directly from an <see cref="AnimePersonSpec"/>.</summary>
        internal static TurnaroundPassenger CreateForStudy(Transform root, in AnimePersonSpec spec) {
            var studyBody = ToStudyBody(spec.Body);
            if (spec.IsStaff) {
                return new TurnaroundPassenger(root, studyBody, spec.Role, spec.Uniform, spec.HairCut);
            }
            if (spec.Outfit != null && spec.Outfit.Kind == AnimeOutfitKind.Daywear &&
                spec.Outfit.DaywearIndex >= 0 && spec.Outfit.DaywearIndex < Outfits.Length) {
                return new TurnaroundPassenger(root, studyBody, Outfits[spec.Outfit.DaywearIndex], spec.BagId, spec.HairCut);
            }
            var look = spec.Outfit != null && spec.Outfit.Kind == AnimeOutfitKind.Streetwear
                ? (Look)(int)spec.Outfit.StreetwearLook
                : Look.Fitting;
            return new TurnaroundPassenger(root, studyBody, look, spec.HairCut);
        }

        /// <summary>
        /// Instantiate the canonical articulated runtime skeleton for one body archetype and compute
        /// its exact bindposes (identical across every modular outfit, hair, bag and uniform mesh).
        /// </summary>
        internal static (Transform[] bones, Matrix4x4[] bindposes) BuildRuntimeRigHierarchy(
            AnimePersonBody body, Transform root) {
            var helper = new TurnaroundPassenger(root, ToStudyBody(body), Look.Fitting, 0);
            var map = new Dictionary<string, Transform>(RuntimeBoneHierarchy.Length, StringComparer.Ordinal);
            var names = AnimePeopleCatalogue.RuntimeBoneNames;
            var bindposes = new Matrix4x4[names.Length];

            Vector3 Landmark(string boneName) {
                helper.region = Region.Body;
                switch (boneName) {
                    case "Hips": return helper.ShapePoint(new Vector3(157, 335, 0));
                    case "Chest": return helper.ShapePoint(new Vector3(157, 278, 0));
                    case "Head":
                        helper.region = Region.Head;
                        return helper.ShapePoint(new Vector3(157, 166, 0));
                    case "Fringe":
                        helper.region = Region.Head;
                        return helper.ShapePoint(new Vector3(157, 89, 29));
                    case "HairBack":
                        helper.region = Region.Head;
                        return helper.ShapePoint(new Vector3(157, 122, -29));
                    case "LeftThigh": return helper.ShapePoint(new Vector3(157 + 27, 338, 0));
                    case "LeftLeg": return helper.ShapePoint(new Vector3(157 + 39, 522, 0));
                    case "LeftFoot": return helper.ShapePoint(new Vector3(157 + 49, 747 - .08f * Scale / Pixel, 0));
                    case "RightThigh": return helper.ShapePoint(new Vector3(157 - 27, 338, 0));
                    case "RightLeg": return helper.ShapePoint(new Vector3(157 - 39, 522, 0));
                    case "RightFoot": return helper.ShapePoint(new Vector3(157 - 49, 747 - .08f * Scale / Pixel, 0));
                    case "LeftArm":
                        helper.region = Region.Arm;
                        return helper.ShapePoint(new Vector3(157 + 47, 195, 0));
                    case "LeftForearm":
                        helper.region = Region.Arm;
                        return helper.ShapePoint(new Vector3(157 + 82, 296, -3));
                    case "LeftWrist":
                        helper.region = Region.Arm;
                        return helper.ShapePoint(new Vector3(270, 365, 8));
                    case "LeftCarry":
                        helper.region = Region.Arm;
                        return helper.ShapePoint(Hand(1, 33, 0, -6));
                    case "RightArm":
                        helper.region = Region.Arm;
                        return helper.ShapePoint(new Vector3(157 - 47, 195, 0));
                    case "RightForearm":
                        helper.region = Region.Arm;
                        return helper.ShapePoint(new Vector3(157 - 82, 296, -3));
                    case "RightWrist":
                        helper.region = Region.Arm;
                        return helper.ShapePoint(new Vector3(36, 365, 8));
                    case "RightCarry":
                        helper.region = Region.Arm;
                        return helper.ShapePoint(Hand(-1, 33, 0, -6));
                    case "Satchel": return helper.ShapePoint(new Vector3(157, 320, 0));
                    case "SkirtFront": return helper.ShapePoint(new Vector3(157, 316, 41));
                    case "SkirtBack": return helper.ShapePoint(new Vector3(157, 316, -41));
                    default: return Vector3.zero;
                }
            }

            for (int i = 0; i < RuntimeBoneHierarchy.Length; i++) {
                var (name, parentName) = RuntimeBoneHierarchy[i];
                var go = new GameObject(name);
                var t = go.transform;
                t.SetParent(parentName == null ? root : map[parentName], false);
                t.position = root.TransformPoint(Landmark(name));
                t.localRotation = Quaternion.identity;
                t.localScale = Vector3.one;
                map[name] = t;
                helper.joints.Add(name, helper.bones.Count);
                helper.bones.Add(t);
            }
            // Use the same knuckle coordinates and per-body shaping as the skinned surface.
            helper.region = Region.Arm;
            helper.HandJoints(1, "Left");
            helper.HandJoints(-1, "Right");
            var bones = helper.bones.ToArray();
            for (int i = 0; i < names.Length; i++) {
                if (bones[i].name != names[i]) throw new InvalidOperationException("Rig order mismatch at " + names[i]);
                bindposes[i] = bones[i].worldToLocalMatrix * root.localToWorldMatrix;
            }
            return (bones, bindposes);
        }

        /// <summary>Paint the standalone shared 256×64 black anime hair cel ramp (linear RGBA, alpha=0.5).</summary>
        internal static Texture2D BuildSharedHairRampTexture() {
            const int width = 256, height = 64;
            var pixels = new Color32[width * height];
            for (int j = 0; j < height; j++) {
                float v = (j + 0.5f) / height;
                for (int i = 0; i < width; i++) {
                    float u = (i + 0.5f) / width;
                    pixels[j * width + i] = InkHair(256f * u, v);
                }
            }
            var tex = new Texture2D(width, height, TextureFormat.RGBA32, mipChain: false, linear: true) {
                name = "AnimeHairRamp",
                wrapMode = TextureWrapMode.Clamp,
                filterMode = FilterMode.Bilinear,
            };
            tex.SetPixels32(pixels);
            tex.Apply(false, false);
            return tex;
        }

        /// <summary>Integer multiplier applied on top of the canonical 512×512 skyline (4× = 2048×2048 PNGs with bit-identical UVs).</summary>
        internal const int BakedAtlasResMult = 4;

        /// <summary>Build a compact runtime modular body+outfit mesh and 2048×2048 atlas (no hair strands, no Daywear bag).</summary>
        internal static Mesh BuildRuntimePassengerOutfit(
            AnimePersonBody body, AnimeOutfitDef outfitDef, Matrix4x4[] runtimeBindposes, out Texture2D atlas) {
            if (outfitDef == null) throw new ArgumentNullException(nameof(outfitDef));
            // Try crisp 0.112 texScale first; fall back slightly only if a very large outfit (e.g. Trench/Cardigan) needs extra skyline room.
            float[] texScales = { 0.112f, 0.104f, 0.096f };
            Exception lastErr = null;
            foreach (float ts in texScales) {
                var scratch = new GameObject("AnimeRuntimeBuild");
                try {
                    var skin = scratch.AddComponent<SkinnedMeshRenderer>();
                    var studyBody = ToStudyBody(body);
                    TurnaroundPassenger builder = outfitDef.Kind == AnimeOutfitKind.Daywear
                        ? new TurnaroundPassenger(scratch.transform, studyBody, Outfits[outfitDef.DaywearIndex], "none", 0)
                        : new TurnaroundPassenger(scratch.transform, studyBody, (Look)(int)outfitDef.StreetwearLook, 0);
                    builder.ConfigureRuntime(
                        atlasSize: 512, texScale: ts, subdivScale: 0.17f, pad: 2,
                        omitHair: true, compressHair: false, fullRampUv: false, neutralBags: false,
                        resMult: BakedAtlasResMult);
                    var rawMesh = new Mesh { name = $"anime-outfit-{AnimeHairCatalog.BodyKey(body)}-{outfitDef.Id}" };
                    var tex = builder.Build(skin, rawMesh);
                    tex.name = rawMesh.name;
                    var remapped = RemapToRuntimeSkeleton(rawMesh, skin.bones, runtimeBindposes, builder.hipHeight, builder);
                    remapped.name = rawMesh.name;
                    UnityEngine.Object.DestroyImmediate(rawMesh);
                    atlas = tex;
                    return remapped;
                } catch (InvalidOperationException ex) when (ex.Message.Contains("atlas overflow")) {
                    lastErr = ex;
                } finally {
                    UnityEngine.Object.DestroyImmediate(scratch);
                }
            }
            throw lastErr ?? new InvalidOperationException("Failed to pack runtime outfit atlas");
        }

        /// <summary>Build a compact runtime modular staff uniform mesh and 2048×2048 atlas (no hair strands).</summary>
        internal static Mesh BuildRuntimeStaffUniform(
            AnimePersonBody body, StaffRole role, StaffUniformSpec spec, string city,
            Matrix4x4[] runtimeBindposes, out Texture2D atlas) {
            float[] texScales = { 0.112f, 0.104f, 0.096f };
            Exception lastErr = null;
            foreach (float ts in texScales) {
                var scratch = new GameObject("AnimeStaffRuntimeBuild");
                try {
                    var skin = scratch.AddComponent<SkinnedMeshRenderer>();
                    var builder = new TurnaroundPassenger(scratch.transform, ToStudyBody(body), role, spec, 0);
                    builder.ConfigureRuntime(
                        atlasSize: 512, texScale: ts, subdivScale: 0.17f, pad: 2,
                        omitHair: true, compressHair: false, fullRampUv: false, neutralBags: false,
                        resMult: BakedAtlasResMult);
                    var rawMesh = new Mesh { name = $"anime-staff-{city}-{StaffRoleNames.Key(role)}-{AnimeHairCatalog.BodyKey(body)}" };
                    var tex = builder.Build(skin, rawMesh);
                    tex.name = rawMesh.name;
                    var remapped = RemapToRuntimeSkeleton(rawMesh, skin.bones, runtimeBindposes, builder.hipHeight);
                    remapped.name = rawMesh.name;
                    UnityEngine.Object.DestroyImmediate(rawMesh);
                    atlas = tex;
                    return remapped;
                } catch (InvalidOperationException ex) when (ex.Message.Contains("atlas overflow")) {
                    lastErr = ex;
                } finally {
                    UnityEngine.Object.DestroyImmediate(scratch);
                }
            }
            throw lastErr ?? new InvalidOperationException("Failed to pack runtime staff atlas");
        }

        /// <summary>Build one standalone modular runtime hairstyle mesh mapped to the shared HairRamp texture.</summary>
        internal static Mesh BuildRuntimeHairMesh(
            AnimePersonBody body, int cutIndex, bool hatCompressed, Matrix4x4[] runtimeBindposes) {
            var scratch = new GameObject("AnimeHairRuntimeBuild");
            try {
                var builder = new TurnaroundPassenger(scratch.transform, ToStudyBody(body), Look.Fitting, cutIndex);
                builder.ConfigureRuntime(
                    atlasSize: 64, texScale: 0.05f, subdivScale: 0.24f, pad: 1,
                    omitHair: false, compressHair: hatCompressed, fullRampUv: true, neutralBags: false);
                builder.BuildCoreBonesOnly();
                builder.part = Part.Body;
                builder.region = Region.Head;
                builder.headStart = -1;
                builder.ramp = Vector2Int.zero;
                builder.Style();
                builder.region = Region.Body;

                var rawMesh = new Mesh { name = $"anime-hair-{AnimeHairCatalog.BodyKey(body)}-{AnimeHairCatalog.Code(body, cutIndex)}{(hatCompressed ? "-hat" : "")}" };
                builder.body = rawMesh;
                builder.neutral = builder.bones.ConvertAll(t => t.localPosition).ToArray();
                rawMesh.indexFormat = UnityEngine.Rendering.IndexFormat.UInt32;
                builder.PublishMesh(rawMesh);

                var remapped = RemapToRuntimeSkeleton(rawMesh, builder.bones.ToArray(), runtimeBindposes, builder.hipHeight);
                remapped.name = rawMesh.name;
                UnityEngine.Object.DestroyImmediate(rawMesh);
                return remapped;
            } finally {
                UnityEngine.Object.DestroyImmediate(scratch);
            }
        }

        /// <summary>
        /// Build all 40 modular Daywear bag meshes (4 bodies × 10 non-empty bags) and ONE shared
        /// 2048×2048 neutral bag atlas tinted per-instance by <c>_TintColor</c>.
        /// </summary>
        internal static Texture2D BuildRuntimeBagLibrary(
            Matrix4x4[][] bodyBindposes,
            out List<AnimeBagMeshAsset> bagAssets) {
            const int bagAtlasSize = 512;
            const int bagResMult = BakedAtlasResMult;
            const int bagAtlasPx = bagAtlasSize * bagResMult;
            const float bagTexScale = 0.24f;
            const int bagPad = 2;
            var sharedPaint = new Color32[bagAtlasPx * bagAtlasPx];
            var sharedSkyline = new int[bagAtlasPx];
            var patchOrigins = new Dictionary<string, Vector2Int>(StringComparer.Ordinal);
            bagAssets = new List<AnimeBagMeshAsset>(40);

            // Pack each distinct bag family's patches ONCE into the shared neutral bag atlas,
            // then reuse those exact UV origins across all 4 bodies and left/right mirrored sides.
            // Bag families: "hiking" (includes "daypack"), "shoulder", "crossbody", "handbag" (shared with "purse").
            var dummyOutfit = Outfits[0]; // commuter (Pattern.Commuter -> non-windbreaker DayTop shell)
            // Use tee-shorts (index 7, Pattern.Tee) as canonical neutral torso profile for straps.
            var canonicalOutfit = Outfits[7];

            // Pre-allocate deterministic patch origins for each bag family on Woman so the shared atlas
            // contains every needed neutral fabric/strap/hardware patch cleanly with zero overlap.
            string[] representativeBags = { "hiking", "shoulder-right", "crossbody-right", "handbag-right" };
            var familyOrigins = new Dictionary<string, List<Vector2Int>>(StringComparer.Ordinal);

            foreach (var repBag in representativeBags) {
                var scratch = new GameObject("BagAtlasPack_" + repBag);
                try {
                    var b = new TurnaroundPassenger(scratch.transform, Body.Woman, canonicalOutfit, repBag, 0);
                    b.ConfigureRuntime(bagAtlasSize, bagTexScale, 0.24f, bagPad, omitHair: true, neutralBags: true, resMult: bagResMult);
                    b.paint = sharedPaint;
                    b.skyline = sharedSkyline;
                    b.recordedOrigins = new List<Vector2Int>();
                    b.BuildCoreBonesOnly();
                    b.SetCanonicalBagShell();
                    b.part = Part.Torso;
                    b.DayBag();
                    string fam = BagFamilyKey(repBag);
                    familyOrigins[fam] = b.recordedOrigins;
                } finally {
                    UnityEngine.Object.DestroyImmediate(scratch);
                }
            }

            // Now build all 4 bodies × 10 non-empty bags reusing the exact recorded UV origins!
            for (int bi = 0; bi < 4; bi++) {
                var body = (AnimePersonBody)bi;
                for (int bagIdx = 1; bagIdx < AnimeOutfitCatalog.Bags.Length; bagIdx++) {
                    string bagId = AnimeOutfitCatalog.Bags[bagIdx];
                    string fam = BagFamilyKey(bagId);
                    var scratch = new GameObject($"BagMesh_{body}_{bagId}");
                    try {
                        var b = new TurnaroundPassenger(scratch.transform, ToStudyBody(body), canonicalOutfit, bagId, 0);
                        b.ConfigureRuntime(bagAtlasSize, bagTexScale, 0.24f, bagPad, omitHair: true, neutralBags: true, resMult: bagResMult);
                        b.replayOrigins = familyOrigins[fam];
                        b.replayCursor = 0;
                        b.BuildCoreBonesOnly();
                        b.SetCanonicalBagShell();
                        b.part = Part.Torso;
                        b.headStart = -1;
                        b.DayBag();

                        var rawMesh = new Mesh { name = $"anime-bag-{AnimeHairCatalog.BodyKey(body)}-{bagId}" };
                        b.body = rawMesh;
                        b.neutral = b.bones.ConvertAll(t => t.localPosition).ToArray();
                        rawMesh.indexFormat = UnityEngine.Rendering.IndexFormat.UInt32;
                        b.PublishMesh(rawMesh);

                        var remapped = RemapToRuntimeSkeleton(rawMesh, b.bones.ToArray(), bodyBindposes[bi], b.hipHeight);
                        remapped.name = rawMesh.name;
                        UnityEngine.Object.DestroyImmediate(rawMesh);

                        bagAssets.Add(new AnimeBagMeshAsset {
                            body = body,
                            bagId = bagId,
                            mesh = remapped,
                        });
                    } finally {
                        UnityEngine.Object.DestroyImmediate(scratch);
                    }
                }
            }

            var tex = new Texture2D(bagAtlasPx, bagAtlasPx, TextureFormat.RGBA32, mipChain: true, linear: true) {
                name = "AnimeBagAtlas",
                anisoLevel = 4,
                filterMode = FilterMode.Trilinear,
            };
            tex.SetPixels32(sharedPaint);
            tex.Apply(true, false);
            return tex;
        }

        static string BagFamilyKey(string bagId) {
            if (bagId == "daypack" || bagId == "hiking") return "hiking";
            if (bagId.StartsWith("shoulder", StringComparison.Ordinal)) return "shoulder";
            if (bagId.StartsWith("crossbody", StringComparison.Ordinal)) return "crossbody";
            return "handbag";
        }

        // Optional origin recording / replay so all 40 bag meshes share ONE packed neutral atlas.
        List<Vector2Int> recordedOrigins;
        List<Vector2Int> replayOrigins;
        int replayCursor;

        void BuildCoreBonesOnly() {
            Joint("Hips", null, 157, 335);
            Joint("Chest", "Hips", 157, 278);
            region = Region.Head;
            Joint("Head", "Chest", 157, 166);
            Joint("Fringe", "Head", 157, 89, 29);
            Joint("Lengths", "Head", 157, 122, -29);
            Joint("Ends", "Lengths", 157, 177, -53);
            for (int i = 0; i < Locks; i++) {
                float x = 157 + (i - 3) * 16;
                Joint("Lock" + i, "Lengths", x, 143, -49);
                Joint("Tip" + i, "Lock" + i, x, 189, -61);
            }
            region = Region.Body;
            Joint("Ribbon", "Chest", 157, 186, 42);
            foreach (int s in new[] { -1, 1 }) {
                string key = s == 1 ? "Left" : "Right";
                region = Region.Body;
                Joint(key + "Thigh", "Hips", 157 + s * 27, 338);
                Joint(key + "Leg", key + "Thigh", 157 + s * 39, 522);
                Joint(key + "Foot", key + "Leg", 157 + s * 49, 747 - .08f * Scale / Pixel);
                region = Region.Arm;
                Joint(key + "Arm", "Chest", 157 + s * 47, 195);
                Joint(key + "Forearm", key + "Arm", 157 + s * 82, 296, -3);
                Joint(key + "Wrist", key + "Forearm", s > 0 ? 270 : 36, 365, 8);
            }
            region = Region.Body;
        }

        void SetCanonicalBagShell() {
            float end = DayHem;
            float radius = man ? 68 : child ? 60 : 57;
            float waist = 57;
            shellPoint = (u, v) => {
                float a = u * PI * 2, y = Lerp(172, end, v), x = Sin(a), z = Cos(a);
                float neck = SmoothStep(0, 1, InverseLerp(172, 197, y));
                float taper = SmoothStep(0, 1, InverseLerp(211, 285, y));
                float hem = InverseLerp(287, end, y);
                float width = Lerp(21, Lerp(radius, waist, taper), neck) + hem * 8;
                float depth = Lerp(21, Lerp(44, 42, taper), neck) + hem * 9;
                return new Vector3(157 + x * width, y, z * depth + neck * (1 - taper) * 3);
            };
        }

        /// <summary>
        /// Collapse any <see cref="TurnaroundPassenger"/> study skeleton's bone weights cleanly
        /// onto the canonical articulated runtime skeleton and bindposes.
        /// </summary>
        static Mesh RemapToRuntimeSkeleton(
            Mesh source, Transform[] sourceBones, Matrix4x4[] runtimeBindposes, float hipHeightMetres,
            TurnaroundPassenger outfit = null) {
            var names = AnimePeopleCatalogue.RuntimeBoneNames;
            var runtimeIndex = new Dictionary<string, int>(names.Length, StringComparer.Ordinal);
            for (int i = 0; i < names.Length; i++) runtimeIndex[names[i]] = i;

            int Idx(string n) => runtimeIndex[n];
            int hips = Idx("Hips"), chest = Idx("Chest"), head = Idx("Head");
            int fringe = Idx("Fringe"), hairBack = Idx("HairBack");
            int lThigh = Idx("LeftThigh"), lLeg = Idx("LeftLeg"), lFoot = Idx("LeftFoot");
            int rThigh = Idx("RightThigh"), rLeg = Idx("RightLeg"), rFoot = Idx("RightFoot");
            int lArm = Idx("LeftArm"), lFore = Idx("LeftForearm"), lWrist = Idx("LeftWrist"), lCarry = Idx("LeftCarry");
            int rArm = Idx("RightArm"), rFore = Idx("RightForearm"), rWrist = Idx("RightWrist"), rCarry = Idx("RightCarry");
            int satchel = Idx("Satchel"), skirtFront = Idx("SkirtFront"), skirtBack = Idx("SkirtBack");

            // Pre-resolve every source bone into 1 or 2 runtime bone targets.
            var mapA = new int[sourceBones.Length];
            var mapB = new int[sourceBones.Length];
            var splitB = new float[sourceBones.Length];
            var isCloth = new bool[sourceBones.Length];

            for (int i = 0; i < sourceBones.Length; i++) {
                string name = sourceBones[i].name;
                mapB[i] = -1;
                splitB[i] = 0f;
                if (runtimeIndex.TryGetValue(name, out int direct)) {
                    mapA[i] = direct;
                } else if (name.StartsWith("Lock", StringComparison.Ordinal) ||
                           name.StartsWith("Tip", StringComparison.Ordinal) ||
                           name == "Lengths" || name == "Ends") {
                    mapA[i] = hairBack;
                } else if (name == "Ribbon") {
                    mapA[i] = chest;
                } else if (name == "LeftKneecap" || name == "LeftUpperFold" || name == "LeftLowerFold") {
                    mapA[i] = lThigh;
                    mapB[i] = lLeg;
                    splitB[i] = name == "LeftLowerFold" ? 0.65f : name == "LeftUpperFold" ? 0.35f : 0.5f;
                } else if (name == "RightKneecap" || name == "RightUpperFold" || name == "RightLowerFold") {
                    mapA[i] = rThigh;
                    mapB[i] = rLeg;
                    splitB[i] = name == "RightLowerFold" ? 0.65f : name == "RightUpperFold" ? 0.35f : 0.5f;
                } else if (name == "LeftLap") {
                    mapA[i] = lThigh;
                } else if (name == "RightLap") {
                    mapA[i] = rThigh;
                } else if (name.StartsWith("Left", StringComparison.Ordinal)) {
                    mapA[i] = lWrist;
                } else if (name.StartsWith("Right", StringComparison.Ordinal)) {
                    mapA[i] = rWrist;
                } else if (name.StartsWith("Cloth", StringComparison.Ordinal) ||
                           name.StartsWith("Pleat", StringComparison.Ordinal) ||
                           name.StartsWith("Hem", StringComparison.Ordinal)) {
                    mapA[i] = skirtFront;
                    isCloth[i] = true;
                } else {
                    mapA[i] = hips;
                }
            }

            var verts = source.vertices;
            var norms = source.normals;
            var uv0 = new List<Vector2>();
            var uv1 = new List<Vector2>();
            source.GetUVs(0, uv0);
            source.GetUVs(1, uv1);
            var srcWeights = source.boneWeights;
            var dstWeights = new BoneWeight[verts.Length];
            var accum = new float[names.Length];

            for (int v = 0; v < verts.Length; v++) {
                Array.Clear(accum, 0, accum.Length);
                var sw = srcWeights[v];
                var vp = verts[v];

                void AddWeight(int srcIdx, float w) {
                    if (w <= 1e-6f || (uint)srcIdx >= (uint)sourceBones.Length) return;
                    if (isCloth[srcIdx]) {
                        // Front half follows SkirtFront, back half follows SkirtBack, with smooth hip anchor near waist.
                        float drop = Clamp01((hipHeightMetres - vp.y) / Max(0.20f, hipHeightMetres * 0.45f));
                        accum[hips] += w * (1f - drop);
                        float front = outfit != null && outfit.skirtRows > 0
                            ? SmoothStep(0, 1, InverseLerp(-.095f, .095f, vp.z))
                            : vp.z >= 0f ? 1f : 0f;
                        accum[skirtFront] += w * drop * front;
                        accum[skirtBack] += w * drop * (1 - front);
                        return;
                    }
                    if (mapB[srcIdx] >= 0) {
                        accum[mapA[srcIdx]] += w * (1f - splitB[srcIdx]);
                        accum[mapB[srcIdx]] += w * splitB[srcIdx];
                    } else {
                        accum[mapA[srcIdx]] += w;
                    }
                }

                AddWeight(sw.boneIndex0, sw.weight0);
                AddWeight(sw.boneIndex1, sw.weight1);
                AddWeight(sw.boneIndex2, sw.weight2);
                AddWeight(sw.boneIndex3, sw.weight3);

                // Pick top 4 descending weights and renormalize to 1.0.
                int i0 = 0, i1 = 0, i2 = 0, i3 = 0;
                float w0 = 0, w1 = 0, w2 = 0, w3 = 0;
                for (int b = 0; b < accum.Length; b++) {
                    float w = accum[b];
                    if (w <= 1e-6f) continue;
                    if (w > w0) { w3 = w2; i3 = i2; w2 = w1; i2 = i1; w1 = w0; i1 = i0; w0 = w; i0 = b; }
                    else if (w > w1) { w3 = w2; i3 = i2; w2 = w1; i2 = i1; w1 = w; i1 = b; }
                    else if (w > w2) { w3 = w2; i3 = i2; w2 = w; i2 = b; }
                    else if (w > w3) { w3 = w; i3 = b; }
                }
                float sum = w0 + w1 + w2 + w3;
                if (sum <= 1e-6f) { i0 = hips; w0 = 1f; sum = 1f; }
                dstWeights[v] = new BoneWeight {
                    boneIndex0 = i0, weight0 = w0 / sum,
                    boneIndex1 = i1, weight1 = w1 / sum,
                    boneIndex2 = i2, weight2 = w2 / sum,
                    boneIndex3 = i3, weight3 = w3 / sum,
                };
            }

            var compact = new Mesh {
                indexFormat = verts.Length > 65000
                    ? UnityEngine.Rendering.IndexFormat.UInt32
                    : UnityEngine.Rendering.IndexFormat.UInt16,
            };
            compact.SetVertices(verts);
            compact.SetNormals(norms);
            compact.SetUVs(0, uv0);
            if (uv1.Count == verts.Length) compact.SetUVs(1, uv1);
            compact.SetTriangles(source.triangles, 0);
            compact.boneWeights = dstWeights;
            compact.bindposes = (Matrix4x4[])runtimeBindposes.Clone();
            compact.RecalculateBounds();
            outfit?.BakeSkirtDrape(compact);
            compact.Optimize();
            return compact;
        }
    }
}

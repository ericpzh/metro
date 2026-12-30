using System;
using System.Collections.Generic;
using Metro.Build;
using UnityEngine;

namespace Metro.View {
    /// <summary>
    /// Shared articulated runtime rig and baked legacy clips for one anime body archetype
    /// (<see cref="AnimePersonBody.Woman"/>, <see cref="AnimePersonBody.Man"/>,
    /// <see cref="AnimePersonBody.Boy"/>, or <see cref="AnimePersonBody.Girl"/>).
    /// </summary>
    [Serializable]
    public sealed class AnimeBodyRigAsset {
        public AnimePersonBody body;
        public GameObject rigPrefab;
        public string[] boneNames = Array.Empty<string>();
        public AnimationClip[] clips = Array.Empty<AnimationClip>();
        public string[] clipNames = Array.Empty<string>();
        public float[] clipDurations = Array.Empty<float>();
        public PassengerWalkProfileSpec[] walkProfiles = Array.Empty<PassengerWalkProfileSpec>();
        public float baseHeightMetres = 1.644f;
        public float eyeHeightMetres = 1.51f;

        Dictionary<string, AnimationClip> clipIndex;

        public void Invalidate() => clipIndex = null;

        public AnimationClip Clip(string name) {
            if (string.IsNullOrEmpty(name)) return null;
            if (clipIndex == null) {
                clipIndex = new Dictionary<string, AnimationClip>(StringComparer.Ordinal);
                if (clips != null && clipNames != null) {
                    int n = Math.Min(clips.Length, clipNames.Length);
                    for (int i = 0; i < n; i++) {
                        if (clips[i] != null && !string.IsNullOrEmpty(clipNames[i])) {
                            clipIndex[clipNames[i]] = clips[i];
                        }
                    }
                }
            }
            return clipIndex.TryGetValue(name, out var clip) ? clip : null;
        }
    }

    /// <summary>One modular hairstyle mesh (and optional per-cut ink-line atlas) bound to a body archetype's articulated skeleton.</summary>
    [Serializable]
    public sealed class AnimeHairMeshAsset {
        public AnimePersonBody body;
        public int cutIndex;
        public bool hatCompressed;
        public Mesh mesh;
        public Texture2D atlas;
    }

    /// <summary>One modular Daywear bag mesh bound to a body archetype's articulated skeleton.</summary>
    [Serializable]
    public sealed class AnimeBagMeshAsset {
        public AnimePersonBody body;
        public string bagId = "";
        public Mesh mesh;
    }

    /// <summary>One modular passenger body+outfit mesh and atlas (hair strands and Daywear bags are separate).</summary>
    [Serializable]
    public sealed class AnimeOutfitAsset {
        public AnimePersonBody body;
        public string outfitId = "";
        public Mesh mesh;
        public Texture2D atlas;
    }

    /// <summary>One city/role staff uniform body mesh and atlas (Man or Woman; hair is separate).</summary>
    [Serializable]
    public sealed class AnimeStaffUniformAsset {
        public AnimePersonBody body;
        public StaffRole role;
        public Mesh mesh;
        public Texture2D atlas;
    }

    /// <summary>Counts and validation issues from <see cref="AnimePeopleCatalogue.Verify"/>.</summary>
    public struct AnimePeopleCatalogueReport {
        public int Bodies;
        public int Hairs;
        public int Bags;
        public int Outfits;
        public int ClipsPerBody;
        public string[] Problems;
        public bool Ok => Problems == null || Problems.Length == 0;
        public override string ToString() =>
            $"AnimePeopleCatalogue bodies={Bodies}, outfits={Outfits}, hairs={Hairs}, bags={Bags}, clips={ClipsPerBody}" +
            (Ok ? "" : $", {Problems.Length} problems");
    }

    /// <summary>
    /// Modular runtime catalogue for the procedural <c>anime-passengers</c> character series.
    /// Contains zero third-party or review-only assets and can ship in public and local builds alike.
    /// </summary>
    [CreateAssetMenu(menuName = "Metro/Anime People Catalogue", fileName = "AnimePeopleCatalogue")]
    public sealed class AnimePeopleCatalogue : ScriptableObject {
        public const string ShaderName = "Metro/Station Anime Person";
        public const string ResourcePath = "AnimePeople/AnimePeopleCatalogue";
        public const string StaffPackResourcePrefix = "AnimePeople/Staff/";
        public const string AssetPath = "Assets/StationDesigner/Resources/AnimePeople/AnimePeopleCatalogue.asset";
        public const string ResourceRoot = "Assets/StationDesigner/Resources/AnimePeople";

        /// <summary>Canonical articulated runtime skeleton shared by all anime bodies, outfits, hairs and bags.</summary>
        public const int ClipBoneCount = 22;
        public static readonly string[] RuntimeBoneNames = {
            "Hips", "Chest", "Head", "Fringe", "HairBack",
            "LeftThigh", "LeftLeg", "LeftFoot",
            "RightThigh", "RightLeg", "RightFoot",
            "LeftArm", "LeftForearm", "LeftWrist", "LeftCarry",
            "RightArm", "RightForearm", "RightWrist", "RightCarry",
            "Satchel", "SkirtFront", "SkirtBack",
            "LeftThumb", "LeftThumbEnd", "LeftIndex", "LeftIndexMid", "LeftIndexEnd",
            "LeftMiddle", "LeftMiddleMid", "LeftMiddleEnd", "LeftRing", "LeftRingMid", "LeftRingEnd",
            "LeftLittle", "LeftLittleMid", "LeftLittleEnd",
            "RightThumb", "RightThumbEnd", "RightIndex", "RightIndexMid", "RightIndexEnd",
            "RightMiddle", "RightMiddleMid", "RightMiddleEnd", "RightRing", "RightRingMid", "RightRingEnd",
            "RightLittle", "RightLittleMid", "RightLittleEnd",
        };

        public int schemaVersion = 1;
        public string rights = "ORIGINAL_PROCEDURAL";
        public AnimeBodyRigAsset[] bodies = Array.Empty<AnimeBodyRigAsset>();
        public Texture2D hairRamp;
        public Texture2D bagAtlas;
        public AnimeHairMeshAsset[] hairs = Array.Empty<AnimeHairMeshAsset>();
        public AnimeBagMeshAsset[] bags = Array.Empty<AnimeBagMeshAsset>();
        public AnimeOutfitAsset[] outfits = Array.Empty<AnimeOutfitAsset>();

        Dictionary<AnimePersonBody, AnimeBodyRigAsset> bodyMap;
        Dictionary<(AnimePersonBody, int, bool), Mesh> hairMap;
        Dictionary<(AnimePersonBody, int), Texture2D> hairAtlasMap;
        Dictionary<(AnimePersonBody, string), Mesh> bagMap;
        Dictionary<(AnimePersonBody, string), AnimeOutfitAsset> outfitMap;
        Dictionary<string, AnimeStaffCityPack> staffPacks;
        AnimeLodPackLoader lodLoader;

        void OnEnable() => Invalidate();

        public void Invalidate() {
            bodyMap = null;
            hairMap = null;
            hairAtlasMap = null;
            bagMap = null;
            outfitMap = null;
            staffPacks = null;
            lodLoader?.ReleaseAll();
            lodLoader = null;
            if (bodies != null) {
                for (int i = 0; i < bodies.Length; i++) bodies[i]?.Invalidate();
            }
        }

        void OnDisable() {
            lodLoader?.ReleaseAll();
            lodLoader = null;
        }

        AnimeLodPackLoader EnsureLodLoader() => lodLoader ??= new AnimeLodPackLoader();

        /// <summary>Release cached runtime LOD meshes not needed for <paramref name="activeTier"/>.</summary>
        public void ReleaseUnusedLodTiers(ModelDetailTier activeTier) {
            lodLoader?.ReleaseUnusedTiers(activeTier);
        }

        /// <summary>Destroy all cached runtime LOD meshes across Balanced and Low tiers.</summary>
        public void ReleaseAllLodTiers() {
            lodLoader?.ReleaseAll();
        }

        void EnsureIndex() {
            if (bodyMap != null) return;
            bodyMap = new Dictionary<AnimePersonBody, AnimeBodyRigAsset>(4);
            if (bodies != null) {
                for (int i = 0; i < bodies.Length; i++) {
                    var b = bodies[i];
                    if (b != null) bodyMap[b.body] = b;
                }
            }
            hairMap = new Dictionary<(AnimePersonBody, int, bool), Mesh>(hairs != null ? hairs.Length : 0);
            hairAtlasMap = new Dictionary<(AnimePersonBody, int), Texture2D>(hairs != null ? hairs.Length / 2 : 0);
            if (hairs != null) {
                for (int i = 0; i < hairs.Length; i++) {
                    var h = hairs[i];
                    if (h != null && h.mesh != null) {
                        hairMap[(h.body, h.cutIndex, h.hatCompressed)] = h.mesh;
                        if (h.atlas != null) hairAtlasMap[(h.body, h.cutIndex)] = h.atlas;
                    }
                }
            }
            bagMap = new Dictionary<(AnimePersonBody, string), Mesh>(bags != null ? bags.Length : 0);
            if (bags != null) {
                for (int i = 0; i < bags.Length; i++) {
                    var g = bags[i];
                    if (g != null && g.mesh != null && !string.IsNullOrEmpty(g.bagId)) bagMap[(g.body, g.bagId)] = g.mesh;
                }
            }
            outfitMap = new Dictionary<(AnimePersonBody, string), AnimeOutfitAsset>(outfits != null ? outfits.Length : 0);
            if (outfits != null) {
                for (int i = 0; i < outfits.Length; i++) {
                    var o = outfits[i];
                    if (o != null && o.mesh != null && !string.IsNullOrEmpty(o.outfitId)) outfitMap[(o.body, o.outfitId)] = o;
                }
            }
        }

        public bool TryGetBody(AnimePersonBody body, out AnimeBodyRigAsset asset) {
            EnsureIndex();
            return bodyMap.TryGetValue(body, out asset) && asset != null && asset.rigPrefab != null;
        }

        public bool TryGetHair(AnimePersonBody body, int cutIndex, bool hatCompressed, out Mesh mesh) {
            EnsureIndex();
            if (hairMap.TryGetValue((body, cutIndex, hatCompressed), out mesh) && mesh != null) return true;
            if (hatCompressed && hairMap.TryGetValue((body, cutIndex, false), out mesh) && mesh != null) return true;
            return false;
        }

        public bool TryGetHairAtlas(AnimePersonBody body, int cutIndex, out Texture2D atlas) {
            EnsureIndex();
            if (hairAtlasMap.TryGetValue((body, cutIndex), out atlas) && atlas != null) return true;
            atlas = hairRamp;
            return atlas != null;
        }

        public bool TryGetBag(AnimePersonBody body, string bagId, out Mesh mesh) {
            mesh = null;
            if (string.IsNullOrEmpty(bagId) || bagId == "none") return false;
            EnsureIndex();
            return bagMap.TryGetValue((body, bagId), out mesh) && mesh != null;
        }

        public bool TryGetOutfit(AnimePersonBody body, string outfitId, out AnimeOutfitAsset asset) {
            asset = null;
            if (string.IsNullOrEmpty(outfitId)) return false;
            EnsureIndex();
            return outfitMap.TryGetValue((body, outfitId), out asset) && asset != null && asset.mesh != null;
        }

        public bool TryGetOutfitMesh(AnimePersonBody body, string outfitId, ModelDetailTier tier, out Mesh mesh) {
            mesh = null;
            if (!TryGetOutfit(body, outfitId, out var asset)) return false;
            if (!ModelDetailTiers.IsHigh(tier) && EnsureLodLoader().TryGetOutfitMesh(body, outfitId, tier, asset.mesh, out var lodMesh)) {
                mesh = lodMesh;
                return true;
            }
            mesh = asset.mesh;
            return true;
        }

        public bool TryGetHairMesh(AnimePersonBody body, int cutIndex, bool hatCompressed, ModelDetailTier tier, out Mesh mesh) {
            mesh = null;
            if (!TryGetHair(body, cutIndex, hatCompressed, out var highMesh)) return false;
            if (!ModelDetailTiers.IsHigh(tier) && EnsureLodLoader().TryGetHairMesh(body, cutIndex, hatCompressed, tier, highMesh, out var lodMesh)) {
                mesh = lodMesh;
                return true;
            }
            mesh = highMesh;
            return true;
        }

        public bool TryGetBagMesh(AnimePersonBody body, string bagId, ModelDetailTier tier, out Mesh mesh) {
            mesh = null;
            if (!TryGetBag(body, bagId, out var highMesh)) return false;
            if (!ModelDetailTiers.IsHigh(tier) && EnsureLodLoader().TryGetBagMesh(body, bagId, tier, highMesh, out var lodMesh)) {
                mesh = lodMesh;
                return true;
            }
            mesh = highMesh;
            return true;
        }

        public bool TryGetStaffMesh(string city, AnimePersonBody body, StaffRole role, ModelDetailTier tier, out Mesh mesh) {
            mesh = null;
            if (!TryGetStaffUniform(city, body, role, out var asset)) return false;
            if (!ModelDetailTiers.IsHigh(tier) && EnsureLodLoader().TryGetStaffMesh(city, body, role, tier, asset.mesh, out var lodMesh)) {
                mesh = lodMesh;
                return true;
            }
            mesh = asset.mesh;
            return true;
        }

        public AnimeStaffCityPack LoadStaffCityPack(string city) {
            string normalized = StationStaffUniforms.NormalizeCity(city);
            staffPacks ??= new Dictionary<string, AnimeStaffCityPack>(StringComparer.Ordinal);
            if (staffPacks.TryGetValue(normalized, out var cached) && cached != null) return cached;
            var loaded = Resources.Load<AnimeStaffCityPack>(StaffPackResourcePrefix + normalized);
            if (loaded != null) staffPacks[normalized] = loaded;
            return loaded;
        }

        /// <summary>Register an in-memory staff city pack (used by unit tests without disk Resources).</summary>
        public void RegisterStaffCityPack(AnimeStaffCityPack pack) {
            if (pack == null || string.IsNullOrEmpty(pack.city)) return;
            staffPacks ??= new Dictionary<string, AnimeStaffCityPack>(StringComparer.Ordinal);
            staffPacks[StationStaffUniforms.NormalizeCity(pack.city)] = pack;
        }

        public bool TryGetStaffUniform(string city, AnimePersonBody body, StaffRole role, out AnimeStaffUniformAsset asset) {
            asset = null;
            var pack = LoadStaffCityPack(city);
            return pack != null && pack.TryGet(body, role, out asset);
        }

        public PassengerWalkProfileSpec WalkProfile(AnimePersonBody body, int profile) {
            if (TryGetBody(body, out var rig) && rig.walkProfiles != null &&
                profile >= 0 && profile < rig.walkProfiles.Length) {
                return rig.walkProfiles[profile];
            }
            int clamped = profile < 0 ? 0
                : profile >= PassengerAppearance.DefaultWalkProfiles.Length
                    ? PassengerAppearance.DefaultWalkProfiles.Length - 1
                    : profile;
            return PassengerAppearance.DefaultWalkProfiles[clamped];
        }

        public AnimePeopleCatalogueReport Verify() {
            var problems = new List<string>();
            EnsureIndex();
            int minClips = int.MaxValue;
            foreach (AnimePersonBody b in Enum.GetValues(typeof(AnimePersonBody))) {
                if (!TryGetBody(b, out var rig)) {
                    problems.Add($"missing body rig for {b}");
                    minClips = 0;
                    continue;
                }
                int clipCount = rig.clips != null ? rig.clips.Length : 0;
                if (clipCount == 0) problems.Add($"body {b} has no clips");
                if (clipCount < minClips) minClips = clipCount;
                if (rig.boneNames == null || rig.boneNames.Length != RuntimeBoneNames.Length) {
                    problems.Add($"body {b} bone count {(rig.boneNames?.Length ?? 0)} != {RuntimeBoneNames.Length}");
                }
                for (int c = 0; c < AnimeHairCatalog.CutsPerSex; c++) {
                    if (!TryGetHair(b, c, false, out _)) problems.Add($"missing hair {b} cut {c}");
                }
                var eligible = AnimeOutfitCatalog.EligibleFor(b);
                for (int o = 0; o < eligible.Length; o++) {
                    if (!TryGetOutfit(b, eligible[o].Id, out var oa) || oa.atlas == null) {
                        problems.Add($"missing outfit {b}/{eligible[o].Id}");
                    }
                }
            }
            if (hairRamp == null) problems.Add("hairRamp texture is missing");
            if (bagAtlas == null) problems.Add("bagAtlas texture is missing");
            if (minClips == int.MaxValue) minClips = 0;
            return new AnimePeopleCatalogueReport {
                Bodies = bodyMap.Count,
                Hairs = hairMap.Count,
                Bags = bagMap.Count,
                Outfits = outfitMap.Count,
                ClipsPerBody = minClips,
                Problems = problems.ToArray(),
            };
        }
    }

    /// <summary>
    /// Process-wide resolver for <see cref="AnimePeopleCatalogue"/>.
    /// Automatically loads <c>Resources/AnimePeople/AnimePeopleCatalogue.asset</c> when present
    /// unless overridden or disabled by a test.
    /// </summary>
    public static class AnimePeopleCatalogueAnchor {
        static AnimePeopleCatalogue injected;
        static AnimePeopleCatalogue resourceCached;
        static bool resourceAttempted;
        static bool disabled;

        public static bool Disabled {
            get => disabled;
            set => disabled = value;
        }

        public static void Inject(AnimePeopleCatalogue catalogue) {
            injected = catalogue;
            disabled = false;
        }

        public static void ClearInjection() {
            injected = null;
            disabled = false;
        }

        public static void ReleaseLoaded() {
            resourceCached = null;
            resourceAttempted = false;
        }

        public static AnimePeopleCatalogue Resolve() {
            if (disabled) return null;
            if (injected != null) return injected;
            if (!resourceAttempted) {
                resourceAttempted = true;
                resourceCached = Resources.Load<AnimePeopleCatalogue>(AnimePeopleCatalogue.ResourcePath);
            }
            return resourceCached;
        }
    }
}

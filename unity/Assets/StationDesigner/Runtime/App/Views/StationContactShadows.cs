using System;
using System.Collections.Generic;
using System.Runtime.CompilerServices;
using Metro.Build;
using Metro.Sim;
using Metro.View;
using UnityEngine;
using UnityEngine.Rendering;

namespace Metro.App.Views {
    /// <summary>
    /// Shared procedural assets for light-source-aware floor contact shadows (`render/materials.ts` &
    /// `ModuleSystem.ts` / `CrowdSystem.ts`): a 1.24 m unit XZ quad, a crisp 64×64 feathered
    /// rectangular contact AO texture, a 64×64 directional penumbra cast texture, and a 64×64
    /// radial gradient texture for passengers.
    /// </summary>
    public static class StationContactShadowAssets {
        public const float BaseQuadSize = 1.24f;
        public const float BlobOpacity = .94f;
        public const float CastOpacity = .88f;
        public const float EquipmentLiftZ = 1.012f;
        public const float CastLiftZ = 1.010f;
        public const float PassengerLiftY = .03f;
        public const string ContactShadowShaderResource = "StationContactShadow";
        public const string ContactShadowShaderName = "Metro/Station Contact Shadow";

        static readonly int LightResponseId = Shader.PropertyToID("_LightResponse");
        static readonly Color ContactShadowTint = new Color(.015f, .022f, .035f, BlobOpacity);
        static readonly Color CastShadowTint = new Color(.015f, .022f, .035f, CastOpacity);
        static readonly Vector4 ContactLightResponse = new Vector4(.42f, .52f, 0f, 1f);
        static readonly Vector4 CastLightResponse = new Vector4(.06f, .14f, 1f, 1f);

        static Mesh quadMesh;
        static Texture2D equipmentTexture;
        static Texture2D castTexture;
        static Texture2D passengerTexture;

        public static Mesh QuadMesh() {
            if (quadMesh != null) return quadMesh;
            float h = BaseQuadSize * .5f;
            var mesh = new Mesh { name = "contact shadow quad" };
            mesh.vertices = new[] {
                new Vector3(-h, 0f, -h), new Vector3(h, 0f, -h),
                new Vector3(h, 0f, h), new Vector3(-h, 0f, h),
            };
            mesh.uv = new[] {
                new Vector2(0f, 0f), new Vector2(1f, 0f),
                new Vector2(1f, 1f), new Vector2(0f, 1f),
            };
            mesh.normals = new[] { Vector3.up, Vector3.up, Vector3.up, Vector3.up };
            mesh.triangles = new[] { 0, 2, 1, 0, 3, 2 };
            mesh.RecalculateBounds();
            mesh.hideFlags = HideFlags.HideAndDontSave;
            quadMesh = mesh;
            return quadMesh;
        }

        /// <summary>Feathered 64×64 rectangular contact AO footprint calibrated for Linear blending.</summary>
        public static Texture2D EquipmentTexture() {
            if (equipmentTexture != null) return equipmentTexture;
            var tex = new Texture2D(64, 64, TextureFormat.RGBA32, false) {
                name = "contact-shadow-equipment",
                wrapMode = TextureWrapMode.Clamp,
                filterMode = FilterMode.Bilinear,
                hideFlags = HideFlags.HideAndDontSave,
            };
            var pixels = new Color32[64 * 64];
            for (int y = 0; y < 64; y++) {
                for (int x = 0; x < 64; x++) {
                    float edge = Mathf.Min(Mathf.Min(x, y), Mathf.Min(63 - x, 63 - y)) / 10f;
                    float alpha = Mathf.Clamp01(edge);
                    byte a = (byte)Mathf.RoundToInt(174f * alpha * alpha * (3f - 2f * alpha));
                    pixels[y * 64 + x] = new Color32(0, 0, 0, a);
                }
            }
            tex.SetPixels32(pixels);
            tex.Apply(false, false);
            equipmentTexture = tex;
            return equipmentTexture;
        }

        /// <summary>
        /// Directional 64×64 cast shadow penumbra along +V (local +Z, pointing away from light):
        /// crisp lateral edges near the object base that soften and fade smoothly toward the tip.
        /// </summary>
        public static Texture2D DirectionalCastTexture() {
            if (castTexture != null) return castTexture;
            var tex = new Texture2D(64, 64, TextureFormat.RGBA32, false) {
                name = "contact-shadow-directional-cast",
                wrapMode = TextureWrapMode.Clamp,
                filterMode = FilterMode.Bilinear,
                hideFlags = HideFlags.HideAndDontSave,
            };
            var pixels = new Color32[64 * 64];
            for (int y = 0; y < 64; y++) {
                float v = (y + .5f) / 64f;
                float enterT = Mathf.Clamp01(v / .18f);
                float enter = enterT * enterT * (3f - 2f * enterT);
                float tailT = Mathf.Clamp01((v - .14f) / .86f);
                float tailSmooth = 1f - tailT * tailT * (3f - 2f * tailT);
                float along = enter * Mathf.Pow(Mathf.Max(0f, tailSmooth), 1.45f);
                float edgeWidth = Mathf.Lerp(.14f, .32f, v);
                for (int x = 0; x < 64; x++) {
                    float u = (x + .5f) / 64f;
                    float sideDist = Mathf.Min(u, 1f - u);
                    float sideT = Mathf.Clamp01(sideDist / edgeWidth);
                    float across = sideT * sideT * (3f - 2f * sideT);
                    byte a = (byte)Mathf.RoundToInt(132f * along * across);
                    pixels[y * 64 + x] = new Color32(0, 0, 0, a);
                }
            }
            tex.SetPixels32(pixels);
            tex.Apply(false, false);
            castTexture = tex;
            return castTexture;
        }

        /// <summary>Soft 64×64 radial gradient blob for passengers (`render/materials.ts:contactShadowTexture`).</summary>
        public static Texture2D PassengerTexture() {
            if (passengerTexture != null) return passengerTexture;
            var tex = new Texture2D(64, 64, TextureFormat.RGBA32, false) {
                name = "contact-shadow-passenger",
                wrapMode = TextureWrapMode.Clamp,
                filterMode = FilterMode.Bilinear,
                hideFlags = HideFlags.HideAndDontSave,
            };
            var pixels = new Color32[64 * 64];
            for (int y = 0; y < 64; y++) {
                for (int x = 0; x < 64; x++) {
                    float dx = x + .5f - 32f;
                    float dy = y + .5f - 32f;
                    float dist = Mathf.Sqrt(dx * dx + dy * dy);
                    float t = Mathf.Clamp01((dist - 2f) / 28f);
                    float alpha = t <= .6f
                        ? Mathf.Lerp(.68f, .28f, t / .6f)
                        : Mathf.Lerp(.28f, 0f, (t - .6f) / .4f);
                    pixels[y * 64 + x] = new Color32(0, 0, 0, (byte)Mathf.RoundToInt(alpha * 255f));
                }
            }
            tex.SetPixels32(pixels);
            tex.Apply(false, false);
            passengerTexture = tex;
            return passengerTexture;
        }

        public static Shader FindContactShadowShader() =>
            Resources.Load<Shader>(ContactShadowShaderResource)
            ?? Shader.Find(ContactShadowShaderName);

        public static Material CreateMaterial(Texture2D texture, string name) =>
            CreateMaterial(texture, name, isCastPass: false);

        public static Material CreateMaterial(Texture2D texture, string name, bool isCastPass) {
            var lightAwareShader = FindContactShadowShader();
            var shader = lightAwareShader
                ?? Shader.Find("Metro/Station Section Unlit")
                ?? Shader.Find("Universal Render Pipeline/Unlit")
                ?? Shader.Find("Unlit/Transparent");
            if (shader == null) return null;
            var material = new Material(shader) {
                name = name ?? (isCastPass ? "contact-shadow-cast" : "contact-shadow"),
                enableInstancing = true,
                renderQueue = (int)RenderQueue.Transparent + (isCastPass ? 1 : 2),
            };
            bool isLightAware = ReferenceEquals(shader, lightAwareShader) && lightAwareShader != null;
            var tint = isLightAware
                ? (isCastPass ? CastShadowTint : ContactShadowTint)
                : new Color(1f, 1f, 1f, isCastPass ? CastOpacity : BlobOpacity);
            if (material.HasProperty("_BaseColor")) material.SetColor("_BaseColor", tint);
            if (material.HasProperty("_Color")) material.color = tint;
            if (material.HasProperty("_BaseMap")) material.SetTexture("_BaseMap", texture);
            if (material.HasProperty("_MainTex")) material.SetTexture("_MainTex", texture);
            material.mainTexture = texture;
            if (material.HasProperty(LightResponseId)) {
                material.SetVector(LightResponseId, isCastPass ? CastLightResponse : ContactLightResponse);
            }
            if (material.HasProperty("_Surface")) material.SetFloat("_Surface", 1f);
            if (material.HasProperty("_Blend")) material.SetFloat("_Blend", 0f);
            if (material.HasProperty("_SrcBlend")) material.SetFloat("_SrcBlend", (float)BlendMode.SrcAlpha);
            if (material.HasProperty("_DstBlend")) material.SetFloat("_DstBlend", (float)BlendMode.OneMinusSrcAlpha);
            if (material.HasProperty("_ZWrite")) material.SetFloat("_ZWrite", 0f);
            material.EnableKeyword("_SURFACE_TYPE_TRANSPARENT");
            return material;
        }
    }

    /// <summary>Evaluated local lighting vector and illumination level for one floor-standing shadow.</summary>
    public readonly struct StationContactShadowLightSample {
        /// <summary>Unit horizontal shadow-cast direction in document XY (points away from dominant light).</summary>
        public readonly Vector2 CastDirection;
        /// <summary>Horizontal cast length per metre of effective object height.</summary>
        public readonly float Slope;
        /// <summary>Directional contrast in [0, 1] (0 = symmetric/ambient only, 1 = strong single-sided light).</summary>
        public readonly float DirectionalStrength;
        /// <summary>Local illumination in [0, 1] from sun and/or indoor fixtures.</summary>
        public readonly float Illumination;
        /// <summary>True when below grade or sheltered under a solid ceiling/roof.</summary>
        public readonly bool Covered;

        public StationContactShadowLightSample(
            Vector2 castDirection, float slope, float directionalStrength, float illumination, bool covered) {
            CastDirection = castDirection;
            Slope = slope;
            DirectionalStrength = directionalStrength;
            Illumination = illumination;
            Covered = covered;
        }
    }

    /// <summary>
    /// Spatial index of active scene light sources (directional daylight sun, ceiling <c>light</c>
    /// diffusers, illuminated <c>sign</c> lightboxes, and overhead ceiling/roof coverage) queried
    /// during shadow build time so equipment shadows align with real light sources.
    /// </summary>
    public sealed class StationContactShadowLightField {
        public const float LampReach = 7f;
        public const float SignReach = 4.8f;
        public const float MaxHorizontalSlope = 1.35f;
        const int CellBucketSize = 16;

        readonly struct LocalEmitter {
            public readonly float X;
            public readonly float Y;
            public readonly float Z;
            public readonly float Reach;
            public readonly float Strength;
            public LocalEmitter(float x, float y, float z, float reach, float strength) {
                X = x; Y = y; Z = z; Reach = reach; Strength = strength;
            }
        }

        readonly struct SpatialKey : IEquatable<SpatialKey> {
            public readonly int Band;
            public readonly int Bx;
            public readonly int By;
            public SpatialKey(int band, int bx, int by) { Band = band; Bx = bx; By = by; }
            public bool Equals(SpatialKey other) => Band == other.Band && Bx == other.Bx && By == other.By;
            public override bool Equals(object obj) => obj is SpatialKey other && Equals(other);
            public override int GetHashCode() {
                unchecked { return (((Band * 397) ^ Bx) * 397) ^ By; }
            }
        }

        static int BucketCoord(float v) {
            int iv = Mathf.FloorToInt(v);
            return iv >= 0 ? iv / CellBucketSize : (iv - (CellBucketSize - 1)) / CellBucketSize;
        }

        readonly StationIndex index;
        readonly StationLevelGrid grid;
        readonly int storeyHeight;
        readonly Vector2 sunSlopeVec;
        readonly float sunStrength;
        readonly Dictionary<SpatialKey, List<LocalEmitter>> emittersByCell =
            new Dictionary<SpatialKey, List<LocalEmitter>>();
        readonly HashSet<(int Band, int X, int Y)> roofCoveredCells =
            new HashSet<(int Band, int X, int Y)>();

        public Vector2 SunSlopeVector => sunSlopeVec;
        public float SunStrength => sunStrength;

        StationContactShadowLightField(
            StationIndex index,
            Vector3 sunWorldForward,
            float sunIntensity) {
            this.index = index;
            var doc = index?.Document;
            storeyHeight = doc != null && doc.StoreyHeight > 0 ? doc.StoreyHeight : StationLevelGrid.LadderStep;
            grid = doc != null
                ? StationLevelGrid.FromDocument(doc)
                : StationLevelGrid.FromDocument(0, StationLevelGrid.LadderStep);

            // Convert Unity world forward (x, y, z) -> document forward (x, z, y).
            var fwd = sunWorldForward.sqrMagnitude > 1e-6f
                ? sunWorldForward.normalized
                : StationRenderRig.KeyDirection.normalized;
            float docFx = fwd.x;
            float docFy = fwd.z;
            float docFz = fwd.y;
            sunStrength = Mathf.Clamp01(sunIntensity / Mathf.Max(1e-4f, StationRenderRig.KeyIntensity));
            if (docFz < -.08f && sunStrength > 1e-4f) {
                var slope = new Vector2(docFx / -docFz, docFy / -docFz);
                float mag = slope.magnitude;
                if (mag > MaxHorizontalSlope) slope *= MaxHorizontalSlope / mag;
                sunSlopeVec = slope;
            } else {
                sunSlopeVec = Vector2.zero;
            }

            if (index == null) return;
            var lights = index.ModulesOfType("light");
            var signs = index.ModulesOfType("sign");
            var mounts = (lights.Count > 0 || signs.Count > 0) ? StationCeilingMounts.ForIndex(index) : null;

            for (int i = 0; i < lights.Count; i++) {
                var light = lights[i]?.Facts;
                if (light != null && StationFootprints.IsWallLight(light.Type, light.Config)) continue;
                if (light == null) continue;
                var plan = StationFootprints.LightPlan(light.Rotation, light.Config);
                double pox = plan.OffsetX, poy = plan.OffsetY;
                if (light.Axis != 0 && (pox != 0d || poy != 0d)) {
                    StationBlockAxis.RotateLocal(light.Axis / 90.0, pox, poy, out pox, out poy);
                }
                float lx = light.X + .5f + (light.HasRailOffset ? (float)light.RailOffsetX : 0f) + (float)pox;
                float ly = light.Y + .5f + (light.HasRailOffset ? (float)light.RailOffsetY : 0f) + (float)poy;
                float lz = mounts != null
                    ? (float)mounts.Resolve(light, StationCeilingMounts.FallbackFor(light, doc)).Underside - .08f
                    : light.Z + grid.BandHeight(light.ExactZ) - .08f;
                int band = StationModuleLevels.Band(grid, light.Z);
                bool round = light.Config.Text("variant") != "rectangular";
                AddEmitter(band, new LocalEmitter(lx, ly, lz, LampReach, round ? 1f : 1.3f));
            }

            for (int i = 0; i < signs.Count; i++) {
                var rec = signs[i];
                var facts = rec?.Facts;
                if (facts == null) continue;
                var mount = StationSignMounts.Of(rec.Config.Text("mount"));
                bool hung = StationSignMounts.Hung(mount);
                float sz;
                if (hung && mounts != null) {
                    sz = (float)mounts.Resolve(facts, StationCeilingMounts.FallbackFor(facts, doc)).Underside - StationSignMounts.HangDrop;
                } else {
                    sz = (float)(facts.ExactZ + 1d) + 2.2f;
                }
                int band = StationModuleLevels.Band(grid, facts.Z);
                float sx = facts.X + .5f + (facts.HasRailOffset ? (float)facts.RailOffsetX : 0f);
                float sy = facts.Y + .5f + (facts.HasRailOffset ? (float)facts.RailOffsetY : 0f);
                AddEmitter(band, new LocalEmitter(sx, sy, sz, SignReach, .52f));
            }

            var roofs = index.ModulesOfType("roof");
            for (int i = 0; i < roofs.Count; i++) {
                var roof = roofs[i];
                if (roof == null) continue;
                int band = StationModuleLevels.Band(grid, roof.Z);
                var cells = StationFootprints.Footprint(roof);
                if (cells == null) continue;
                for (int c = 0; c < cells.Length; c++) {
                    roofCoveredCells.Add((band, (int)Math.Round(cells[c].X), (int)Math.Round(cells[c].Y)));
                }
            }
        }

        void AddEmitter(int band, LocalEmitter emitter) {
            var key = new SpatialKey(band, BucketCoord(emitter.X), BucketCoord(emitter.Y));
            if (!emittersByCell.TryGetValue(key, out var list)) {
                emittersByCell[key] = list = new List<LocalEmitter>(4);
            }
            list.Add(emitter);
        }

        public static StationContactShadowLightField Build(
            StationIndex index,
            Vector3? sunWorldForwardOverride = null,
            float? sunIntensityOverride = null) {
            Vector3 fwd;
            float intensity;
            if (sunWorldForwardOverride.HasValue || sunIntensityOverride.HasValue) {
                var liveSun = RenderSettings.sun;
                fwd = sunWorldForwardOverride ?? (liveSun != null ? liveSun.transform.forward : StationRenderRig.KeyDirection);
                intensity = sunIntensityOverride ?? (liveSun != null ? liveSun.intensity : StationRenderRig.KeyIntensity);
            } else {
                var liveSun = RenderSettings.sun;
                bool activeSun = liveSun != null && liveSun.enabled && liveSun.gameObject.activeInHierarchy;
                fwd = activeSun ? liveSun.transform.forward : StationRenderRig.KeyDirection;
                intensity = activeSun ? liveSun.intensity : StationRenderRig.KeyIntensity;
            }
            return new StationContactShadowLightField(index, fwd, intensity);
        }

        bool IsCoveredAbove(int band, int cellX, int cellY, int moduleZ) {
            if (roofCoveredCells.Contains((band, cellX, cellY))) return true;
            if (index == null) return false;
            int minZ = moduleZ + 2;
            int maxZ = moduleZ + storeyHeight;
            for (int z = minZ; z <= maxZ; z++) {
                var cell = index.GetCell(cellX, cellY, z);
                if (cell != null && cell.IsSolid) return true;
            }
            return false;
        }

        public StationContactShadowLightSample SampleAt(int moduleZ, float cx, float cy, float floorZ) {
            int band = StationModuleLevels.Band(grid, moduleZ);
            bool underground = moduleZ < 0;
            bool covered = underground || IsCoveredAbove(band, Mathf.FloorToInt(cx), Mathf.FloorToInt(cy), moduleZ);

            float totalWeight = 0f;
            var weightedSlope = Vector2.zero;
            if (emittersByCell.Count > 0) {
                int bx = BucketCoord(cx);
                int by = BucketCoord(cy);
                for (int dyB = -1; dyB <= 1; dyB++) {
                    for (int dxB = -1; dxB <= 1; dxB++) {
                        if (!emittersByCell.TryGetValue(new SpatialKey(band, bx + dxB, by + dyB), out var list)) continue;
                        for (int i = 0; i < list.Count; i++) {
                            var e = list[i];
                            float dx = cx - e.X;
                            float dy = cy - e.Y;
                            float distSq = dx * dx + dy * dy;
                            float reachSq = e.Reach * e.Reach;
                            if (distSq >= reachSq) continue;
                            float t = 1f - distSq / reachSq;
                            float w = e.Strength * t * t * t;
                            float dz = Mathf.Max(1.25f, e.Z - floorZ);
                            var slope = new Vector2(dx / dz, dy / dz);
                            float mag = slope.magnitude;
                            if (mag > MaxHorizontalSlope) slope *= MaxHorizontalSlope / mag;
                            totalWeight += w;
                            weightedSlope += slope * w;
                        }
                    }
                }
            }

            if (underground) {
                float illum = Mathf.Clamp01(totalWeight);
                if (totalWeight <= 1e-4f) {
                    return new StationContactShadowLightSample(Vector2.zero, 0f, 0f, 0f, covered: true);
                }
                var resultant = weightedSlope / Mathf.Max(totalWeight, .35f);
                float slopeMag = resultant.magnitude;
                var dir = slopeMag > 1e-4f ? resultant / slopeMag : Vector2.zero;
                float dirStrength = Mathf.Clamp01(slopeMag / .55f) * Mathf.Clamp01(illum * 1.15f);
                return new StationContactShadowLightSample(dir, slopeMag, dirStrength, illum, covered: true);
            }

            if (covered) {
                // Above-grade covered concourse / canopy platform: combine placed ceiling lights
                // with soft open-side daylight spill.
                float sideSun = .35f * sunStrength;
                var combinedSlope = weightedSlope + sunSlopeVec * sideSun;
                float combinedWeight = totalWeight + sideSun;
                float illum = Mathf.Clamp01(Mathf.Max(.75f * sunStrength, totalWeight));
                if (combinedWeight <= 1e-4f) {
                    return new StationContactShadowLightSample(Vector2.zero, 0f, 0f, illum, covered: true);
                }
                var resultant = combinedSlope / Mathf.Max(combinedWeight, .45f);
                float slopeMag = resultant.magnitude;
                var dir = slopeMag > 1e-4f ? resultant / slopeMag : Vector2.zero;
                float dirStrength = Mathf.Clamp01(slopeMag / .55f) * Mathf.Clamp01(combinedWeight);
                return new StationContactShadowLightSample(dir, slopeMag, dirStrength, illum, covered: true);
            }

            // Open-sky above-grade: dominated by directional sunlight plus any local fixtures.
            var openSlope = sunSlopeVec * sunStrength + weightedSlope * .4f;
            float openWeight = sunStrength + totalWeight * .4f;
            float openIllum = Mathf.Clamp01(Mathf.Max(sunStrength, totalWeight));
            if (openWeight <= 1e-4f) {
                return new StationContactShadowLightSample(Vector2.zero, 0f, 0f, openIllum, covered: false);
            }
            var openResultant = openSlope / Mathf.Max(openWeight, .35f);
            float openSlopeMag = openResultant.magnitude;
            var openDir = openSlopeMag > 1e-4f ? openResultant / openSlopeMag : Vector2.zero;
            float openDirStrength = Mathf.Clamp01(openSlopeMag / .50f) * Mathf.Clamp01(openWeight);
            return new StationContactShadowLightSample(openDir, openSlopeMag, openDirStrength, openIllum, covered: false);
        }
    }

    /// <summary>Result of centralized build-time contact + directional cast shadow calculation.</summary>
    public readonly struct StationContactShadowResult {
        public readonly Matrix4x4 ContactMatrix;
        public readonly StationBox DocumentBox;
        public readonly bool HasCast;
        public readonly Matrix4x4 CastMatrix;
        public readonly StationContactShadowLightSample LightSample;

        public StationContactShadowResult(
            Matrix4x4 contactMatrix,
            StationBox documentBox,
            bool hasCast,
            Matrix4x4 castMatrix,
            StationContactShadowLightSample lightSample) {
            ContactMatrix = contactMatrix;
            DocumentBox = documentBox;
            HasCast = hasCast;
            CastMatrix = castMatrix;
            LightSample = lightSample;
        }
    }

    /// <summary>
    /// Centralized manager for build-time equipment contact-shadow calculation across all models,
    /// variants, sizes, rotations, and city styles (`render/contactShadowManager.ts`).
    /// Captures exact local-space top-down XY projections during model/template build time (before
    /// static compaction/batching merges child meshes) and resolves world-space shadow quads
    /// without arbitrary size cutoffs.
    /// </summary>
    public static class StationContactShadowManager {
        public const float TightPadding = .12f;
        public const float StandardPadding = .35f;
        public const float CompactMaxSpan = 1.1f;

        sealed class AttachedFootprint {
            public readonly Bounds LocalBounds;
            public readonly bool FromFoot;
            public AttachedFootprint(Bounds localBounds, bool fromFoot) {
                LocalBounds = localBounds;
                FromFoot = fromFoot;
            }
        }

        sealed class PrefabFootCacheEntry {
            public readonly Dictionary<string, Bounds?> ByKey = new Dictionary<string, Bounds?>(StringComparer.Ordinal);
        }

        static readonly ConditionalWeakTable<GameObject, AttachedFootprint> AttachedFootprints =
            new ConditionalWeakTable<GameObject, AttachedFootprint>();
        static readonly ConditionalWeakTable<GameObject, Dictionary<string, StationBox>> BatchedFootOverrides =
            new ConditionalWeakTable<GameObject, Dictionary<string, StationBox>>();
        static readonly ConditionalWeakTable<GameObject, PrefabFootCacheEntry> PrefabFootCache =
            new ConditionalWeakTable<GameObject, PrefabFootCacheEntry>();

        static readonly string[] GuidepostFootSubmeshNames = {
            "guide-triangular-base",
            "beijing-guide-base",
            "shanghai-guide-mast",
            "shenzhen-guide-grey-column",
            "chengdu-guide-triangular-base",
            "chongqing-guide-round-shaft",
            "wuhan-guide-square-shaft",
            "nanjing-guide-white-pylon",
            "hangzhou-guide-plinth",
            "tianjin-guide-plinth",
            "xian-guide-plinth",
            "zhengzhou-guide-plinth",
        };

        static readonly HashSet<string> AllFootSubmeshNames = new HashSet<string>(StringComparer.Ordinal) {
            "gate-plinth",
            "hanger-base",
            "cctv-post-base",
            "traffic-light-base",
            "street-lamp-base",
            "signal-concrete-base",
            "guide-triangular-base",
            "beijing-guide-base",
            "shanghai-guide-mast",
            "shenzhen-guide-grey-column",
            "chengdu-guide-triangular-base",
            "chongqing-guide-round-shaft",
            "wuhan-guide-square-shaft",
            "nanjing-guide-white-pylon",
            "hangzhou-guide-plinth",
            "tianjin-guide-plinth",
            "xian-guide-plinth",
            "zhengzhou-guide-plinth",
        };

        static readonly HashSet<string> TightPaddingTypes = new HashSet<string>(StringComparer.Ordinal) {
            "pillar",
            "gate",
            "bench",
            "shelf",
            "bin",
            "extinguisher",
            "sink",
            "tvm",
            "vending",
            "desk",
            "metal-detector",
            "checkout",
            "cubicle",
            "tunnel-fixture",
        };

        public static bool IsKnownFootSubmeshName(string name) =>
            !string.IsNullOrEmpty(name) && AllFootSubmeshNames.Contains(name);

        public static bool IsWithinFootSubtree(Transform node, Transform stopAt) {
            for (var cur = node; cur != null; cur = cur.parent) {
                if (IsKnownFootSubmeshName(cur.name)) return true;
                if (cur == stopAt) break;
            }
            return false;
        }

        public static bool IsVirtualExit(StationModuleRecord module) =>
            module != null &&
            string.Equals(module.Type, "exit", StringComparison.Ordinal) &&
            string.Equals(module.Config?.Text("style"), "virtual", StringComparison.Ordinal);

        public static float BlobRadius(StationModuleRecord module) {
            if (module == null) return 0f;
            if (IsVirtualExit(module)) return BlobRadius("guidepost");
            return BlobRadius(module.Type);
        }

        public static float BlobRadius(string type) {
            switch (type ?? "") {
                case "roof":
                case "fence":
                case "door":
                case "court":
                case "building":
                case "tactile":
                case "floor-mark":
                case "exit-light":
                case "track":
                case "platform-edge":
                case "psd-end":
                case "escalator":
                case "walkway":
                case "stair":
                case "sidewalk":
                case "lawn":
                case "road":
                case "parking-lot":
                case "shop":
                case "booth":
                case "retail":
                case "billboard":
                case "glass":
                case "mirror":
                case "calligraphy":
                case "linemap":
                case "sign":
                case "tv":
                    return 0f;
                case "tree":
                    return .4f;
                case "guidepost":
                    return .5f;
                case "exit":
                case "lift":
                    return 1.5f;
                default:
                    return string.IsNullOrEmpty(type) ? 0f : .8f;
            }
        }

        public static bool IsEligible(StationModuleRecord module) {
            if (module == null) return false;
            if (BlobRadius(module) <= 0f) return false;
            if (StationFootprints.IsCeilingHung(module) || StationFootprints.IsWallMounted(module)) return false;
            return true;
        }

        public static string FootSubmeshName(string type) {
            switch (type ?? "") {
                case "gate": return "gate-plinth";
                case "hanger": return "hanger-base";
                case "cctv": return "cctv-post-base";
                case "traffic-light": return "traffic-light-base";
                case "street-lamp": return "street-lamp-base";
                case "rail-signal": return "signal-concrete-base";
                default: return null;
            }
        }

        public static bool IsTightFootprint(string type) =>
            !string.IsNullOrEmpty(type) && TightPaddingTypes.Contains(type);

        public static float PaddingFor(string type, float width, float depth, bool usedFootBase) {
            if (IsTightFootprint(type)) return TightPadding;
            if (usedFootBase) return StandardPadding;
            return Mathf.Max(width, depth) <= CompactMaxSpan ? TightPadding : StandardPadding;
        }

        /// <summary>Attach a build-time local-space top-down shadow footprint to a module root GameObject.</summary>
        public static void AttachLocalFootprint(GameObject root, Bounds localBounds, bool fromFoot) {
            if (root == null) return;
            AttachedFootprints.Remove(root);
            AttachedFootprints.Add(root, new AttachedFootprint(localBounds, fromFoot));
        }

        /// <summary>Attach per-module foot-base document bounds to a GPU-instanced chunk batch GameObject.</summary>
        public static void AttachBatchedFootOverrides(GameObject batchGo, Dictionary<string, StationBox> overrides) {
            if (batchGo == null || overrides == null || overrides.Count == 0) return;
            BatchedFootOverrides.Remove(batchGo);
            BatchedFootOverrides.Add(batchGo, overrides);
        }

        /// <summary>
        /// Measure the exact local-space bounds of a foot submesh on <paramref name="prefab"/>
        /// (cached once per prefab/type) and attach it to <paramref name="targetRoot"/> before
        /// static compaction discards child submesh names.
        /// </summary>
        public static bool CaptureAndAttachPrefabFoot(string moduleType, GameObject targetRoot, GameObject prefab) {
            if (targetRoot == null || prefab == null) return false;
            if (!TryMeasurePrefabLocalFoot(prefab, moduleType, out var localBounds)) return false;
            AttachLocalFootprint(targetRoot, localBounds, fromFoot: true);
            return true;
        }

        public static bool TryMeasurePrefabLocalFoot(GameObject prefab, string moduleType, out Bounds localBounds) {
            localBounds = default;
            if (prefab == null || string.IsNullOrEmpty(moduleType)) return false;
            var cache = PrefabFootCache.GetOrCreateValue(prefab);
            if (cache.ByKey.TryGetValue(moduleType, out var cached)) {
                if (cached.HasValue) {
                    localBounds = cached.Value;
                    return true;
                }
                return false;
            }
            Transform foot = null;
            if (string.Equals(moduleType, "guidepost", StringComparison.Ordinal) ||
                string.Equals(moduleType, "exit", StringComparison.Ordinal)) {
                for (int i = 0; i < GuidepostFootSubmeshNames.Length; i++) {
                    foot = FindDescendant(prefab.transform, GuidepostFootSubmeshNames[i]);
                    if (foot != null) break;
                }
            } else {
                var footName = FootSubmeshName(moduleType);
                if (!string.IsNullOrEmpty(footName)) foot = FindDescendant(prefab.transform, footName);
            }
            if (foot != null && TryMeasureRelativeLocalBounds(prefab.transform, foot, out localBounds)) {
                cache.ByKey[moduleType] = localBounds;
                return true;
            }
            cache.ByKey[moduleType] = null;
            return false;
        }

        static bool IsAxisAligned3x3(Matrix4x4 m) {
            for (int col = 0; col < 3; col++) {
                var c = m.GetColumn(col);
                int nonZero = 0;
                if (Mathf.Abs(c.x) > 1e-4f) nonZero++;
                if (Mathf.Abs(c.y) > 1e-4f) nonZero++;
                if (Mathf.Abs(c.z) > 1e-4f) nonZero++;
                if (nonZero > 1) return false;
            }
            return true;
        }

        /// <summary>
        /// Measure the exact bounds of <paramref name="mesh"/> transformed by <paramref name="matrix"/>:
        /// uses O(1) 8-corner bounds projection when axis-aligned, and exact vertex projection when rotated.
        /// </summary>
        public static Bounds MeasureTransformedBounds(Mesh mesh, Matrix4x4 matrix) {
            if (mesh == null) return default;
            if (IsAxisAligned3x3(matrix) || !mesh.isReadable) {
                return StationPrefabMeshTemplate.TransformBounds(mesh.bounds, matrix);
            }
            var verts = mesh.vertices;
            if (verts == null || verts.Length == 0) {
                return StationPrefabMeshTemplate.TransformBounds(mesh.bounds, matrix);
            }
            var min = new Vector3(float.MaxValue, float.MaxValue, float.MaxValue);
            var max = new Vector3(float.MinValue, float.MinValue, float.MinValue);
            for (int i = 0; i < verts.Length; i++) {
                var p = matrix.MultiplyPoint3x4(verts[i]);
                min = Vector3.Min(min, p);
                max = Vector3.Max(max, p);
            }
            return new Bounds((min + max) * .5f, max - min);
        }

        static bool TryMeasureRelativeLocalBounds(Transform root, Transform subtree, out Bounds localBounds) =>
            TryMeasureRelativeLocalBoundsExcluding(root, subtree, null, out localBounds);

        static bool TryMeasureRelativeLocalBoundsExcluding(Transform root, Transform subtree, string excludeSubtreeName, out Bounds localBounds) {
            localBounds = default;
            if (root == null || subtree == null) return false;
            var filters = subtree.GetComponentsInChildren<MeshFilter>(true);
            if (filters == null || filters.Length == 0) return false;
            var rootInv = root.worldToLocalMatrix;
            bool any = false;
            for (int i = 0; i < filters.Length; i++) {
                var filter = filters[i];
                if (filter == null) continue;
                if (HasExcludedAncestor(filter.transform, root, excludeSubtreeName)) continue;
                var mesh = filter.sharedMesh;
                if (mesh == null || mesh.vertexCount == 0) continue;
                var renderer = filter.GetComponent<Renderer>();
                if (renderer != null && !renderer.enabled) continue;
                var rel = rootInv * filter.transform.localToWorldMatrix;
                var b = MeasureTransformedBounds(mesh, rel);
                if (!any) { localBounds = b; any = true; }
                else localBounds.Encapsulate(b);
            }
            return any;
        }

        static bool TryTransformLocalBoundsToDocument(Transform root, Bounds localBounds, out StationBox box) {
            box = default;
            if (root == null) return false;
            var min = new Vector3(float.MaxValue, float.MaxValue, float.MaxValue);
            var max = new Vector3(float.MinValue, float.MinValue, float.MinValue);
            for (int c = 0; c < 8; c++) {
                var local = new Vector3(
                    (c & 1) == 0 ? localBounds.min.x : localBounds.max.x,
                    (c & 2) == 0 ? localBounds.min.y : localBounds.max.y,
                    (c & 4) == 0 ? localBounds.min.z : localBounds.max.z);
                var doc = StationCoordinates.WorldToDocument(root.TransformPoint(local));
                min = Vector3.Min(min, doc);
                max = Vector3.Max(max, doc);
            }
            box = new StationBox(min.x, min.y, min.z, max.x, max.y, max.z);
            return !box.IsEmpty;
        }

        internal static bool TryGetBatchedFootOverrides(GameObject batchGo, out Dictionary<string, StationBox> overrides) {
            overrides = null;
            return batchGo != null && BatchedFootOverrides.TryGetValue(batchGo, out overrides) && overrides != null;
        }

        static Transform FindFootDescendant(StationModuleRecord module, Transform root) {
            if (module == null || root == null) return null;
            if (string.Equals(module.Type, "guidepost", StringComparison.Ordinal) || IsVirtualExit(module)) {
                for (int i = 0; i < GuidepostFootSubmeshNames.Length; i++) {
                    var found = FindDescendant(root, GuidepostFootSubmeshNames[i]);
                    if (found != null) return found;
                }
                return null;
            }
            var footName = FootSubmeshName(module.Type);
            return string.IsNullOrEmpty(footName) ? null : FindDescendant(root, footName);
        }

        /// <summary>Compute the world-space TRS matrix and document-space box for one module's shadow blob.</summary>
        public static Matrix4x4 ComputeBlobMatrix(StationModuleRecord module, StationWorldView world,
            out StationBox documentBox) {
            var result = ComputeShadow(module, world, null, null, null, null);
            documentBox = result.DocumentBox;
            return result.ContactMatrix;
        }

        /// <summary>Compute both the exact top-down contact AO matrix and the light-source-aware directional cast matrix.</summary>
        public static StationContactShadowResult ComputeShadow(
            StationModuleRecord module,
            StationWorldView world,
            StationContactShadowLightField lightField) =>
            ComputeShadow(module, world, null, null, null, lightField);

        internal static Matrix4x4 ComputeBlobMatrix(
            StationModuleRecord module,
            StationWorldView world,
            Dictionary<string, StationViewRecord> singleById,
            Dictionary<string, StationBox> batchedBoundsById,
            Dictionary<string, StationBox> batchedFootById,
            out StationBox documentBox) {
            var result = ComputeShadow(module, world, singleById, batchedBoundsById, batchedFootById, null);
            documentBox = result.DocumentBox;
            return result.ContactMatrix;
        }

        internal static StationContactShadowResult ComputeShadow(
            StationModuleRecord module,
            StationWorldView world,
            Dictionary<string, StationViewRecord> singleById,
            Dictionary<string, StationBox> batchedBoundsById,
            Dictionary<string, StationBox> batchedFootById,
            StationContactShadowLightField lightField) {
            float r = BlobRadius(module);
            float cx = module.X + .5f + (module.HasRailOffset ? (float)module.RailOffsetX : 0f);
            float cy = module.Y + .5f + (module.HasRailOffset ? (float)module.RailOffsetY : 0f);
            float floorZ = module.Z + 1f;
            float z = module.Z + StationContactShadowAssets.EquipmentLiftZ;
            float rx = r;
            float ry = r;
            float yawDeg = 0f;
            float footWidth = r * StationContactShadowAssets.BaseQuadSize;
            float footDepth = r * StationContactShadowAssets.BaseQuadSize;
            float effectiveHeight = 1.45f;
            bool isTree = string.Equals(module.Type, "tree", StringComparison.Ordinal);
            bool isRoundPillar = string.Equals(module.Type, "pillar", StringComparison.Ordinal) &&
                string.Equals(module.Config?.Text("size"), "thick", StringComparison.Ordinal);

            if (!isTree) {
                bool hasFoot = TryResolveFootOrBounds(
                    module, world, singleById, batchedBoundsById, batchedFootById,
                    out var bounds, out bool usedFootBase, out bool oriented, out float orientedYawDeg,
                    out float orientedCx, out float orientedCy);
                if (hasFoot) {
                    float width = (float)(bounds.X1 - bounds.X0);
                    float depth = (float)(bounds.Y1 - bounds.Y0);
                    if (width > 1e-4f && depth > 1e-4f) {
                        float pad = PaddingFor(module.Type, width, depth, usedFootBase);
                        cx = oriented ? orientedCx : (float)(bounds.X0 + bounds.X1) * .5f;
                        cy = oriented ? orientedCy : (float)(bounds.Y0 + bounds.Y1) * .5f;
                        rx = (width + pad) / StationContactShadowAssets.BaseQuadSize;
                        ry = (depth + pad) / StationContactShadowAssets.BaseQuadSize;
                        yawDeg = oriented ? orientedYawDeg : 0f;
                        footWidth = width;
                        footDepth = depth;
                        float rawHeight = (float)(bounds.Z1 - bounds.Z0);
                        effectiveHeight = usedFootBase
                            ? Mathf.Min(1.6f, Mathf.Max(width, depth) * 3.2f + .55f)
                            : Mathf.Max(.15f, rawHeight);
                    }
                }
            } else {
                footWidth = .65f;
                footDepth = .65f;
                effectiveHeight = 1.45f;
            }

            float halfX = rx * StationContactShadowAssets.BaseQuadSize * .5f;
            float halfY = ry * StationContactShadowAssets.BaseQuadSize * .5f;
            float boxHalfX = halfX;
            float boxHalfY = halfY;
            Quaternion contactRot = Quaternion.identity;
            if (Mathf.Abs(yawDeg) > 1e-3f) {
                float rad = yawDeg * Mathf.Deg2Rad;
                float ac = Mathf.Abs(Mathf.Cos(rad));
                float as_ = Mathf.Abs(Mathf.Sin(rad));
                boxHalfX = halfX * ac + halfY * as_;
                boxHalfY = halfX * as_ + halfY * ac;
                contactRot = Quaternion.Euler(0f, -yawDeg, 0f);
            }
            var documentBox = new StationBox(cx - boxHalfX, cy - boxHalfY, z - .005, cx + boxHalfX, cy + boxHalfY, z + .005);
            var pos = StationCoordinates.Point(new Vector3(cx, cy, z));
            var contactMatrix = Matrix4x4.TRS(pos, contactRot, new Vector3(rx, 1f, ry));

            // Evaluate light-source-aware directional cast projection from the exact top-down footprint.
            var sample = lightField != null
                ? lightField.SampleAt(module.Z, cx, cy, floorZ)
                : default;
            bool hasCast = false;
            Matrix4x4 castMatrix = Matrix4x4.identity;
            if (lightField != null &&
                sample.DirectionalStrength >= .12f &&
                sample.Slope >= .08f &&
                effectiveHeight >= .22f &&
                sample.CastDirection.sqrMagnitude > .5f) {
                float compressedH = effectiveHeight <= 1.4f
                    ? effectiveHeight
                    : 1.4f + .35f * (effectiveHeight - 1.4f);
                compressedH = Mathf.Min(compressedH, 2.6f);
                float castLength = Mathf.Clamp(
                    compressedH * sample.Slope * .45f * sample.DirectionalStrength, 0f, 1.15f);
                if (castLength >= .08f) {
                    float ux = sample.CastDirection.x;
                    float uy = sample.CastDirection.y;
                    float lx = ux, ly = uy;
                    if (Mathf.Abs(yawDeg) > 1e-3f) {
                        float rad = -yawDeg * Mathf.Deg2Rad;
                        float c = Mathf.Cos(rad), s = Mathf.Sin(rad);
                        lx = ux * c - uy * s;
                        ly = ux * s + uy * c;
                    }
                    float projW = isRoundPillar
                        ? footWidth
                        : Mathf.Abs(ly) * footWidth + Mathf.Abs(lx) * footDepth;
                    float projAlong = isRoundPillar
                        ? footWidth
                        : Mathf.Abs(lx) * footWidth + Mathf.Abs(ly) * footDepth;
                    float quadW = projW + .14f;
                    float quadL = projAlong * .45f + castLength;
                    float shift = castLength * .5f + projAlong * .10f;
                    float castCx = cx + ux * shift;
                    float castCy = cy + uy * shift;
                    float castZ = module.Z + StationContactShadowAssets.CastLiftZ;
                    var castPos = StationCoordinates.Point(new Vector3(castCx, castCy, castZ));
                    var castRot = Quaternion.LookRotation(new Vector3(ux, 0f, uy), Vector3.up);
                    var castScale = new Vector3(
                        quadW / StationContactShadowAssets.BaseQuadSize,
                        1f,
                        quadL / StationContactShadowAssets.BaseQuadSize);
                    castMatrix = Matrix4x4.TRS(castPos, castRot, castScale);
                    hasCast = true;
                }
            }

            return new StationContactShadowResult(contactMatrix, documentBox, hasCast, castMatrix, sample);
        }

        static bool TryResolveFootOrBounds(
            StationModuleRecord module,
            StationWorldView world,
            Dictionary<string, StationViewRecord> singleById,
            Dictionary<string, StationBox> batchedBoundsById,
            Dictionary<string, StationBox> batchedFootById,
            out StationBox bounds,
            out bool usedFootBase,
            out bool oriented,
            out float orientedYawDeg,
            out float orientedCx,
            out float orientedCy) {
            usedFootBase = false;
            oriented = false;
            orientedYawDeg = 0f;
            orientedCx = 0f;
            orientedCy = 0f;
            bounds = default;
            StationViewRecord rec = null;
            if (singleById != null) {
                singleById.TryGetValue(module.Id, out rec);
            } else if (world != null) {
                world.TryGetModule(module.Id, out rec);
            }
            if (rec != null) {
                if (rec.View != null) {
                    var viewTf = rec.View.transform;
                    float viewYawDeg = -viewTf.eulerAngles.y;
                    bool isAngled = Mathf.Abs(Mathf.Sin(viewYawDeg * 2f * Mathf.Deg2Rad)) > 1e-4f;
                    if (AttachedFootprints.TryGetValue(rec.View, out var attached)) {
                        if (isAngled) {
                            var lb = attached.LocalBounds;
                            var worldCentre = StationCoordinates.WorldToDocument(viewTf.TransformPoint(lb.center));
                            var scale = viewTf.lossyScale;
                            float sx = lb.size.x * Mathf.Abs(scale.x);
                            float sy = lb.size.z * Mathf.Abs(scale.z);
                            float sz = lb.size.y * Mathf.Abs(scale.y);
                            bounds = new StationBox(-sx * .5f, -sy * .5f, 0f, sx * .5f, sy * .5f, sz);
                            oriented = true;
                            orientedYawDeg = viewYawDeg;
                            orientedCx = worldCentre.x;
                            orientedCy = worldCentre.y;
                            usedFootBase = attached.FromFoot;
                            return true;
                        }
                        if (TryTransformLocalBoundsToDocument(viewTf, attached.LocalBounds, out bounds)) {
                            usedFootBase = attached.FromFoot;
                            return true;
                        }
                    }
                    var foot = FindFootDescendant(module, viewTf);
                    if (foot != null) {
                        if (isAngled && TryMeasureRelativeLocalBounds(viewTf, foot, out var footLocal)) {
                            var worldCentre = StationCoordinates.WorldToDocument(viewTf.TransformPoint(footLocal.center));
                            var scale = viewTf.lossyScale;
                            float sx = footLocal.size.x * Mathf.Abs(scale.x);
                            float sy = footLocal.size.z * Mathf.Abs(scale.z);
                            float sz = footLocal.size.y * Mathf.Abs(scale.y);
                            bounds = new StationBox(-sx * .5f, -sy * .5f, 0f, sx * .5f, sy * .5f, sz);
                            oriented = true;
                            orientedYawDeg = viewYawDeg;
                            orientedCx = worldCentre.x;
                            orientedCy = worldCentre.y;
                            usedFootBase = true;
                            return true;
                        }
                        if (TryMeasureDocumentBounds(foot, out bounds)) {
                            usedFootBase = true;
                            return true;
                        }
                    }
                    string exclude = string.Equals(module.Type, "exit", StringComparison.Ordinal) && !IsVirtualExit(module)
                        ? "exit-elevator-bay" : null;
                    if (isAngled && TryMeasureRelativeLocalBoundsExcluding(viewTf, viewTf, exclude, out var rootLocal)) {
                        var worldCentre = StationCoordinates.WorldToDocument(viewTf.TransformPoint(rootLocal.center));
                        var scale = viewTf.lossyScale;
                        float sx = rootLocal.size.x * Mathf.Abs(scale.x);
                        float sy = rootLocal.size.z * Mathf.Abs(scale.z);
                        float sz = rootLocal.size.y * Mathf.Abs(scale.y);
                        bounds = new StationBox(-sx * .5f, -sy * .5f, 0f, sx * .5f, sy * .5f, sz);
                        oriented = true;
                        orientedYawDeg = viewYawDeg;
                        orientedCx = worldCentre.x;
                        orientedCy = worldCentre.y;
                        return true;
                    }
                    if (!string.IsNullOrEmpty(exclude) && TryMeasureDocumentBounds(viewTf, out bounds, excludeSubtreeName: exclude)) {
                        return true;
                    }
                }
                if (rec.HasBounds && !rec.Bounds.IsEmpty) {
                    bounds = rec.Bounds;
                    return true;
                }
                if (rec.View != null && TryMeasureDocumentBounds(rec.View.transform, out bounds)) {
                    return true;
                }
            }
            bool ReturnBatchedBox(StationBox box, bool fromFoot, out StationBox outBounds,
                out bool outOriented, out float outYawDeg, out float outCx, out float outCy, out bool outUsedFoot) {
                outUsedFoot = fromFoot;
                if (box.HasObb) {
                    float sx = (float)(box.ObbHw * 2.0);
                    float sy = (float)(box.ObbHd * 2.0);
                    outBounds = new StationBox(-sx * .5f, -sy * .5f, (float)box.Z0, sx * .5f, sy * .5f, (float)box.Z1);
                    outOriented = true;
                    outYawDeg = (float)(Math.Atan2(box.ObbUy, box.ObbUx) * StationBlockAxis.RadToDeg);
                    outCx = (float)box.ObbCx;
                    outCy = (float)box.ObbCy;
                    return true;
                }
                outBounds = box;
                outOriented = false;
                outYawDeg = 0f;
                outCx = 0f;
                outCy = 0f;
                return true;
            }
            // Check batched instanced records: foot overrides first (e.g. cctv-post), then exact template bounds.
            if (batchedFootById != null && batchedFootById.TryGetValue(module.Id, out var footBox) && !footBox.IsEmpty) {
                return ReturnBatchedBox(footBox, true, out bounds, out oriented, out orientedYawDeg, out orientedCx, out orientedCy, out usedFootBase);
            }
            if (batchedBoundsById != null) {
                if (batchedBoundsById.TryGetValue(module.Id, out var bb) && !bb.IsEmpty) {
                    return ReturnBatchedBox(bb, false, out bounds, out oriented, out orientedYawDeg, out orientedCx, out orientedCy, out usedFootBase);
                }
            } else if (world != null) {
                var records = world.Records;
                for (int i = 0; i < records.Count; i++) {
                    var rec2 = records[i];
                    if (rec2 == null || rec2.SourceIds == null || rec2.SourceBounds == null) continue;
                    if (string.Equals(rec2.Role, StationContactShadowRenderer.RoleName, StringComparison.Ordinal)) continue;
                    if (rec2.View != null && TryGetBatchedFootOverrides(rec2.View, out var ov) &&
                        ov.TryGetValue(module.Id, out var ovBox) && !ovBox.IsEmpty) {
                        return ReturnBatchedBox(ovBox, true, out bounds, out oriented, out orientedYawDeg, out orientedCx, out orientedCy, out usedFootBase);
                    }
                    int idx = Array.IndexOf(rec2.SourceIds, module.Id);
                    if (idx >= 0 && idx < rec2.SourceBounds.Length && !rec2.SourceBounds[idx].IsEmpty) {
                        return ReturnBatchedBox(rec2.SourceBounds[idx], false, out bounds, out oriented, out orientedYawDeg, out orientedCx, out orientedCy, out usedFootBase);
                    }
                }
            }
            // Fallback to authored clearance/footprint only when no rendered geometry exists (e.g. standalone shadow tests).
            if (StationFootprints.TryClearance(module, out var clr, out _) && !clr.IsEmpty) {
                if (clr.HasObb) {
                    float sx = (float)(clr.ObbHw * 2.0);
                    float sy = (float)(clr.ObbHd * 2.0);
                    bounds = new StationBox(-sx * .5f, -sy * .5f, (float)clr.Z0, sx * .5f, sy * .5f, (float)clr.Z1);
                    oriented = true;
                    orientedYawDeg = (float)(Math.Atan2(clr.ObbUy, clr.ObbUx) * StationBlockAxis.RadToDeg);
                    orientedCx = (float)clr.ObbCx;
                    orientedCy = (float)clr.ObbCy;
                    return true;
                }
                bounds = clr;
                return true;
            }
            var cells = StationFootprints.Footprint(module);
            if (cells == null || cells.Length == 0) return false;
            int minX = int.MaxValue, minY = int.MaxValue, maxX = int.MinValue, maxY = int.MinValue;
            for (int i = 0; i < cells.Length; i++) {
                int cx = (int)Math.Round(cells[i].X);
                int cy = (int)Math.Round(cells[i].Y);
                if (cx < minX) minX = cx;
                if (cy < minY) minY = cy;
                if (cx > maxX) maxX = cx;
                if (cy > maxY) maxY = cy;
            }
            bounds = new StationBox(minX, minY, module.Z + 1, maxX + 1, maxY + 1, module.Z + 2);
            return true;
        }

        static Transform FindDescendant(Transform root, string name) {
            if (root == null) return null;
            if (string.Equals(root.name, name, StringComparison.Ordinal)) return root;
            for (int i = 0; i < root.childCount; i++) {
                var found = FindDescendant(root.GetChild(i), name);
                if (found != null) return found;
            }
            return null;
        }

        static bool HasExcludedAncestor(Transform node, Transform stopAt, string excludeSubtreeName) {
            for (var cur = node; cur != null; cur = cur.parent) {
                if (string.Equals(cur.name, "preview-direction-arrow", StringComparison.Ordinal)) return true;
                if (!string.IsNullOrEmpty(excludeSubtreeName) &&
                    string.Equals(cur.name, excludeSubtreeName, StringComparison.Ordinal)) return true;
                if (cur == stopAt) break;
            }
            return false;
        }

        static bool TryMeasureDocumentBounds(Transform root, out StationBox box, string excludeSubtreeName = null) {
            box = default;
            if (root == null) return false;
            var filters = root.GetComponentsInChildren<MeshFilter>(true);
            var min = new Vector3(float.MaxValue, float.MaxValue, float.MaxValue);
            var max = new Vector3(float.MinValue, float.MinValue, float.MinValue);
            bool any = false;
            for (int i = 0; i < filters.Length; i++) {
                var filter = filters[i];
                if (filter == null) continue;
                if (HasExcludedAncestor(filter.transform, root, excludeSubtreeName)) continue;
                var mesh = filter.sharedMesh;
                if (mesh == null) continue;
                var renderer = filter.GetComponent<Renderer>();
                if (renderer != null && !renderer.enabled) continue;
                var worldMatrix = filter.transform.localToWorldMatrix;
                if (IsAxisAligned3x3(worldMatrix) || !mesh.isReadable) {
                    var b = mesh.bounds;
                    for (int c = 0; c < 8; c++) {
                        var local = new Vector3(
                            (c & 1) == 0 ? b.min.x : b.max.x,
                            (c & 2) == 0 ? b.min.y : b.max.y,
                            (c & 4) == 0 ? b.min.z : b.max.z);
                        var doc = StationCoordinates.WorldToDocument(worldMatrix.MultiplyPoint3x4(local));
                        min = Vector3.Min(min, doc);
                        max = Vector3.Max(max, doc);
                        any = true;
                    }
                } else {
                    var verts = mesh.vertices;
                    for (int v = 0; v < verts.Length; v++) {
                        var doc = StationCoordinates.WorldToDocument(worldMatrix.MultiplyPoint3x4(verts[v]));
                        min = Vector3.Min(min, doc);
                        max = Vector3.Max(max, doc);
                        any = true;
                    }
                }
            }
            if (!any) return false;
            box = new StationBox(min.x, min.y, min.z, max.x, max.y, max.z);
            return !box.IsEmpty;
        }
    }

    /// <summary>
    /// Compatibility facade delegating to <see cref="StationContactShadowManager"/>.
    /// </summary>
    public static class StationContactShadowRules {
        public static bool IsVirtualExit(StationModuleRecord module) => StationContactShadowManager.IsVirtualExit(module);
        public static float BlobRadius(StationModuleRecord module) => StationContactShadowManager.BlobRadius(module);
        public static float BlobRadius(string type) => StationContactShadowManager.BlobRadius(type);
        public static bool IsEligible(StationModuleRecord module) => StationContactShadowManager.IsEligible(module);
        public static string FootSubmeshName(string type) => StationContactShadowManager.FootSubmeshName(type);
        public static bool IsTightFootprint(string type) => StationContactShadowManager.IsTightFootprint(type);

        public static Matrix4x4 ComputeBlobMatrix(StationModuleRecord module, StationWorldView world,
            out StationBox documentBox) =>
            StationContactShadowManager.ComputeBlobMatrix(module, world, out documentBox);

        internal static Matrix4x4 ComputeBlobMatrix(
            StationModuleRecord module,
            StationWorldView world,
            Dictionary<string, StationViewRecord> singleById,
            Dictionary<string, StationBox> batchedBoundsById,
            Dictionary<string, StationBox> batchedFootById,
            out StationBox documentBox) =>
            StationContactShadowManager.ComputeBlobMatrix(
                module, world, singleById, batchedBoundsById, batchedFootById, out documentBox);
    }

    /// <summary>
    /// Batched GPU-instanced contact-shadow producer for eligible floor-standing equipment
    /// (plan 37 §5.3). Groups shadows by `(storeyBand, gradeOwned)`, registers under role
    /// <c>"contact-shadows"</c> (unpickable, active-storey visibility, automatic move-hiding
    /// via <see cref="StationViewRecord.SourceIds"/>), and updates only affected level buckets
    /// on local edits.
    /// </summary>
    public sealed class StationContactShadowRenderer : IStationViewRenderer, IStationLocalViewRenderer {
        public const string RoleName = "contact-shadows";
        const int ChunkSize = 64;

        static int ChunkCoord(int value) => value >= 0 ? value / ChunkSize : (value - (ChunkSize - 1)) / ChunkSize;

        readonly struct BucketKey : IEquatable<BucketKey> {
            public readonly int Band;
            public readonly bool GradeOwned;
            public readonly int ChunkX;
            public readonly int ChunkY;
            public BucketKey(int band, bool gradeOwned, int chunkX, int chunkY) {
                Band = band; GradeOwned = gradeOwned; ChunkX = chunkX; ChunkY = chunkY;
            }
            public bool Equals(BucketKey other) =>
                Band == other.Band && GradeOwned == other.GradeOwned &&
                ChunkX == other.ChunkX && ChunkY == other.ChunkY;
            public override bool Equals(object obj) => obj is BucketKey other && Equals(other);
            public override int GetHashCode() {
                unchecked {
                    int h = (Band * 397) ^ (GradeOwned ? 1 : 0);
                    h = (h * 397) ^ ChunkX;
                    h = (h * 397) ^ ChunkY;
                    return h;
                }
            }
        }

        readonly struct ShadowEntry {
            public readonly Matrix4x4 Matrix;
            public readonly bool HasCast;
            public readonly Matrix4x4 CastMatrix;
            public readonly StationBox DocBox;
            public ShadowEntry(Matrix4x4 matrix, bool hasCast, Matrix4x4 castMatrix, StationBox docBox) {
                Matrix = matrix;
                HasCast = hasCast;
                CastMatrix = castMatrix;
                DocBox = docBox;
            }
        }

        sealed class BuiltBucket {
            public BucketKey Key;
            public GameObject View;
            public StationInstancedSurfaceBatch Batch;
            public StationInstancedSurfaceBatch CastBatch;
            public Mesh ProxyMesh;
            public Mesh CastProxyMesh;
            public StationViewRecord Record;
            public readonly HashSet<string> ModuleIds = new HashSet<string>(StringComparer.Ordinal);
            public Dictionary<string, ShadowEntry> Entries;
        }

        sealed class WorldState {
            public Material Material;
            public Material CastMaterial;
            public StationInstancedSurfaceDrawer Drawer;
            public Transform RoleRoot;
            public StationContactShadowLightField LightField;
            public Vector3 LightFieldSunForward;
            public float LightFieldSunIntensity;
            public readonly Dictionary<BucketKey, BuiltBucket> Buckets = new Dictionary<BucketKey, BuiltBucket>();
            public readonly Dictionary<string, BucketKey> ModuleBuckets = new Dictionary<string, BucketKey>(StringComparer.Ordinal);
        }

        sealed class NoOpStage : IStationLocalRendererStage {
            public void Commit(StationWorldView world, StationLocalViewCommit commit) { }
            public void Dispose() { }
        }

        sealed class StagedShadowDelta : IStationLateLocalRendererStage {
            readonly WorldState state;
            readonly StationContactShadowLightField lightField;
            readonly HashSet<BucketKey> dirtyKeys;
            readonly HashSet<string> removedOrReplacedIds;
            readonly Dictionary<BucketKey, List<StationModuleRecord>> addedOrUpdatedByBucket;

            public StagedShadowDelta(
                WorldState state,
                StationContactShadowLightField lightField,
                HashSet<BucketKey> dirtyKeys,
                HashSet<string> removedOrReplacedIds,
                Dictionary<BucketKey, List<StationModuleRecord>> addedOrUpdatedByBucket) {
                this.state = state;
                this.lightField = lightField;
                this.dirtyKeys = dirtyKeys;
                this.removedOrReplacedIds = removedOrReplacedIds;
                this.addedOrUpdatedByBucket = addedOrUpdatedByBucket;
            }

            public void Commit(StationWorldView world, StationLocalViewCommit commit) {
                Dictionary<string, StationViewRecord> singleById = null;
                Dictionary<string, StationBox> batchedBoundsById = null;
                Dictionary<string, StationBox> batchedFootById = null;
                if (addedOrUpdatedByBucket.Count > 0) {
                    var neededIds = new HashSet<string>(StringComparer.Ordinal);
                    foreach (var list in addedOrUpdatedByBucket.Values) {
                        for (int i = 0; i < list.Count; i++) neededIds.Add(list[i].Id);
                    }
                    BuildRecordLookupsForDelta(world, commit, neededIds, out singleById, out batchedBoundsById, out batchedFootById);
                }

                foreach (var key in dirtyKeys) {
                    var nextEntries = state.Buckets.TryGetValue(key, out var oldBucket) && oldBucket.Entries != null
                        ? new Dictionary<string, ShadowEntry>(oldBucket.Entries, StringComparer.Ordinal)
                        : new Dictionary<string, ShadowEntry>(StringComparer.Ordinal);
                    foreach (var id in removedOrReplacedIds) nextEntries.Remove(id);
                    if (addedOrUpdatedByBucket.TryGetValue(key, out var updates)) {
                        for (int i = 0; i < updates.Count; i++) {
                            var mod = updates[i];
                            var res = StationContactShadowManager.ComputeShadow(
                                mod, world, singleById, batchedBoundsById, batchedFootById, lightField);
                            nextEntries[mod.Id] = new ShadowEntry(res.ContactMatrix, res.HasCast, res.CastMatrix, res.DocumentBox);
                        }
                    }

                    if (oldBucket != null) {
                        if (state.Drawer != null && oldBucket.Batch != null) state.Drawer.Remove(oldBucket.Batch);
                        if (state.Drawer != null && oldBucket.CastBatch != null) state.Drawer.Remove(oldBucket.CastBatch);
                        if (oldBucket.View != null) {
                            var oldView = oldBucket.View;
                            world.RetireRecordsWhere(r => r != null && ReferenceEquals(r.View, oldView), commit, true);
                        }
                        if (oldBucket.ProxyMesh != null) commit.RetiredMeshes.Add(oldBucket.ProxyMesh);
                        if (oldBucket.CastProxyMesh != null) commit.RetiredMeshes.Add(oldBucket.CastProxyMesh);
                        foreach (var id in oldBucket.ModuleIds) state.ModuleBuckets.Remove(id);
                        state.Buckets.Remove(key);
                    }
                    if (nextEntries.Count > 0) {
                        var nextBucket = BuildBucketFromEntries(
                            key, nextEntries, state.Material, state.CastMaterial, state.RoleRoot, active: true);
                        if (nextBucket != null) {
                            state.Drawer?.Add(nextBucket.Batch);
                            if (nextBucket.CastBatch != null) state.Drawer?.Add(nextBucket.CastBatch);
                            var r = nextBucket.Record;
                            world.RegisterModule(r.Role, r.ModuleId, r.View, r.Part,
                                r.HasBounds ? r.Bounds : (StationBox?)null,
                                r.LevelMin, r.LevelMax, r.LevelBands, r.SourceIds, r.SourceBounds, r.GradeOwned);
                            commit.AddedRecords.Add(world.Records[world.Records.Count - 1]);
                            state.Buckets[key] = nextBucket;
                            foreach (var id in nextBucket.ModuleIds) state.ModuleBuckets[id] = key;
                        }
                    }
                }
            }

            public void Dispose() { }
        }

        readonly Dictionary<StationWorldView, WorldState> states = new Dictionary<StationWorldView, WorldState>();

        public string Role => RoleName;
        public bool Claims(string moduleType) => false;

        /// <summary>Inspect the built contact and directional-cast matrices for a module (diagnostics & tests).</summary>
        public bool TryGetShadowEntry(
            StationWorldView world,
            string moduleId,
            out Matrix4x4 contactMatrix,
            out bool hasCast,
            out Matrix4x4 castMatrix) {
            contactMatrix = Matrix4x4.identity;
            hasCast = false;
            castMatrix = Matrix4x4.identity;
            if (world == null || string.IsNullOrEmpty(moduleId)) return false;
            if (!states.TryGetValue(world, out var state)) return false;
            if (!state.ModuleBuckets.TryGetValue(moduleId, out var key)) return false;
            if (!state.Buckets.TryGetValue(key, out var bucket) || bucket.Entries == null) return false;
            if (!bucket.Entries.TryGetValue(moduleId, out var entry)) return false;
            contactMatrix = entry.Matrix;
            hasCast = entry.HasCast;
            castMatrix = entry.CastMatrix;
            return true;
        }

        public void Build(StationViewBuildContext context) {
            if (context?.World == null || context.Document == null) return;
            var material = StationContactShadowAssets.CreateMaterial(
                StationContactShadowAssets.EquipmentTexture(), "station contact shadows", isCastPass: false);
            if (material == null) return;
            var castMaterial = StationContactShadowAssets.CreateMaterial(
                StationContactShadowAssets.DirectionalCastTexture(), "station directional shadows", isCastPass: true);
            var roleRoot = context.RoleRoot(RoleName);
            var drawer = StationInstancedSurfaceDrawer.EnsureFor(context.Root);
            var state = new WorldState {
                Material = material,
                CastMaterial = castMaterial,
                Drawer = drawer,
                RoleRoot = roleRoot,
            };
            states[context.World] = state;

            BuildRecordLookups(context.World, out var singleById, out var batchedBoundsById, out var batchedFootById);
            var lightField = StationContactShadowLightField.Build(context.Index);
            var liveSun = RenderSettings.sun;
            bool activeSun = liveSun != null && liveSun.enabled && liveSun.gameObject.activeInHierarchy;
            state.LightField = lightField;
            state.LightFieldSunForward = activeSun ? liveSun.transform.forward : StationRenderRig.KeyDirection;
            state.LightFieldSunIntensity = activeSun ? liveSun.intensity : StationRenderRig.KeyIntensity;
            var grid = StationLevelGrid.FromDocument(context.Document);
            var grouped = GroupModules(context.Document.Modules, grid);
            foreach (var pair in grouped) {
                var entries = new Dictionary<string, ShadowEntry>(pair.Value.Count, StringComparer.Ordinal);
                for (int i = 0; i < pair.Value.Count; i++) {
                    var mod = pair.Value[i];
                    var res = StationContactShadowManager.ComputeShadow(
                        mod, context.World, singleById, batchedBoundsById, batchedFootById, lightField);
                    entries[mod.Id] = new ShadowEntry(res.ContactMatrix, res.HasCast, res.CastMatrix, res.DocumentBox);
                }
                var bucket = BuildBucketFromEntries(pair.Key, entries, material, castMaterial, roleRoot, active: true);
                if (bucket == null) continue;
                drawer?.Add(bucket.Batch);
                if (bucket.CastBatch != null) drawer?.Add(bucket.CastBatch);
                var r = bucket.Record;
                context.World.RegisterModule(r.Role, r.ModuleId, r.View, r.Part,
                    r.HasBounds ? r.Bounds : (StationBox?)null,
                    r.LevelMin, r.LevelMax, r.LevelBands, r.SourceIds, r.SourceBounds, r.GradeOwned);
                state.Buckets[pair.Key] = bucket;
                foreach (var id in bucket.ModuleIds) state.ModuleBuckets[id] = pair.Key;
            }
        }

        static void IndexRecords(
            IReadOnlyList<StationViewRecord> records,
            HashSet<string> filterIds,
            Dictionary<string, StationViewRecord> singleById,
            Dictionary<string, StationBox> batchedBoundsById,
            Dictionary<string, StationBox> batchedFootById) {
            if (records == null) return;
            for (int i = 0; i < records.Count; i++) {
                var rec = records[i];
                if (rec == null || string.Equals(rec.Role, RoleName, StringComparison.Ordinal)) continue;
                if (!string.IsNullOrEmpty(rec.ModuleId) && rec.View != null &&
                    (filterIds == null || filterIds.Contains(rec.ModuleId))) {
                    if (rec.Part.Length == 0) {
                        if (!singleById.TryGetValue(rec.ModuleId, out var existing) || existing.Part.Length > 0) {
                            singleById[rec.ModuleId] = rec;
                        }
                    } else if (!singleById.ContainsKey(rec.ModuleId)) {
                        singleById[rec.ModuleId] = rec;
                    }
                }
                if (rec.View != null && StationContactShadowManager.TryGetBatchedFootOverrides(rec.View, out var footOverrides)) {
                    foreach (var kv in footOverrides) {
                        if (!string.IsNullOrEmpty(kv.Key) &&
                            (filterIds == null || filterIds.Contains(kv.Key)) &&
                            !kv.Value.IsEmpty &&
                            !batchedFootById.ContainsKey(kv.Key)) {
                            batchedFootById[kv.Key] = kv.Value;
                        }
                    }
                }
                if (rec.SourceIds != null && rec.SourceBounds != null) {
                    int n = Math.Min(rec.SourceIds.Length, rec.SourceBounds.Length);
                    for (int j = 0; j < n; j++) {
                        var id = rec.SourceIds[j];
                        if (!string.IsNullOrEmpty(id) &&
                            (filterIds == null || filterIds.Contains(id)) &&
                            !rec.SourceBounds[j].IsEmpty &&
                            !batchedBoundsById.ContainsKey(id)) {
                            batchedBoundsById[id] = rec.SourceBounds[j];
                        }
                    }
                }
            }
        }

        static void BuildRecordLookups(
            StationWorldView world,
            out Dictionary<string, StationViewRecord> singleById,
            out Dictionary<string, StationBox> batchedBoundsById,
            out Dictionary<string, StationBox> batchedFootById) {
            var records = world?.Records;
            int count = records?.Count ?? 0;
            singleById = new Dictionary<string, StationViewRecord>(count, StringComparer.Ordinal);
            batchedBoundsById = new Dictionary<string, StationBox>(StringComparer.Ordinal);
            batchedFootById = new Dictionary<string, StationBox>(StringComparer.Ordinal);
            IndexRecords(records, null, singleById, batchedBoundsById, batchedFootById);
        }

        static void BuildRecordLookupsForDelta(
            StationWorldView world,
            StationLocalViewCommit commit,
            HashSet<string> neededIds,
            out Dictionary<string, StationViewRecord> singleById,
            out Dictionary<string, StationBox> batchedBoundsById,
            out Dictionary<string, StationBox> batchedFootById) {
            singleById = new Dictionary<string, StationViewRecord>(neededIds.Count, StringComparer.Ordinal);
            batchedBoundsById = new Dictionary<string, StationBox>(StringComparer.Ordinal);
            batchedFootById = new Dictionary<string, StationBox>(StringComparer.Ordinal);
            if (commit != null) {
                IndexRecords(commit.AddedRecords, neededIds, singleById, batchedBoundsById, batchedFootById);
                IndexRecords(commit.UpdatedRecords, neededIds, singleById, batchedBoundsById, batchedFootById);
            }
            if (singleById.Count + batchedBoundsById.Count < neededIds.Count) {
                bool anyMissing = false;
                foreach (var id in neededIds) {
                    if (!singleById.ContainsKey(id) && !batchedBoundsById.ContainsKey(id)) {
                        anyMissing = true;
                        break;
                    }
                }
                if (anyMissing) IndexRecords(world?.Records, neededIds, singleById, batchedBoundsById, batchedFootById);
            }
        }

        static bool IsLightOrCoverModule(string type) =>
            string.Equals(type, "light", StringComparison.Ordinal) ||
            string.Equals(type, "sign", StringComparison.Ordinal) ||
            string.Equals(type, "roof", StringComparison.Ordinal);

        public bool TryStageLocalDelta(StationLocalDeltaContext context, out IStationLocalRendererStage stage,
            out string fallbackReason) {
            stage = null;
            fallbackReason = null;
            if (context?.World == null || context.NextDocument == null) { fallbackReason = "no-world"; return false; }
            if (!states.TryGetValue(context.World, out var state) || state.Material == null) { fallbackReason = "no-state"; return false; }
            var delta = context.Delta;
            if (delta == null) { stage = new NoOpStage(); return true; }

            var grid = StationLevelGrid.FromDocument(context.NextDocument);
            var dirtyKeys = new HashSet<BucketKey>();
            var removedOrReplacedIds = new HashSet<string>(StringComparer.Ordinal);
            var addedOrUpdatedByBucket = new Dictionary<BucketKey, List<StationModuleRecord>>();
            var addedOrUpdatedIds = new HashSet<string>(StringComparer.Ordinal);
            List<(int Band, float X0, float Y0, float X1, float Y1)> lightDirtyBoxes = null;

            void AddLightDirtyRegion(StationModuleRecord src) {
                if (src == null) return;
                int band = StationModuleLevels.Band(grid, src.Z);
                float pad = string.Equals(src.Type, "roof", StringComparison.Ordinal)
                    ? 1f
                    : StationContactShadowLightField.LampReach + 1f;
                int w = Math.Max(1, Math.Max(src.Width, src.Depth));
                (lightDirtyBoxes ??= new List<(int, float, float, float, float)>(4)).Add(
                    (band, src.X - pad, src.Y - pad, src.X + w + pad, src.Y + w + pad));
            }

            void MarkUpdated(StationModuleRecord mod) {
                if (mod == null || !addedOrUpdatedIds.Add(mod.Id)) return;
                if (state.ModuleBuckets.TryGetValue(mod.Id, out var oldKey)) {
                    dirtyKeys.Add(oldKey);
                    removedOrReplacedIds.Add(mod.Id);
                }
                if (StationContactShadowRules.IsEligible(mod)) {
                    var nextKey = KeyOf(mod, grid);
                    dirtyKeys.Add(nextKey);
                    if (!addedOrUpdatedByBucket.TryGetValue(nextKey, out var list)) {
                        addedOrUpdatedByBucket[nextKey] = list = new List<StationModuleRecord>(2);
                    }
                    list.Add(mod);
                }
            }

            for (int i = 0; i < delta.RemovedModules.Count; i++) {
                var id = delta.RemovedModules[i];
                if (state.ModuleBuckets.TryGetValue(id, out var oldKey)) {
                    dirtyKeys.Add(oldKey);
                    removedOrReplacedIds.Add(id);
                }
                var prevMod = context.PrevIndex?.GetModule(id);
                if (prevMod != null && IsLightOrCoverModule(prevMod.Type)) AddLightDirtyRegion(prevMod);
            }
            for (int i = 0; i < delta.ChangedModules.Count; i++) {
                var mod = delta.ChangedModules[i];
                MarkUpdated(mod);
                if (mod != null && IsLightOrCoverModule(mod.Type)) {
                    AddLightDirtyRegion(mod);
                    var prevMod = context.PrevIndex?.GetModule(mod.Id);
                    if (prevMod != null) AddLightDirtyRegion(prevMod);
                }
            }
            if (lightDirtyBoxes != null && context.NextDocument.Modules != null) {
                var allModules = context.NextDocument.Modules;
                for (int i = 0; i < allModules.Count; i++) {
                    var mod = allModules[i];
                    if (mod == null || !StationContactShadowManager.IsEligible(mod)) continue;
                    int band = StationModuleLevels.Band(grid, mod.Z);
                    float mx = mod.X + .5f;
                    float my = mod.Y + .5f;
                    for (int r = 0; r < lightDirtyBoxes.Count; r++) {
                        var box = lightDirtyBoxes[r];
                        if (box.Band == band && mx >= box.X0 && mx <= box.X1 && my >= box.Y0 && my <= box.Y1) {
                            MarkUpdated(mod);
                            break;
                        }
                    }
                }
            }
            if (context.CeilingSupportChanged && context.TouchedCeilingColumns.Count > 0 && context.NextDocument.Modules != null) {
                var allModules = context.NextDocument.Modules;
                for (int i = 0; i < allModules.Count; i++) {
                    var mod = allModules[i];
                    if (mod == null || mod.Z < 0 || !StationContactShadowManager.IsEligible(mod)) continue;
                    if (context.TouchedCeilingColumns.Contains(StationLocalDeltaContext.PackColumn(mod.X, mod.Y))) {
                        MarkUpdated(mod);
                    }
                }
            }
            if (context.CityChanged && context.NextIndex != null) {
                foreach (var cityType in new[] { "guidepost", "exit", "busstop", "tvm", "gate" }) {
                    var list = context.NextIndex.ModulesOfType(cityType);
                    for (int i = 0; i < list.Count; i++) MarkUpdated(list[i]);
                }
            }
            if (dirtyKeys.Count == 0) {
                stage = new NoOpStage();
                return true;
            }

            var liveSun = RenderSettings.sun;
            bool activeSun = liveSun != null && liveSun.enabled && liveSun.gameObject.activeInHierarchy;
            var sunFwd = activeSun ? liveSun.transform.forward : StationRenderRig.KeyDirection;
            var sunInt = activeSun ? liveSun.intensity : StationRenderRig.KeyIntensity;
            bool needRebuildLightField = state.LightField == null ||
                lightDirtyBoxes != null ||
                context.CellsChanged ||
                (sunFwd - state.LightFieldSunForward).sqrMagnitude > 1e-6f ||
                Mathf.Abs(sunInt - state.LightFieldSunIntensity) > 1e-4f;
            var lightField = needRebuildLightField
                ? StationContactShadowLightField.Build(context.NextIndex)
                : state.LightField;
            if (needRebuildLightField) {
                state.LightField = lightField;
                state.LightFieldSunForward = sunFwd;
                state.LightFieldSunIntensity = sunInt;
            }
            stage = new StagedShadowDelta(state, lightField, dirtyKeys, removedOrReplacedIds, addedOrUpdatedByBucket);
            return true;
        }

        public void Release() {
            var dead = new List<StationWorldView>();
            foreach (var pair in states) {
                if (pair.Key != null && !pair.Key.IsDisposed) continue;
                var st = pair.Value;
                if (st != null) {
                    foreach (var bucket in st.Buckets.Values) {
                        if (st.Drawer != null && bucket.Batch != null) st.Drawer.Remove(bucket.Batch);
                        if (st.Drawer != null && bucket.CastBatch != null) st.Drawer.Remove(bucket.CastBatch);
                        if (bucket.ProxyMesh != null) DestroyAsset(bucket.ProxyMesh);
                        if (bucket.CastProxyMesh != null) DestroyAsset(bucket.CastProxyMesh);
                    }
                    if (st.Material != null) DestroyAsset(st.Material);
                    if (st.CastMaterial != null) DestroyAsset(st.CastMaterial);
                }
                dead.Add(pair.Key);
            }
            for (int i = 0; i < dead.Count; i++) states.Remove(dead[i]);
        }

        static BucketKey KeyOf(StationModuleRecord module, StationLevelGrid grid) =>
            new BucketKey(
                StationModuleLevels.Band(grid, module.Z),
                module.Z == StationViewFeature.GroundZ,
                ChunkCoord(module.X),
                ChunkCoord(module.Y));

        static Dictionary<BucketKey, List<StationModuleRecord>> GroupModules(
            IReadOnlyList<StationModuleRecord> modules, StationLevelGrid grid, HashSet<BucketKey> filter = null) {
            var result = new Dictionary<BucketKey, List<StationModuleRecord>>();
            if (modules == null) return result;
            for (int i = 0; i < modules.Count; i++) {
                var mod = modules[i];
                if (!StationContactShadowRules.IsEligible(mod)) continue;
                var key = KeyOf(mod, grid);
                if (filter != null && !filter.Contains(key)) continue;
                if (!result.TryGetValue(key, out var list)) result[key] = list = new List<StationModuleRecord>();
                list.Add(mod);
            }
            return result;
        }

        static BuiltBucket BuildBucketFromEntries(BucketKey key, Dictionary<string, ShadowEntry> entries,
            Material material, Material castMaterial, Transform parent, bool active) {
            if (entries == null || entries.Count == 0) return null;
            var quad = StationContactShadowAssets.QuadMesh();
            int count = entries.Count;
            var instances = new List<CombineInstance>(count);
            var instanceSources = new List<int>(count);
            var castInstances = new List<CombineInstance>(count);
            var castInstanceSources = new List<int>(count);
            var sourceIds = new string[count];
            var sourceBounds = new StationBox[count];
            var docMin = new Vector3(float.MaxValue, float.MaxValue, float.MaxValue);
            var docMax = new Vector3(float.MinValue, float.MinValue, float.MinValue);
            var worldBounds = new Bounds();
            bool hasWorldBounds = false;
            var castWorldBounds = new Bounds();
            bool hasCastWorldBounds = false;

            int i = 0;
            foreach (var kv in entries) {
                var entry = kv.Value;
                var docBox = entry.DocBox;
                instances.Add(new CombineInstance { mesh = quad, subMeshIndex = 0, transform = entry.Matrix });
                instanceSources.Add(i);
                sourceIds[i] = kv.Key;
                sourceBounds[i] = docBox;
                docMin = Vector3.Min(docMin, new Vector3((float)docBox.X0, (float)docBox.Y0, (float)docBox.Z0));
                docMax = Vector3.Max(docMax, new Vector3((float)docBox.X1, (float)docBox.Y1, (float)docBox.Z1));
                var wb = StationPrefabMeshTemplate.TransformBounds(quad.bounds, entry.Matrix);
                if (!hasWorldBounds) { worldBounds = wb; hasWorldBounds = true; }
                else worldBounds.Encapsulate(wb);
                if (entry.HasCast && castMaterial != null) {
                    castInstances.Add(new CombineInstance { mesh = quad, subMeshIndex = 0, transform = entry.CastMatrix });
                    castInstanceSources.Add(i);
                    var cwb = StationPrefabMeshTemplate.TransformBounds(quad.bounds, entry.CastMatrix);
                    if (!hasCastWorldBounds) { castWorldBounds = cwb; hasCastWorldBounds = true; }
                    else castWorldBounds.Encapsulate(cwb);
                }
                i++;
            }

            var go = new GameObject("contact-shadows-z" + key.Band + (key.GradeOwned ? "-grade" : "") +
                "-" + key.ChunkX + "," + key.ChunkY);
            go.SetActive(active);
            if (parent != null) go.transform.SetParent(parent, false);
            var proxyMesh = new Mesh { name = "contact-shadow-proxy" };
            proxyMesh.bounds = worldBounds;
            var filter = go.AddComponent<MeshFilter>();
            filter.sharedMesh = proxyMesh;
            var renderer = go.AddComponent<MeshRenderer>();
            renderer.sharedMaterial = material;
            renderer.shadowCastingMode = ShadowCastingMode.Off;
            renderer.receiveShadows = false;

            var batch = go.AddComponent<StationInstancedSurfaceBatch>();
            batch.ShadowCasting = ShadowCastingMode.Off;
            batch.Configure(quad, 0, renderer, worldBounds, instances, count, instanceSources);

            StationInstancedSurfaceBatch castBatch = null;
            Mesh castProxyMesh = null;
            if (castInstances.Count > 0 && castMaterial != null) {
                var castGo = new GameObject("cast");
                castGo.transform.SetParent(go.transform, false);
                castProxyMesh = new Mesh { name = "contact-shadow-cast-proxy" };
                castProxyMesh.bounds = castWorldBounds;
                var castFilter = castGo.AddComponent<MeshFilter>();
                castFilter.sharedMesh = castProxyMesh;
                var castRenderer = castGo.AddComponent<MeshRenderer>();
                castRenderer.sharedMaterial = castMaterial;
                castRenderer.shadowCastingMode = ShadowCastingMode.Off;
                castRenderer.receiveShadows = false;

                castBatch = castGo.AddComponent<StationInstancedSurfaceBatch>();
                castBatch.ShadowCasting = ShadowCastingMode.Off;
                castBatch.Configure(quad, 0, castRenderer, castWorldBounds, castInstances, count, castInstanceSources);
            }

            var aggregateBox = new StationBox(docMin.x, docMin.y, docMin.z, docMax.x, docMax.y, docMax.z);
            var bucket = new BuiltBucket {
                Key = key,
                View = go,
                Batch = batch,
                CastBatch = castBatch,
                ProxyMesh = proxyMesh,
                CastProxyMesh = castProxyMesh,
                Entries = entries,
                Record = new StationViewRecord {
                    Role = RoleName,
                    ModuleId = "",
                    Part = "contact-shadow-batch",
                    View = go,
                    Bounds = aggregateBox,
                    HasBounds = true,
                    LevelMin = key.Band,
                    LevelMax = key.Band,
                    LevelBands = new[] { key.Band },
                    SourceIds = sourceIds,
                    SourceBounds = sourceBounds,
                    GradeOwned = key.GradeOwned,
                },
            };
            for (int j = 0; j < sourceIds.Length; j++) bucket.ModuleIds.Add(sourceIds[j]);
            return bucket;
        }

        static void DestroyAsset(UnityEngine.Object asset) {
            if (asset == null) return;
            if (Application.isPlaying) UnityEngine.Object.Destroy(asset);
            else UnityEngine.Object.DestroyImmediate(asset);
        }
    }
}

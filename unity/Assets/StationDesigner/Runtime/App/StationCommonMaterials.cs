using System;
using System.Collections.Generic;
using Metro.App.Views;
using UnityEngine;

namespace Metro.App {
    /// <summary>
    /// Calibrated physically-based stainless steel surface presets shared across every promoted
    /// GLB prefab and procedural Unity station model. All presets share the same 1024x1024 #4
    /// hairline-brushed 304 stainless textures and <c>Metro/Station Finish</c> anisotropic shader
    /// (<c>StationStainless.hlsl</c>) so benches, gates, doors, PSDs, booths, lifts, stairs,
    /// escalators, trains, exits, signs, and wall cladding read as one coherent material family.
    /// </summary>
    public enum StationStainlessPreset {
        /// <summary>Primary #4 hairline-brushed 304 stainless steel (benches, frames, handrails, gates, posts).</summary>
        Brushed304 = 0,
        /// <summary>Softer satin 304 stainless sheet (bins, cabinet bodies, escalators, lifts, wall cladding).</summary>
        SatinSheet = 1,
        /// <summary>Architectural brushed stainless steel (curtain wall mullions, glazing posts, PSD jambs).</summary>
        Architectural = 2,
        /// <summary>Polished bright stainless / chrome fittings (faucets, flush valves, AC chrome, spider bolts).</summary>
        Chrome = 3,
        /// <summary>Double-sided brushed 304 stainless (train cabin interiors, thin double-sided exit trim).</summary>
        CabinDoubleSided = 4,
        /// <summary>Bright satin-brushed anodized architectural aluminum cladding (<c>wall.aluminum</c>).</summary>
        BrushedAluminum = 5,
        /// <summary>Dark brushed architectural / gunmetal steel plate (<c>ceil.steel</c>, ramp soffits, steel pillars).</summary>
        DarkBrushedSteel = 6,
    }

    /// <summary>
    /// Central common-materials registry and prefab material upgrader for Unity station models.
    ///
    /// Replaces scattered per-renderer material construction and ad-hoc prefab material patching
    /// with two clear ownership lifetimes:
    /// <list type="bullet">
    ///   <item><see cref="SharedStainless"/> / <see cref="ResolvePrefabPartMaterial"/> /
    ///   <see cref="UpgradePrefabHierarchy"/> return long-lived <see cref="HideFlags.HideAndDontSave"/>
    ///   shared materials for GPU instancing without mutating source prefab assets.</item>
    ///   <item><see cref="CreateStainless"/> / <see cref="ApplyStainless"/> create or configure
    ///   caller-owned materials for per-world palettes that destroy their slots on disposal.</item>
    /// </list>
    /// </summary>
    public static class StationCommonMaterials {
        public const string StainlessAlbedoPath = "StationStainless/brushed-albedo";
        public const string StainlessSurfacePath = "StationStainless/brushed-surface";

        /// <summary>Shader mode: object-space metric albedo + metric micro-surface.</summary>
        public const float StainlessModeMetric = 0f;
        /// <summary>Shader mode: mesh UV albedo + mesh UV micro-surface.</summary>
        public const float StainlessModeMeshUv = 1f;
        /// <summary>Shader mode: mesh UV authored albedo (e.g. modular LiftArt sheet panels) + metric micro-surface.</summary>
        public const float StainlessModeHybridPanel = 2f;

        static readonly int BaseMapId = Shader.PropertyToID("_BaseMap");
        static readonly int MainTexId = Shader.PropertyToID("_MainTex");
        static readonly int BaseColorId = Shader.PropertyToID("_BaseColor");
        static readonly int ColorId = Shader.PropertyToID("_Color");
        static readonly int FinishSurfaceId = Shader.PropertyToID("_FinishSurface");
        static readonly int MetallicId = Shader.PropertyToID("_Metallic");
        static readonly int SmoothnessId = Shader.PropertyToID("_Smoothness");
        static readonly int VertexColorWeightId = Shader.PropertyToID("_VertexColorWeight");
        static readonly int FixtureReflectionId = Shader.PropertyToID("_FixtureReflection");
        static readonly int StainlessParamsId = Shader.PropertyToID("_StainlessParams");
        static readonly int CullId = Shader.PropertyToID("_Cull");

        readonly struct StainlessSpec {
            public readonly string SharedName;
            public readonly Color Tint;
            public readonly float Metallic;
            public readonly float Smoothness;
            public readonly float Anisotropy;
            public readonly float TileDensity;
            public readonly float Strength;
            public readonly Vector4 FixtureReflection;
            public readonly bool DoubleSided;

            public StainlessSpec(
                string sharedName,
                Color tint,
                float metallic,
                float smoothness,
                float anisotropy,
                float tileDensity,
                float strength,
                Vector4 fixtureReflection,
                bool doubleSided = false) {
                SharedName = sharedName;
                Tint = tint;
                Metallic = metallic;
                Smoothness = smoothness;
                Anisotropy = anisotropy;
                TileDensity = tileDensity;
                Strength = strength;
                FixtureReflection = fixtureReflection;
                DoubleSided = doubleSided;
            }
        }

        static readonly StainlessSpec[] Specs = {
            // Brushed304
            new StainlessSpec(
                "station-stainless-304",
                new Color(1f, 1f, 1f, 1f),
                metallic: 0.93f,
                smoothness: 0.77f,
                anisotropy: 0.66f,
                tileDensity: 3.0f,
                strength: 1.00f,
                fixtureReflection: new Vector4(0.95f, 0.36f, 4f, 0f)),
            // SatinSheet
            new StainlessSpec(
                "station-stainless-satin",
                new Color(0.96f, 0.96f, 0.95f, 1f),
                metallic: 0.89f,
                smoothness: 0.72f,
                anisotropy: 0.58f,
                tileDensity: 2.6f,
                strength: 0.94f,
                fixtureReflection: new Vector4(0.95f, 0.38f, 4f, 0f)),
            // Architectural
            new StainlessSpec(
                "station-stainless-architectural",
                new Color(1f, 1f, 1f, 1f),
                metallic: 0.91f,
                smoothness: 0.75f,
                anisotropy: 0.62f,
                tileDensity: 2.4f,
                strength: 0.94f,
                fixtureReflection: new Vector4(0.95f, 0.38f, 4f, 0f)),
            // Chrome
            new StainlessSpec(
                "station-stainless-chrome",
                new Color(1f, 1f, 1f, 1f),
                metallic: 0.96f,
                smoothness: 0.86f,
                anisotropy: 0.32f,
                tileDensity: 3.4f,
                strength: 1.05f,
                fixtureReflection: new Vector4(0.98f, 0.24f, 4f, 0f)),
            // CabinDoubleSided
            new StainlessSpec(
                "station-stainless-cabin",
                new Color(0.97f, 0.98f, 0.99f, 1f),
                metallic: 0.91f,
                smoothness: 0.75f,
                anisotropy: 0.60f,
                tileDensity: 3.2f,
                strength: 0.96f,
                fixtureReflection: new Vector4(0.95f, 0.36f, 4f, 0f),
                doubleSided: true),
            // BrushedAluminum
            new StainlessSpec(
                "station-metal-aluminum",
                new Color(0.97f, 0.99f, 1.00f, 1f),
                metallic: 0.88f,
                smoothness: 0.69f,
                anisotropy: 0.54f,
                tileDensity: 2.6f,
                strength: 1.04f,
                fixtureReflection: new Vector4(0.86f, 0.46f, 4f, 0f)),
            // DarkBrushedSteel
            new StainlessSpec(
                "station-metal-steel",
                new Color(0.60f, 0.63f, 0.67f, 1f),
                metallic: 0.90f,
                smoothness: 0.72f,
                anisotropy: 0.60f,
                tileDensity: 2.0f,
                strength: 1.00f,
                fixtureReflection: new Vector4(0.90f, 0.42f, 4f, 0f),
                doubleSided: true),
        };

        static Texture2D cachedAlbedo;
        static Texture2D cachedSurface;
        static Texture2D cachedRampCladding;
        static Material sharedRampCladding;
        static readonly Material[] SharedSlots = new Material[Specs.Length];

        const int RampCladdingSize = 256;

        static float Hash2i(int x, int y) {
            unchecked {
                int h = (x * 374761393) + (y * 668265263);
                h = (h ^ (int)((uint)h >> 13)) * 1274126177;
                return (uint)(h ^ (int)((uint)h >> 16)) / 4294967296f;
            }
        }

        static byte ClampByte(float v) => v <= 0f ? (byte)0 : v >= 255f ? (byte)255 : (byte)Mathf.RoundToInt(v);

        /// <summary>
        /// Deterministic 256x256 sRGB repeating satin-brushed powder-coated dark steel
        /// cladding texture for stair soffits/stringers/landings and escalator trusses/undercrofts.
        /// Mirrors Web's <c>RampCladding.ts</c> pixel-for-pixel.
        /// </summary>
        public static Texture2D RampCladdingTexture() {
            if (cachedRampCladding) return cachedRampCladding;
            var tex = new Texture2D(RampCladdingSize, RampCladdingSize, TextureFormat.RGBA32, mipChain: true, linear: false) {
                name = "station-ramp-cladding",
                wrapMode = TextureWrapMode.Repeat,
                filterMode = FilterMode.Trilinear,
                anisoLevel = 8,
                hideFlags = HideFlags.HideAndDontSave,
            };
            var pixels = new Color32[RampCladdingSize * RampCladdingSize];
            const float tau = 2f * Mathf.PI;
            for (int y = 0; y < RampCladdingSize; y++) {
                float v = y / (float)RampCladdingSize;
                float rowA = (Hash2i(0, y) - 0.5f) * 14f;
                float rowB = (Hash2i(1, y >> 1) - 0.5f) * 8f;
                float rowC = (Hash2i(2, (y + 1) >> 2) - 0.5f) * 5f;
                float rowSum = rowA + rowB + rowC;
                for (int x = 0; x < RampCladdingSize; x++) {
                    float u = x / (float)RampCladdingSize;
                    float sheetWave =
                        Mathf.Sin(tau * (u + v)) * 7.0f +
                        Mathf.Cos(tau * (u * 2f - v)) * 4.5f +
                        Mathf.Sin(tau * (v * 3f + 0.35f)) * 3.5f;
                    float brush =
                        Mathf.Sin(tau * (v * 29f + u)) * 3.5f +
                        Mathf.Cos(tau * (v * 61f - u * 2f)) * 2.2f;
                    float micro = (Hash2i(x, y) - 0.5f) * 9f;
                    byte l = ClampByte(208f + sheetWave + rowSum + brush + micro);
                    pixels[y * RampCladdingSize + x] = new Color32(
                        ClampByte(l * 0.96f),
                        ClampByte(l * 0.99f),
                        ClampByte(l * 1.03f),
                        255);
                }
            }
            tex.SetPixels32(pixels);
            tex.Apply(updateMipmaps: true, makeNoLongerReadable: true);
            cachedRampCladding = tex;
            return tex;
        }

        /// <summary>Create a caller-owned dark architectural cladding material for vertical palettes.</summary>
        public static Material CreateRampCladding(Shader fallback = null, string name = "rampCladding") {
            var shader = fallback ?? Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Unlit/Texture") ?? Shader.Find("Sprites/Default");
            if (!shader) return null;
            var mat = new Material(shader) {
                name = string.IsNullOrEmpty(name) ? "rampCladding" : name,
                enableInstancing = true,
            };
            var tex = RampCladdingTexture();
            var col = (Color)new Color32(75, 83, 92, 255);
            if (mat.HasProperty(BaseMapId)) mat.SetTexture(BaseMapId, tex);
            if (mat.HasProperty(MainTexId)) mat.SetTexture(MainTexId, tex);
            mat.mainTexture = tex;
            if (mat.HasProperty(BaseColorId)) mat.SetColor(BaseColorId, col);
            if (mat.HasProperty(ColorId)) mat.SetColor(ColorId, col);
            else mat.color = col;
            if (mat.HasProperty(MetallicId)) mat.SetFloat(MetallicId, 0.14f);
            if (mat.HasProperty(SmoothnessId)) mat.SetFloat(SmoothnessId, 0.48f);
            return mat;
        }

        /// <summary>Shared GPU-instanced dark architectural cladding material for promoted prefabs.</summary>
        public static Material SharedRampCladding() {
            if (sharedRampCladding) return sharedRampCladding;
            var mat = CreateRampCladding(null, "station-ramp-cladding");
            if (!mat) return null;
            mat.hideFlags = HideFlags.HideAndDontSave;
            sharedRampCladding = mat;
            return mat;
        }

        /// <summary>Upgrade an imported <c>rampCladding</c> material slot to the shared textured material.</summary>
        public static Material ResolveRampCladdingMaterial(Material source) {
            if (!source || source.renderQueue >= StationGlass.TransparentQueue) return source;
            if (string.Equals(CleanMaterialName(source), "rampCladding", StringComparison.OrdinalIgnoreCase)) {
                return SharedRampCladding() ?? source;
            }
            return source;
        }

        /// <summary>Shared 1024x1024 sRGB #4 hairline-brushed 304 stainless albedo texture.</summary>
        public static Texture2D StainlessAlbedoMap() {
            if (!cachedAlbedo) cachedAlbedo = Resources.Load<Texture2D>(StainlessAlbedoPath);
            return cachedAlbedo;
        }

        /// <summary>Shared 1024x1024 linear packed normal-slope (RG), roughness (B), cavity (A) texture.</summary>
        public static Texture2D StainlessSurfaceMap() {
            if (!cachedSurface) cachedSurface = Resources.Load<Texture2D>(StainlessSurfacePath);
            return cachedSurface;
        }

        static StainlessSpec SpecOf(StationStainlessPreset preset) {
            int idx = (int)preset;
            return idx >= 0 && idx < Specs.Length ? Specs[idx] : Specs[0];
        }

        static Shader StationFinishShaderOrFallback(Shader fallback) {
            var finish = StationFinishLibrary.FindShader();
            if (finish && finish.name == StationFinishLibrary.StationShaderName) return finish;
            return fallback ?? finish;
        }

        /// <summary>
        /// Long-lived shared <c>Metro/Station Finish</c> stainless steel material for GPU instancing
        /// and prefab batching. Callers must never destroy this material.
        /// </summary>
        public static Material SharedStainless(StationStainlessPreset preset = StationStainlessPreset.Brushed304) {
            int idx = (int)preset;
            if (idx < 0 || idx >= SharedSlots.Length) idx = 0;
            if (SharedSlots[idx]) return SharedSlots[idx];
            var shader = StationFinishLibrary.FindShader();
            if (!shader || shader.name != StationFinishLibrary.StationShaderName) return null;
            var spec = Specs[idx];
            var mat = new Material(shader) {
                name = spec.SharedName,
                hideFlags = HideFlags.HideAndDontSave,
                enableInstancing = true,
            };
            ApplyStainless(mat, preset, tint: null, preserveBaseMap: false, doubleSided: spec.DoubleSided);
            SharedSlots[idx] = mat;
            return mat;
        }

        /// <summary>
        /// Create a fresh caller-owned stainless steel material for per-world palettes that
        /// dispose their materials on world teardown. When <paramref name="customBaseMap"/> is
        /// provided (e.g. modular <see cref="LiftArt"/> steel cladding panels), hybrid mode
        /// keeps the authored UV albedo while projecting crisp metric #4 micro-grooves.
        /// </summary>
        public static Material CreateStainless(
            Shader fallback,
            string name,
            StationStainlessPreset preset = StationStainlessPreset.Brushed304,
            Color? tint = null,
            Texture customBaseMap = null,
            bool? doubleSided = null,
            float? tileDensityOverride = null) {
            var shader = StationFinishShaderOrFallback(fallback);
            if (!shader) return null;
            var spec = SpecOf(preset);
            var mat = new Material(shader) {
                name = string.IsNullOrEmpty(name) ? spec.SharedName : name,
                enableInstancing = true,
            };
            if (customBaseMap) {
                if (mat.HasProperty(BaseMapId)) mat.SetTexture(BaseMapId, customBaseMap);
                if (mat.HasProperty(MainTexId)) mat.SetTexture(MainTexId, customBaseMap);
                mat.mainTexture = customBaseMap;
            }
            ApplyStainless(
                mat,
                preset,
                tint: tint,
                preserveBaseMap: customBaseMap != null,
                doubleSided: doubleSided ?? spec.DoubleSided,
                tileDensityOverride: tileDensityOverride);
            return mat;
        }

        /// <summary>
        /// Configure an existing <c>Metro/Station Finish</c> material with a calibrated stainless
        /// steel preset. When <paramref name="preserveBaseMap"/> is true, keeps the material's
        /// current <c>_BaseMap</c> and activates hybrid UV-albedo + metric-surface mode.
        /// </summary>
        public static bool ApplyStainless(
            Material target,
            StationStainlessPreset preset = StationStainlessPreset.Brushed304,
            Color? tint = null,
            bool preserveBaseMap = false,
            bool? doubleSided = null,
            float? tileDensityOverride = null) {
            if (!target) return false;
            var spec = SpecOf(preset);
            var albedo = StainlessAlbedoMap();
            var surface = StainlessSurfaceMap();
            bool hasStainless = target.HasProperty(StainlessParamsId) && surface != null;

            if (!preserveBaseMap && albedo) {
                if (target.HasProperty(BaseMapId)) target.SetTexture(BaseMapId, albedo);
                if (target.HasProperty(MainTexId)) target.SetTexture(MainTexId, albedo);
                target.mainTexture = albedo;
            }
            if (hasStainless && target.HasProperty(FinishSurfaceId)) {
                target.SetTexture(FinishSurfaceId, surface);
                target.EnableKeyword("_STATION_SURFACE_MAP");
            }

            Color col = tint ?? spec.Tint;
            if (target.HasProperty(BaseColorId)) target.SetColor(BaseColorId, col);
            if (target.HasProperty(ColorId)) target.SetColor(ColorId, col);
            else target.color = col;

            if (target.HasProperty(MetallicId)) target.SetFloat(MetallicId, hasStainless ? spec.Metallic : 0.30f);
            if (target.HasProperty(SmoothnessId)) target.SetFloat(SmoothnessId, hasStainless ? spec.Smoothness : 0.65f);
            if (target.HasProperty(VertexColorWeightId)) target.SetFloat(VertexColorWeightId, 0f);
            if (target.HasProperty(FixtureReflectionId)) target.SetVector(FixtureReflectionId, spec.FixtureReflection);

            if (hasStainless) {
                float density = tileDensityOverride ?? spec.TileDensity;
                float mode = preserveBaseMap ? StainlessModeHybridPanel : StainlessModeMetric;
                target.SetVector(StainlessParamsId, new Vector4(spec.Strength, spec.Anisotropy, density, mode));
            }
            if (doubleSided ?? spec.DoubleSided) {
                if (target.HasProperty(CullId)) target.SetFloat(CullId, 0f);
                target.doubleSidedGI = true;
            }
            target.EnableKeyword("_ENVIRONMENTREFLECTIONS_OFF");
            target.enableInstancing = true;
            return hasStainless;
        }

        /// <summary>
        /// Disable stainless shading on a cloned material (used when city-specific paint styles or
        /// solid overrides repurpose a material that may have come from a stainless slot).
        /// </summary>
        public static void ClearStainless(Material target) {
            if (!target) return;
            if (target.HasProperty(StainlessParamsId)) target.SetVector(StainlessParamsId, Vector4.zero);
            if (target.HasProperty(FinishSurfaceId)) target.SetTexture(FinishSurfaceId, null);
            target.DisableKeyword("_STATION_SURFACE_MAP");
        }

        /// <summary>Clean a Unity material name by stripping trailing <c>" (Instance)"</c>.</summary>
        public static string CleanMaterialName(Material mat) {
            if (!mat || string.IsNullOrEmpty(mat.name)) return "";
            string n = mat.name;
            const string inst = " (Instance)";
            if (n.EndsWith(inst, StringComparison.Ordinal)) n = n.Substring(0, n.Length - inst.Length);
            return n.Trim();
        }

        /// <summary>
        /// True when <paramref name="material"/> is either already shaded with the station's
        /// brushed stainless pipeline or is a recognized imported stainless steel material slot.
        /// </summary>
        public static bool IsStainlessMaterial(Material material) {
            if (!material) return false;
            if (material.HasProperty(StainlessParamsId) && material.GetVector(StainlessParamsId).x > 0.5f) return true;
            return TryClassifyImportedStainless(material, out _);
        }

        /// <summary>
        /// Classify an opaque imported glTF material slot into a calibrated
        /// <see cref="StationStainlessPreset"/>. Excludes dark structural steel (<c>darkSteel</c>),
        /// painted fences (<c>steelBlueFence</c>), brass/copper/champagne trim, and transparent glass.
        /// </summary>
        public static bool TryClassifyImportedStainless(Material source, out StationStainlessPreset preset) {
            preset = StationStainlessPreset.Brushed304;
            if (!source || source.renderQueue >= StationGlass.TransparentQueue) return false;
            if (source.HasProperty(StainlessParamsId) && source.GetVector(StainlessParamsId).x > 0.5f) return false;

            string name = CleanMaterialName(source);
            if (name.Length == 0) return false;

            // Primary #4 brushed 304 stainless slots across 160+ promoted GLBs.
            if (string.Equals(name, "steel", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(name, "gateSteel", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(name, "finish_wall_stainless", StringComparison.OrdinalIgnoreCase)) {
                preset = StationStainlessPreset.Brushed304;
                return true;
            }

            // Satin 304 stainless sheet & architectural silver stainless slots.
            if (string.Equals(name, "binSteel", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(name, "machineSteel", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(name, "ac-galvanized", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(name, "rechargeSilver", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(name, "rechargeHardware", StringComparison.OrdinalIgnoreCase) ||
                name.StartsWith("liftSteel", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(name, "cityExit_bcc1bf", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(name, "cityExit_bbc3c5", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(name, "cityExit_b8bfc0", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(name, "cityExit_ced3d0", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(name, "cityExit_bfc5c6", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(name, "cityExit_b8bdbd", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(name, "busstop_chengdu_frame", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(name, "busstop_shanghai_frame", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(name, "busstop_chongqing_frame", StringComparison.OrdinalIgnoreCase)) {
                preset = StationStainlessPreset.SatinSheet;
                return true;
            }

            // Double-sided brushed stainless (train cabin handrails/poles/bulkheads, thin guidepost silver).
            if (string.Equals(name, "cabinBrushedMetal", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(name, "guidePart_c7cece", StringComparison.OrdinalIgnoreCase)) {
                preset = StationStainlessPreset.CabinDoubleSided;
                return true;
            }

            // Polished stainless / chrome fittings (faucets, flush pipes, AC chrome, gate hardware, fire cabinet hardware, busstop spider bolts).
            if (string.Equals(name, "ac-chrome", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(name, "fire-chrome", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(name, "gateChrome", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(name, "fixture_cbd4d9", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(name, "fixture_d1d8df", StringComparison.OrdinalIgnoreCase) ||
                (name.StartsWith("busstop_", StringComparison.OrdinalIgnoreCase) &&
                 name.EndsWith("_bolt", StringComparison.OrdinalIgnoreCase))) {
                preset = StationStainlessPreset.Chrome;
                return true;
            }

            return false;
        }

        /// <summary>
        /// Resolve an imported stainless steel material slot to its shared physically-based
        /// replacement, or return <paramref name="source"/> unchanged.
        /// </summary>
        public static Material ResolveStainlessMaterial(Material source) {
            if (!TryClassifyImportedStainless(source, out var preset)) return source;
            return SharedStainless(preset) ?? source;
        }

        static readonly Dictionary<Material, Material> outdoorSurfaceCache = new Dictionary<Material, Material>();
        static readonly Dictionary<(Material, bool), Material> nightLitCache = new Dictionary<(Material, bool), Material>();
        static Shader cachedSectionLitShader;

        /// <summary>
        /// Resolve <c>Metro/Station Section Lit</c> (URP Lit + section clipping + indoor/outdoor
        /// night light fields) so opaque models, passengers, and procedural equipment receive
        /// the same camera-independent night illumination as station walls and floors.
        /// </summary>
        public static Shader FindSectionLitShader() {
            if (cachedSectionLitShader != null) return cachedSectionLitShader;
            cachedSectionLitShader = Resources.Load<Shader>("StationSectionLit")
                ?? Shader.Find("Metro/Station Section Lit");
            return cachedSectionLitShader;
        }

        /// <summary>
        /// True when <paramref name="source"/> disables backface culling via URP/glTFast (<c>_Cull == 0</c>)
        /// or legacy/custom shaders (<c>_CullMode == 0</c>).
        /// </summary>
        public static bool IsDoubleSidedSource(Material source) {
            if (!source) return false;
            if (source.HasProperty(CullId)) return source.GetFloat(CullId) < 0.5f;
            if (source.HasProperty("_CullMode")) return source.GetFloat("_CullMode") < 0.5f;
            return false;
        }

        /// <summary>
        /// Convert opaque imported <c>Shader Graphs/glTF-pbrMetallicRoughness</c> and
        /// <c>Universal Render Pipeline/Lit</c> materials into cached night-field-aware
        /// materials (<c>Metro/Station Section Lit</c>, or <c>Metro/Station Finish</c> when
        /// vertex colors are present without emission/normal maps) without mutating source
        /// prefab assets. Transparent, alpha-tested, glass, unlit, and already-upgraded
        /// materials are returned unchanged.
        /// </summary>
        public static Material ResolveNightLitMaterial(Material source, bool hasVertexColors = false) {
            if (!source || source.shader == null) return source;
            string shaderName = source.shader.name;
            bool isGltf = string.Equals(shaderName, "Shader Graphs/glTF-pbrMetallicRoughness", StringComparison.Ordinal);
            bool isUrpLit = !isGltf && string.Equals(shaderName, "Universal Render Pipeline/Lit", StringComparison.Ordinal);
            if (!isGltf && !isUrpLit) return source;

            // Leave transparent glass/decals and alpha-tested foliage untouched on their authored shader.
            if (source.renderQueue >= 2450 ||
                source.IsKeywordEnabled("_ALPHATEST_ON") ||
                source.IsKeywordEnabled("_SURFACE_TYPE_TRANSPARENT") ||
                string.Equals(source.GetTag("RenderType", false), "Transparent", StringComparison.OrdinalIgnoreCase)) {
                return source;
            }
            if (isUrpLit && source.HasProperty("_Surface") && source.GetFloat("_Surface") > 0.5f) return source;

            var cacheKey = (source, isGltf && hasVertexColors);
            if (nightLitCache.TryGetValue(cacheKey, out var cached) && cached != null) return cached;

            if (isUrpLit) {
                var sectionLit = FindSectionLitShader();
                if (sectionLit == null || !sectionLit.isSupported) return source;
                var mat = new Material(source) {
                    name = CleanMaterialName(source),
                    shader = sectionLit,
                    hideFlags = HideFlags.HideAndDontSave,
                    enableInstancing = true,
                };
                nightLitCache[cacheKey] = mat;
                return mat;
            }

            // Imported glTF PBR material: inspect optional emission/normal/occlusion maps.
            Color emissiveColor = source.HasProperty("emissiveFactor") ? source.GetColor("emissiveFactor") : Color.black;
            Texture emissiveTex = source.HasProperty("emissiveTexture") ? source.GetTexture("emissiveTexture") : null;
            bool hasEmission = emissiveTex != null || emissiveColor.r > 0.001f || emissiveColor.g > 0.001f || emissiveColor.b > 0.001f;
            Texture normalTex = source.HasProperty("normalTexture") ? source.GetTexture("normalTexture") : null;
            Texture occTex = source.HasProperty("occlusionTexture") ? source.GetTexture("occlusionTexture") : null;
            bool doubleSided = IsDoubleSidedSource(source);

            // Vertex-colored glTF meshes without emission or normal maps (clothing shelves, stairs,
            // city exits) route through Metro/Station Finish so COLOR_0 multiplies albedo cleanly.
            if (hasVertexColors && !hasEmission && normalTex == null) {
                var finishShader = StationFinishLibrary.FindShader();
                if (finishShader != null && finishShader.isSupported) {
                    var mat = new Material(finishShader) {
                        name = CleanMaterialName(source),
                        hideFlags = HideFlags.HideAndDontSave,
                        enableInstancing = true,
                    };
                    if (source.HasProperty("baseColorFactor")) mat.SetColor(BaseColorId, source.GetColor("baseColorFactor"));
                    else mat.SetColor(BaseColorId, Color.white);
                    if (source.HasProperty("baseColorTexture")) {
                        var tex = source.GetTexture("baseColorTexture");
                        if (tex != null) {
                            mat.SetTexture(BaseMapId, tex);
                            mat.SetTextureScale(BaseMapId, source.GetTextureScale("baseColorTexture"));
                            mat.SetTextureOffset(BaseMapId, source.GetTextureOffset("baseColorTexture"));
                        }
                    }
                    if (mat.HasProperty(MetallicId))
                        mat.SetFloat(MetallicId, source.HasProperty("metallicFactor") ? source.GetFloat("metallicFactor") : 0f);
                    if (mat.HasProperty(SmoothnessId)) {
                        float rough = source.HasProperty("roughnessFactor") ? source.GetFloat("roughnessFactor") : 0.85f;
                        mat.SetFloat(SmoothnessId, Mathf.Clamp01(1f - rough));
                    }
                    if (mat.HasProperty(VertexColorWeightId)) mat.SetFloat(VertexColorWeightId, 1f);
                    if (mat.HasProperty(FixtureReflectionId)) mat.SetVector(FixtureReflectionId, Vector4.zero);
                    if (doubleSided) {
                        if (mat.HasProperty(CullId)) mat.SetFloat(CullId, 0f);
                        mat.doubleSidedGI = true;
                    }
                    mat.EnableKeyword("_ENVIRONMENTREFLECTIONS_OFF");
                    nightLitCache[cacheKey] = mat;
                    return mat;
                }
            }

            var litShader = FindSectionLitShader();
            if (litShader == null || !litShader.isSupported) return source;
            var converted = new Material(litShader) {
                name = CleanMaterialName(source),
                hideFlags = HideFlags.HideAndDontSave,
                enableInstancing = true,
            };
            if (source.HasProperty("baseColorFactor")) converted.SetColor(BaseColorId, source.GetColor("baseColorFactor"));
            else converted.SetColor(BaseColorId, Color.white);
            if (source.HasProperty("baseColorTexture")) {
                var tex = source.GetTexture("baseColorTexture");
                if (tex != null) {
                    converted.SetTexture(BaseMapId, tex);
                    converted.SetTextureScale(BaseMapId, source.GetTextureScale("baseColorTexture"));
                    converted.SetTextureOffset(BaseMapId, source.GetTextureOffset("baseColorTexture"));
                }
            }
            if (converted.HasProperty(MetallicId))
                converted.SetFloat(MetallicId, source.HasProperty("metallicFactor") ? source.GetFloat("metallicFactor") : 0f);
            if (converted.HasProperty(SmoothnessId)) {
                float rough = source.HasProperty("roughnessFactor") ? source.GetFloat("roughnessFactor") : 0.85f;
                converted.SetFloat(SmoothnessId, Mathf.Clamp01(1f - rough));
            }
            if (normalTex != null && converted.HasProperty("_BumpMap")) {
                converted.SetTexture("_BumpMap", normalTex);
                if (source.HasProperty("normalTextureScale") && converted.HasProperty("_BumpScale"))
                    converted.SetFloat("_BumpScale", source.GetFloat("normalTextureScale"));
                converted.EnableKeyword("_NORMALMAP");
            }
            if (occTex != null && converted.HasProperty("_OcclusionMap")) {
                converted.SetTexture("_OcclusionMap", occTex);
                if (source.HasProperty("occlusionTextureStrength") && converted.HasProperty("_OcclusionStrength"))
                    converted.SetFloat("_OcclusionStrength", source.GetFloat("occlusionTextureStrength"));
                converted.EnableKeyword("_OCCLUSIONMAP");
            }
            if (hasEmission && converted.HasProperty("_EmissionColor")) {
                converted.SetColor("_EmissionColor", emissiveColor);
                if (emissiveTex != null && converted.HasProperty("_EmissionMap"))
                    converted.SetTexture("_EmissionMap", emissiveTex);
                converted.EnableKeyword("_EMISSION");
            }
            if (doubleSided) {
                if (converted.HasProperty(CullId)) converted.SetFloat(CullId, 0f);
                converted.doubleSidedGI = true;
            }
            converted.EnableKeyword("_ENVIRONMENTREFLECTIONS_OFF");
            nightLitCache[cacheKey] = converted;
            return converted;
        }

        /// <summary>
        /// Convert imported glTF <c>outdoorSurface</c> (sidewalk/lawn paving) and <c>tactile</c>
        /// materials to <c>Metro/Station Finish</c> so GPU-instanced outdoor paving shares the
        /// world-space outdoor night light field (<c>_StationOutdoorLightField</c>) and cutaway
        /// clipping at any distance without mutating shared prefab assets.
        /// </summary>
        public static Material ResolveOutdoorSurfaceMaterial(Material source) {
            if (!source || source.shader == null || source.shader.name != "Shader Graphs/glTF-pbrMetallicRoughness")
                return source;
            string name = CleanMaterialName(source);
            bool isOutdoorSurface = string.Equals(name, "outdoorSurface", StringComparison.Ordinal);
            bool isTactile = !isOutdoorSurface &&
                (string.Equals(name, "tactile", StringComparison.Ordinal) ||
                 name.StartsWith("tactile-", StringComparison.Ordinal));
            if (!isOutdoorSurface && !isTactile) return source;

            if (outdoorSurfaceCache.TryGetValue(source, out var cached) && cached != null) return cached;
            var shader = StationFinishLibrary.FindShader();
            if (shader == null || !shader.isSupported) return source;

            var mat = new Material(shader) {
                name = name + " (station-finish)",
                hideFlags = HideFlags.HideAndDontSave,
                enableInstancing = true,
            };
            if (source.HasProperty("baseColorFactor")) mat.SetColor("_BaseColor", source.GetColor("baseColorFactor"));
            else if (source.HasProperty("_BaseColor")) mat.SetColor("_BaseColor", source.GetColor("_BaseColor"));
            else mat.SetColor("_BaseColor", Color.white);

            if (source.HasProperty("baseColorTexture")) {
                var tex = source.GetTexture("baseColorTexture");
                if (tex != null) mat.SetTexture("_BaseMap", tex);
            }
            if (mat.HasProperty("_Metallic"))
                mat.SetFloat("_Metallic", source.HasProperty("metallicFactor") ? source.GetFloat("metallicFactor") : 0f);
            if (mat.HasProperty("_Smoothness")) {
                float rough = source.HasProperty("roughnessFactor") ? source.GetFloat("roughnessFactor") : 0.85f;
                mat.SetFloat("_Smoothness", Mathf.Clamp01(1f - rough));
            }
            if (mat.HasProperty("_VertexColorWeight")) mat.SetFloat("_VertexColorWeight", isOutdoorSurface ? 1f : 0f);
            if (mat.HasProperty("_FixtureReflection")) mat.SetVector("_FixtureReflection", Vector4.zero);
            mat.EnableKeyword("_ENVIRONMENTREFLECTIONS_OFF");
            outdoorSurfaceCache[source] = mat;
            return mat;
        }

        /// <summary>
        /// Single common-materials resolver for one batched prefab sub-mesh part: resolves
        /// emissive luminaire bulb materials, stainless steel, ramp cladding, and outdoor paving.
        /// </summary>
        public static Material ResolvePrefabPartMaterial(
            string prefabName,
            string nodeName,
            Vector3 partBoundsSize,
            Material source,
            bool hasVertexColors = false) {
            if (!source) return source;
            var mat = string.IsNullOrEmpty(prefabName)
                ? source
                : StationBulbMaterials.ResolvePartMaterial(prefabName, nodeName, partBoundsSize, source);
            mat = ResolveOutdoorSurfaceMaterial(ResolveRampCladdingMaterial(ResolveStainlessMaterial(mat)));
            return ResolveNightLitMaterial(mat, hasVertexColors);
        }

        /// <summary>
        /// Upgrade all common materials (luminaire bulbs when <paramref name="prefabName"/> is
        /// given, every imported stainless steel slot, and opaque night-field lighting) on an
        /// instantiated prefab hierarchy without mutating source prefab assets.
        /// </summary>
        public static void UpgradePrefabHierarchy(GameObject instance, string prefabName = null) {
            if (!instance) return;
            if (!string.IsNullOrEmpty(prefabName)) {
                StationBulbMaterials.UpgradeHierarchy(prefabName, instance);
            }
            var renderers = instance.GetComponentsInChildren<MeshRenderer>(includeInactive: true);
            for (int i = 0; i < renderers.Length; i++) {
                var mr = renderers[i];
                if (!mr) continue;
                var mats = mr.sharedMaterials;
                if (mats == null || mats.Length == 0) continue;
                var mf = mr.GetComponent<MeshFilter>();
                var sharedMesh = mf != null ? mf.sharedMesh : null;
                bool hasVertexColors = sharedMesh != null &&
                    sharedMesh.HasVertexAttribute(UnityEngine.Rendering.VertexAttribute.Color);
                bool changed = false;
                for (int s = 0; s < mats.Length; s++) {
                    var replaced = ResolveOutdoorSurfaceMaterial(ResolveRampCladdingMaterial(ResolveStainlessMaterial(mats[s])));
                    replaced = ResolveNightLitMaterial(replaced, hasVertexColors);
                    if (!ReferenceEquals(replaced, mats[s])) {
                        mats[s] = replaced;
                        changed = true;
                    }
                }
                if (changed) mr.sharedMaterials = mats;
            }
        }
    }
}

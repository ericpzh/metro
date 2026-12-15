using System;
using Metro.App.Views;
using UnityEngine;

namespace Metro.App {
    /// <summary>The UV-space finish shared by station glazing and its structural fittings.</summary>
    internal static class StationGlazing {
        const string BaseMap = "_BaseMap";
        public const float ScreenOpacity = .64f;
        static readonly Color32 ClearTint = new Color32(214, 220, 217, 255);
        static readonly Color32 ScreenTint = new Color32(111, 117, 114, 255);
        static readonly Color32 CurtainOuterTint = new Color32(204, 224, 226, 255);
        static readonly Color32 CurtainInnerTint = new Color32(160, 204, 196, 255);
        static readonly Color32 CurtainSteelTint = new Color32(202, 208, 216, 255);
        static readonly Color32 CurtainCapTint = new Color32(92, 102, 117, 255);
        static readonly Color32 CurtainGasketTint = new Color32(23, 26, 31, 255);
        static readonly Color32 CurtainSpacerTint = new Color32(43, 50, 59, 255);
        static readonly Color32 MirrorTint = new Color32(242, 247, 246, 255);
        static Texture2D curtainBrushedTexture;

        public static Material Pane(Shader fallback, string name, float opacity, bool platformScreen = false, Color? authoredTint = null) {
            var shader = StationFinishLibrary.FindShader() ?? fallback;
            Color tint = authoredTint ?? (platformScreen ? ScreenTint : ClearTint);
            var pane = StationGlass.Create(shader, name, tint, opacity, .94f);
            SetMap(pane, "pane");
            if (pane.HasProperty("_VertexColorWeight")) pane.SetFloat("_VertexColorWeight", 0f);
            if (pane.HasProperty("_FixtureReflection"))
                pane.SetVector("_FixtureReflection", new Vector4(.88f, .38f, 3f, 0f));
            if (pane.HasProperty("_GlassOptics")) {
                // Fresnel reflectance, grazing strength, and the visible tint of the glass film.
                pane.SetVector("_GlassOptics", platformScreen
                    ? new Vector4(.12f, .84f, .032f, 1f) : new Vector4(.055f, .74f, .15f, 1f));
                // Each generated pane is a thin solid. Use the visible side of the sheet once.
                if (pane.HasProperty("_Cull")) pane.SetFloat("_Cull", 2f);
            }
            pane.EnableKeyword("_ENVIRONMENTREFLECTIONS_OFF");
            return pane;
        }

        /// <summary>
        /// Train car window glazing: behaves as standard reflective glazing in daylight and
        /// transmits warm interior cabin lighting through the windows at dusk/night and in dark tunnels.
        /// </summary>
        public static Material TrainPane(Shader fallback, string name, float opacity) {
            var pane = Pane(fallback, name, opacity, platformScreen: false, authoredTint: null);
            if (pane.HasProperty("_ShowcaseLight")) {
                pane.SetVector("_ShowcaseLight", new Vector4(0.96f, 0.80f, 0.54f, 1f));
            }
            return pane;
        }

        /// <summary>
        /// Crystal-clear refrigerated showcase door glass for vending machines. Uses
        /// <c>Metro/Station Finish</c> optical glass compositing so stock behind the pane
        /// stays vivid and legible with gentle grazing/ceiling sheen and zero point-light glare.
        /// </summary>
        public static Material ShowcasePane(Shader fallback, string name) {
            var shader = StationFinishLibrary.FindShader() ?? fallback;
            var pane = StationGlass.Create(shader, name, new Color32(216, 232, 238, 255), 0.14f, 0.92f, doubleSided: true);
            SetMap(pane, "pane");
            if (pane.HasProperty("_VertexColorWeight")) pane.SetFloat("_VertexColorWeight", 0f);
            if (pane.HasProperty("_FixtureReflection"))
                pane.SetVector("_FixtureReflection", new Vector4(0.42f, 0.44f, 3f, 0f));
            if (pane.HasProperty("_GlassOptics"))
                pane.SetVector("_GlassOptics", new Vector4(0.032f, 0.46f, 0.58f, 1f));
            if (pane.HasProperty("_Cull")) pane.SetFloat("_Cull", 0f);
            pane.EnableKeyword("_ENVIRONMENTREFLECTIONS_OFF");
            return pane;
        }

        /// <summary>
        /// Outward faces of a double-layer architectural IGU (玻璃幕墙 / 玻璃板). Uses crisp
        /// planar mirror + local cubemap + ceiling fixture reflections with single-sided culling
        /// so only the viewer-facing outer glass sheet draws — zero double-vision ghosting.
        /// </summary>
        public static Material CurtainPaneOuter(Shader fallback, string name) {
            var pane = Pane(fallback, name, .21f, platformScreen: false, authoredTint: CurtainOuterTint);
            if (pane.HasProperty("_FixtureReflection"))
                pane.SetVector("_FixtureReflection", new Vector4(.95f, .32f, 3f, 0f));
            if (pane.HasProperty("_GlassOptics"))
                pane.SetVector("_GlassOptics", new Vector4(.085f, .84f, .16f, 1f));
            if (pane.HasProperty("_Cull")) pane.SetFloat("_Cull", 2f);
            return pane;
        }

        /// <summary>
        /// Inner cavity faces and cut-glass perimeter edges of the double-layer architectural IGU.
        /// Keeps `_GlassOptics.w = 1` so it clips cleanly during reflection capture while adding
        /// subtle cool-green tempered glass depth without double-image ghosting.
        /// </summary>
        public static Material CurtainPaneInner(Shader fallback, string name) {
            var shader = StationFinishLibrary.FindShader() ?? fallback;
            var inner = StationGlass.Create(shader, name, CurtainInnerTint, .14f, .92f);
            SetMap(inner, "pane");
            if (inner.HasProperty("_VertexColorWeight")) inner.SetFloat("_VertexColorWeight", 0f);
            if (inner.HasProperty("_FixtureReflection"))
                inner.SetVector("_FixtureReflection", new Vector4(.28f, .55f, 3f, 0f));
            if (inner.HasProperty("_GlassOptics")) {
                inner.SetVector("_GlassOptics", new Vector4(.014f, .18f, .28f, 1f));
                if (inner.HasProperty("_Cull")) inner.SetFloat("_Cull", 2f);
            }
            inner.EnableKeyword("_ENVIRONMENTREFLECTIONS_OFF");
            return inner;
        }

        /// <summary>
        /// Physically-based brushed 304 stainless steel for 3D curtain mullions and transoms.
        /// Delegates to <see cref="StationCommonMaterials"/> so curtain walls share the exact
        /// same surface calibration as all other stainless steel station models.
        /// </summary>
        public static Material CurtainSteel(Shader fallback, string name) {
            var mat = StationCommonMaterials.CreateStainless(fallback, name, StationStainlessPreset.Architectural);
            if (mat) return mat;
            var shader = StationFinishLibrary.FindShader() ?? fallback;
            mat = new Material(shader) { name = name, color = CurtainSteelTint };
            ApplyCurtainMetal(mat, CurtainBrushedMap(), metallic: .44f, smoothness: .68f,
                reflection: new Vector4(.90f, .48f, 4f, 0f), tiling: 2f);
            return mat;
        }

        /// <summary>
        /// Anodized charcoal-slate exterior pressure plate and stepped cover cap for 玻璃幕墙 / 玻璃板.
        /// </summary>
        public static Material CurtainCap(Shader fallback, string name) {
            var shader = StationFinishLibrary.FindShader() ?? fallback;
            var mat = new Material(shader) { name = name, color = CurtainCapTint };
            ApplyCurtainMetal(mat, CurtainBrushedMap(), metallic: .38f, smoothness: .76f,
                reflection: new Vector4(.92f, .40f, 4f, 0f), tiling: 2f);
            return mat;
        }

        /// <summary>Matte dark EPDM thermal-break core, perimeter glazing gaskets and weld-gap backing.</summary>
        public static Material CurtainGasket(Shader fallback, string name) {
            var shader = StationFinishLibrary.FindShader() ?? fallback;
            var mat = new Material(shader) { name = name, color = CurtainGasketTint };
            if (mat.HasProperty("_VertexColorWeight")) mat.SetFloat("_VertexColorWeight", 0f);
            if (mat.HasProperty("_Metallic")) mat.SetFloat("_Metallic", .04f);
            if (mat.HasProperty("_Smoothness")) mat.SetFloat("_Smoothness", .18f);
            if (mat.HasProperty("_FixtureReflection")) mat.SetVector("_FixtureReflection", Vector4.zero);
            mat.EnableKeyword("_ENVIRONMENTREFLECTIONS_OFF");
            return mat;
        }

        /// <summary>Satin dark warm-edge spacer bar seated inside the double-layer IGU air cavity.</summary>
        public static Material CurtainSpacer(Shader fallback, string name) {
            var shader = StationFinishLibrary.FindShader() ?? fallback;
            var mat = new Material(shader) { name = name, color = CurtainSpacerTint };
            ApplyCurtainMetal(mat, CurtainBrushedMap(), metallic: .34f, smoothness: .56f,
                reflection: new Vector4(.55f, .65f, 4f, 0f), tiling: 2f);
            return mat;
        }

        /// <summary>
        /// Opaque architectural silvered mirror glass (<c>_GlassOptics.w = 2</c>) for wall-hanging
        /// restroom mirrors. Samples the dedicated high-resolution planar mirror pass
        /// (<c>_StationMirrorReflection</c>) with crisp local-cubemap and studio-silver fallback
        /// for secondary mirrors, Exploded View, and CCTV cameras.
        /// </summary>
        public static Material Mirror(Shader fallback, string name) {
            var shader = StationFinishLibrary.FindShader() ?? fallback;
            var mirror = new Material(shader) { name = name, color = MirrorTint };
            if (mirror.HasProperty("_BaseColor")) mirror.SetColor("_BaseColor", MirrorTint);
            if (mirror.HasProperty("_VertexColorWeight")) mirror.SetFloat("_VertexColorWeight", 0f);
            if (mirror.HasProperty("_Metallic")) mirror.SetFloat("_Metallic", 0f);
            if (mirror.HasProperty("_Smoothness")) mirror.SetFloat("_Smoothness", .98f);
            if (mirror.HasProperty("_Surface")) mirror.SetFloat("_Surface", 0f);
            if (mirror.HasProperty("_SrcBlend")) mirror.SetFloat("_SrcBlend", (float)UnityEngine.Rendering.BlendMode.One);
            if (mirror.HasProperty("_DstBlend")) mirror.SetFloat("_DstBlend", (float)UnityEngine.Rendering.BlendMode.Zero);
            if (mirror.HasProperty("_ZWrite")) mirror.SetFloat("_ZWrite", 1f);
            if (mirror.HasProperty("_Cull")) mirror.SetFloat("_Cull", 2f);
            if (mirror.HasProperty("_FixtureReflection"))
                mirror.SetVector("_FixtureReflection", new Vector4(.85f, .16f, 3f, 0f));
            if (mirror.HasProperty("_GlassOptics"))
                mirror.SetVector("_GlassOptics", new Vector4(.91f, .07f, .10f, 2f));
            mirror.renderQueue = (int)UnityEngine.Rendering.RenderQueue.Geometry;
            mirror.EnableKeyword("_ENVIRONMENTREFLECTIONS_OFF");
            return mirror;
        }

        public static bool IsPane(Material material) {
            if (!material || !material.HasProperty("_GlassOptics")) return false;
            float mode = material.GetVector("_GlassOptics").w;
            return mode > .5f && mode < 1.5f;
        }

        public static bool IsMirror(Material material) => material && material.HasProperty("_GlassOptics") &&
            material.GetVector("_GlassOptics").w > 1.5f;

        public static Material Steel(Shader fallback, string name, Color tint, Material source = null) {
            Color effectiveTint = tint;
            if (source && source.HasProperty("baseColorFactor")) {
                effectiveTint = source.GetColor("baseColorFactor");
            }
            float luma = effectiveTint.r * 0.2126f + effectiveTint.g * 0.7152f + effectiveTint.b * 0.0722f;
            bool isBrightStainless = luma >= 0.45f || (source != null && StationCommonMaterials.IsStainlessMaterial(source));
            if (isBrightStainless) {
                var preset = source != null && StationCommonMaterials.TryClassifyImportedStainless(source, out var classified)
                    ? classified
                    : StationStainlessPreset.SatinSheet;
                var stainless = StationCommonMaterials.CreateStainless(fallback, name, preset);
                if (stainless) return stainless;
            }
            var shader = StationFinishLibrary.FindShader() ?? fallback;
            var steel = new Material(shader) { name = name, color = effectiveTint };
            SetMap(steel, "brushed-steel");
            float metallic = .30f;
            float smoothness = .65f;
            if (source) {
                if (source.HasProperty("baseColorTexture") && source.GetTexture("baseColorTexture") is Texture map &&
                    map && steel.HasProperty(BaseMap)) steel.SetTexture(BaseMap, map);
                if (source.HasProperty("metallicFactor")) metallic = source.GetFloat("metallicFactor");
                if (source.HasProperty("roughnessFactor")) smoothness = 1f - source.GetFloat("roughnessFactor");
            }
            if (steel.HasProperty("_VertexColorWeight")) steel.SetFloat("_VertexColorWeight", 0f);
            if (steel.HasProperty("_Metallic")) steel.SetFloat("_Metallic", metallic);
            if (steel.HasProperty("_Smoothness")) steel.SetFloat("_Smoothness", smoothness);
            if (steel.HasProperty("_FixtureReflection"))
                steel.SetVector("_FixtureReflection", new Vector4(.85f, .6f, 4f, 0f));
            steel.EnableKeyword("_ENVIRONMENTREFLECTIONS_OFF");
            return steel;
        }

        /// <summary>
        /// Shared deterministic seamless brushed architectural metal texture oriented along V
        /// (matches `PieceBuilder.ts:drawCurtainBrushed`). Uses `Repeat` wrap so metric UVs
        /// tile indefinitely along long steel beams without clamping or stretching.
        /// </summary>
        public static Texture2D CurtainBrushedMap() {
            if (curtainBrushedTexture) return curtainBrushedTexture;
            const int size = 128;
            var pixels = new Color32[size * size];
            for (int x = 0; x < size; x++) {
                uint h = unchecked((uint)(x + 17) * 0x45d9f3bu) ^ unchecked((uint)(x + 53) * 0x27d4eb2du);
                float band = ((h >> 16) & 0xffu) / 255f - .5f;
                float wave = Mathf.Sin((x / (float)size) * Mathf.PI * 4f) * 3.5f + band * 14f;
                byte v = (byte)Mathf.Clamp(Mathf.RoundToInt(212f + wave), 185, 240);
                var col = new Color32(v, (byte)Mathf.Min(255, v + 2), (byte)Mathf.Min(255, v + 5), 255);
                for (int y = 0; y < size; y++) pixels[y * size + x] = col;
            }
            uint s = 0x51c3a917u;
            float Next() {
                s = unchecked(s + 0x6d2b79f5u);
                uint t = s;
                t = unchecked((t ^ (t >> 15)) * (t | 1u));
                t ^= unchecked(t + ((t ^ (t >> 7)) * (t | 61u)));
                return ((t ^ (t >> 14)) >> 0) / 4294967296f;
            }
            for (int i = 0; i < 520; i++) {
                int x = Mathf.FloorToInt(Next() * size) & (size - 1);
                int y0 = Mathf.FloorToInt(Next() * size) & (size - 1);
                int len = 18 + Mathf.FloorToInt(Next() * 76f);
                bool bright = Next() > .48f;
                float tone = bright ? 236f + Mathf.Floor(Next() * 18f) : 162f + Mathf.Floor(Next() * 28f);
                float alpha = .08f + Next() * .14f;
                float inv = 1f - alpha;
                for (int dy = 0; dy < len; dy++) {
                    int y = (y0 + dy) & (size - 1);
                    int idx = y * size + x;
                    var dst = pixels[idx];
                    byte r = (byte)Mathf.Clamp(Mathf.RoundToInt(dst.r * inv + tone * alpha), 0, 255);
                    byte g = (byte)Mathf.Clamp(Mathf.RoundToInt(dst.g * inv + Mathf.Min(255f, tone + 2f) * alpha), 0, 255);
                    byte b = (byte)Mathf.Clamp(Mathf.RoundToInt(dst.b * inv + Mathf.Min(255f, tone + 5f) * alpha), 0, 255);
                    pixels[idx] = new Color32(r, g, b, 255);
                }
            }
            var tex = new Texture2D(size, size, TextureFormat.RGBA32, mipChain: true, linear: false) {
                name = "curtain-brushed-steel",
                wrapMode = TextureWrapMode.Repeat,
                filterMode = FilterMode.Trilinear,
                anisoLevel = 8,
                hideFlags = HideFlags.HideAndDontSave,
            };
            tex.SetPixels32(pixels);
            tex.Apply(updateMipmaps: true, makeNoLongerReadable: false);
            curtainBrushedTexture = tex;
            return tex;
        }

        static void ApplyCurtainMetal(Material mat, Texture2D map, float metallic, float smoothness, Vector4 reflection, float tiling) {
            if (map && mat.HasProperty(BaseMap)) {
                mat.SetTexture(BaseMap, map);
                mat.SetTextureScale(BaseMap, new Vector2(tiling, tiling));
            }
            if (mat.HasProperty("_VertexColorWeight")) mat.SetFloat("_VertexColorWeight", 0f);
            if (mat.HasProperty("_Metallic")) mat.SetFloat("_Metallic", metallic);
            if (mat.HasProperty("_Smoothness")) mat.SetFloat("_Smoothness", smoothness);
            if (mat.HasProperty("_FixtureReflection")) mat.SetVector("_FixtureReflection", reflection);
            mat.EnableKeyword("_ENVIRONMENTREFLECTIONS_OFF");
        }

        static void SetMap(Material material, string name) {
            var map = Resources.Load<Texture2D>("StationGlazing/" + name);
            if (map && material.HasProperty(BaseMap)) material.SetTexture(BaseMap, map);
        }
    }
}

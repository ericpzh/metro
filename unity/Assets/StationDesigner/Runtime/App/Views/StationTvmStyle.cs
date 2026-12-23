using System;
using System.Collections.Generic;
using Metro.Build;
using UnityEngine;

namespace Metro.App.Views {
    /// <summary>
    /// Photo-verified 12-city TVM (售票机) material, bilingual touchscreen UI (LHS city line
    /// map + RHS fare selection grid), and top marquee styling mirroring
    /// <c>game/src/sim/concourseEquipmentStyles.ts</c> (<c>CITY_TVM_STYLES</c>),
    /// <c>game/src/render/models/pieces/TvmModel.ts</c>, and
    /// <c>game/src/render/models/pieces/TvmScreenArt.ts</c> on the shared TVM geometry.
    /// Guangzhou preserves its baked cabinet materials while binding the baked bilingual
    /// <c>Resources/TvmArt/</c> screen and marquee artwork.
    /// </summary>
    public static class StationTvmStyle {
        public const int MarqueeWidth = 512;
        public const int MarqueeHeight = 128;
        public const string ArtResourceRoot = "TvmArt/";

        static readonly Dictionary<string, Texture2D> loadedArt =
            new Dictionary<string, Texture2D>(StringComparer.Ordinal);
        static readonly HashSet<string> absentArt = new HashSet<string>(StringComparer.Ordinal);
        static string explicitLocale;

        /// <summary>Active UI locale (<c>"zh-CN"</c> or <c>"en"</c>) for TVM screens and marquees.</summary>
        public static string Locale => string.IsNullOrEmpty(explicitLocale)
            ? (string.IsNullOrEmpty(StationExitArtwork.Locale) ? "zh-CN" : StationExitArtwork.Locale)
            : explicitLocale;

        /// <summary>Normalize a UI locale string to the <c>TvmArt</c> filename tag (<c>"zh"</c> or <c>"en"</c>).</summary>
        public static string LanguageTag(string locale) {
            if (!string.IsNullOrEmpty(locale) &&
                locale.TrimStart().StartsWith("en", StringComparison.OrdinalIgnoreCase)) {
                return "en";
            }
            return "zh";
        }

        /// <summary>
        /// Adopt the shell's print locale (<c>exit.locale</c>) and immediately repaint all placed
        /// TVM screens and marquees in active worlds.
        /// </summary>
        public static void ApplyLocale(string locale) {
            var next = string.IsNullOrEmpty(locale) ? "zh-CN" : locale;
            explicitLocale = next;
            StationEquipmentModuleRenderer.Active?.RefreshTvmLocale(next);
        }

        /// <summary>Reset cached locale override and resource lookups (for tests).</summary>
        public static void ResetLocale() {
            explicitLocale = null;
            loadedArt.Clear();
            absentArt.Clear();
        }

        public static string ScreenResourcePath(string cityStyle, string locale = null) =>
            ArtResourceRoot + "screen-" + NormalizeCity(cityStyle) + "-" +
            LanguageTag(string.IsNullOrEmpty(locale) ? Locale : locale);

        public static string MarqueeResourcePath(string cityStyle, string locale = null) =>
            ArtResourceRoot + "marquee-" + NormalizeCity(cityStyle) + "-" +
            LanguageTag(string.IsNullOrEmpty(locale) ? Locale : locale);

        public static Texture2D LoadScreenTexture(string cityStyle, string locale = null) =>
            LoadArtTexture(ScreenResourcePath(cityStyle, locale));

        public static Texture2D LoadMarqueeTexture(string cityStyle, string locale = null) =>
            LoadArtTexture(MarqueeResourcePath(cityStyle, locale));

        static Texture2D LoadArtTexture(string path) {
            if (string.IsNullOrEmpty(path)) return null;
            if (loadedArt.TryGetValue(path, out var cached) && cached != null) return cached;
            if (absentArt.Contains(path)) return null;
            var loaded = Resources.Load<Texture2D>(path);
            if (loaded == null) {
                absentArt.Add(path);
                return null;
            }
            loadedArt[path] = loaded;
            return loaded;
        }

        public readonly struct TvmPalette {
            public readonly string City;
            public readonly string BodyHex;
            public readonly string PlinthHex;
            public readonly string LowerTrimHex;
            public readonly string ConsoleRimHex;
            public readonly string ConsoleHex;
            public readonly string ScreenBezelHex;
            public readonly string InstructionsHex;
            public readonly string UpperBandHex;
            public readonly string StepDotHex;
            public readonly string HopperHex;
            public readonly string MarqueeBgHex;
            public readonly string MarqueeTextHex;
            public readonly string MarqueeBorderHex;
            public readonly string MarqueeLogo;
            public readonly string MarqueeLabel;

            public TvmPalette(
                string city,
                string bodyHex,
                string plinthHex,
                string lowerTrimHex,
                string consoleRimHex,
                string consoleHex,
                string screenBezelHex,
                string instructionsHex,
                string upperBandHex,
                string stepDotHex,
                string hopperHex,
                string marqueeBgHex,
                string marqueeTextHex,
                string marqueeBorderHex,
                string marqueeLogo,
                string marqueeLabel) {
                City = city;
                BodyHex = bodyHex;
                PlinthHex = plinthHex;
                LowerTrimHex = lowerTrimHex;
                ConsoleRimHex = consoleRimHex;
                ConsoleHex = consoleHex;
                ScreenBezelHex = screenBezelHex;
                InstructionsHex = instructionsHex;
                UpperBandHex = upperBandHex;
                StepDotHex = stepDotHex;
                HopperHex = hopperHex;
                MarqueeBgHex = marqueeBgHex;
                MarqueeTextHex = marqueeTextHex;
                MarqueeBorderHex = marqueeBorderHex;
                MarqueeLogo = marqueeLogo;
                MarqueeLabel = marqueeLabel;
            }
        }

        public static string NormalizeCity(string cityStyle) {
            if (string.IsNullOrWhiteSpace(cityStyle)) return "guangzhou";
            switch (cityStyle.Trim().ToLowerInvariant()) {
                case "shenzhen": return "shenzhen";
                case "shanghai": return "shanghai";
                case "beijing": return "beijing";
                case "chengdu": return "chengdu";
                case "chongqing": return "chongqing";
                case "wuhan": return "wuhan";
                case "nanjing": return "nanjing";
                case "tianjin": return "tianjin";
                case "hangzhou": return "hangzhou";
                case "xian": return "xian";
                case "zhengzhou": return "zhengzhou";
                default: return "guangzhou";
            }
        }

        public static bool UsesPrimaryLineColour(string cityStyle) {
            switch (NormalizeCity(cityStyle)) {
                case "chengdu":
                case "chongqing":
                case "wuhan":
                    return true;
                default:
                    return false;
            }
        }

        public static string DefaultLine1Hex(string cityStyle) {
            switch (NormalizeCity(cityStyle)) {
                case "shenzhen": return "#00ab39";
                case "shanghai": return "#e3002b";
                case "beijing": return "#a4343a";
                case "chengdu": return "#3c0899";
                case "chongqing": return "#e4002b";
                case "wuhan": return "#0067a1";
                case "nanjing": return "#009ace";
                case "tianjin": return "#cb333b";
                case "hangzhou": return "#df4661";
                case "xian": return "#0077c8";
                case "zhengzhou": return "#e60012";
                default: return "#edcf3b";
            }
        }

        public static string PrimaryLineHex(StationDocument document) {
            string city = NormalizeCity(document?.City);
            if (document?.Lines != null && document.Lines.Count > 0) {
                var raw = document.Lines[0]?.Colour;
                if (IsHex6(raw)) return raw.Trim().ToLowerInvariant();
            }
            return DefaultLine1Hex(city);
        }

        public static string PrimaryLineHex(string cityStyle, string explicitHex) {
            if (IsHex6(explicitHex)) return explicitHex.Trim().ToLowerInvariant();
            return DefaultLine1Hex(cityStyle);
        }

        static bool IsHex6(string raw) {
            if (string.IsNullOrWhiteSpace(raw)) return false;
            string s = raw.Trim();
            if (s.Length != 7 || s[0] != '#') return false;
            for (int i = 1; i < 7; i++) {
                char c = s[i];
                bool ok = (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
                if (!ok) return false;
            }
            return true;
        }

        public static TvmPalette Resolve(string cityStyle, string primaryLineHex) {
            string city = NormalizeCity(cityStyle);
            string line = PrimaryLineHex(city, primaryLineHex);
            switch (city) {
                case "shenzhen":
                    return new TvmPalette(city, null, "#1b1e22", "#d4b528", "#282d33", "#1c2025", "#3c434c",
                        "#1e78ce", "#1e78ce", "#2482d6", "#202429",
                        "#121417", "#48f074", "#1e78ce", null, "IN SERVICE");
                case "shanghai":
                    return new TvmPalette(city, "#e4e2db", "#c81628", "#c81628", "#c81628", "#dfddd6", "#c81628",
                        "#c81628", "#e4e2db", "#c81628", "#b81424",
                        "#e4e2db", "#1c2024", "#c81628", "shanghai", "TICKETS");
                case "beijing":
                    return new TvmPalette(city, null, "#3a3d40", null, null, "#1b3a6b", null,
                        "#1b3a6b", "#9da0a4", "#3ba448", "#1e2126",
                        "#14171a", "#3ae654", null, null, "IN SERVICE");
                case "chengdu":
                    return new TvmPalette(city, null, "#181a1c", line, line, line, "#3c434c",
                        line, "#22262a", line, line,
                        "#16181a", "#b8e638", null, null, "IN SERVICE");
                case "chongqing":
                    return new TvmPalette(city, null, "#222427", null, "#32363c", "#1b1e22", null,
                        line, line, line, "#22252a",
                        "#121417", "#35e05a", null, null, "CRT SERVICE");
                case "wuhan":
                    return new TvmPalette(city, null, "#1e2022", "#e8dc20", "#e8dc20", line, "#2c2f33",
                        line, "#e8dc20", "#e8dc20", line,
                        "#121315", "#ff2b1c", null, null, "WUHAN METRO");
                case "nanjing":
                    return new TvmPalette(city, null, "#26292d", "#72b1e4", "#6ba9da", "#6ba9da", "#2a3440",
                        "#6ba9da", "#235e9e", "#cc2828", "#72b1e4",
                        "#14181c", "#32e448", "#6ba9da", null, "IN SERVICE");
                case "tianjin":
                    return new TvmPalette(city, null, "#2c2f32", "#7a3e91", "#7a3e91", "#7a3e91", null,
                        "#6e3684", "#e6c042", "#e6c042", "#7a3e91",
                        "#7a3e91", "#e8c55a", "#e6c042", null, "TIANJIN METRO");
                case "hangzhou":
                    return new TvmPalette(city, null, "#2a2e33", "#1b5e3f", "#1b5e3f", "#1b5e3f", "#d8dfe3",
                        "#122c58", "#122c58", "#2c6bc4", "#1b5e3f",
                        "#0d1014", "#3ce85c", "#2c6bc4", "hangzhou", "IN SERVICE");
                case "xian":
                    return new TvmPalette(city, null, "#262a2e", "#6ab39e", "#2d6e5c", "#1461a8", "#e6ecf0",
                        "#2d6e5c", "#2d6e5c", "#1461a8", "#6ab39e",
                        "#101418", "#6ae048", "#2d6e5c", "xian", "IN SERVICE");
                case "zhengzhou":
                    return new TvmPalette(city, null, "#23262a", "#c8102e", "#c59b38", "#233a3e", "#c59b38",
                        "#233a3e", "#c8102e", "#d4a43c", "#c8102e",
                        "#121519", "#f5d248", "#c59b38", "zhengzhou", "TICKETS");
                default:
                    return new TvmPalette("guangzhou", null, "#3c434c", null, null, "#243c85", null,
                        "#243c85", "#3c434c", "#1b6fd6", "#243c85",
                        "#12181f", "#e8b23a", "#e8b23a", null, "TICKET");
            }
        }

        public static void Apply(
            GameObject instance,
            string cityStyle,
            string primaryLineHex,
            Dictionary<string, Material> materialCache,
            Dictionary<string, Texture2D> marqueeCache,
            List<Material> ownedMaterials,
            List<Texture> ownedTextures) {
            Apply(instance, cityStyle, primaryLineHex, materialCache, marqueeCache, ownedMaterials, ownedTextures, null, null);
        }

        public static void Apply(
            GameObject instance,
            string cityStyle,
            string primaryLineHex,
            Dictionary<string, Material> materialCache,
            Dictionary<string, Texture2D> marqueeCache,
            List<Material> ownedMaterials,
            List<Texture> ownedTextures,
            string locale,
            Action<Renderer> recapture) {
            if (instance == null) return;
            string city = NormalizeCity(cityStyle);
            string effectiveLocale = string.IsNullOrEmpty(locale) ? Locale : locale;
            bool isGuangzhou = string.Equals(city, "guangzhou", StringComparison.Ordinal);
            var pal = Resolve(city, primaryLineHex);

            var renderers = instance.GetComponentsInChildren<MeshRenderer>(true);
            for (int i = 0; i < renderers.Length; i++) {
                var renderer = renderers[i];
                if (renderer == null) continue;
                var src = renderer.sharedMaterial;
                if (src == null) continue;
                string node = renderer.gameObject.name ?? "";
                string matBase = OutdoorModuleViews.MaterialBaseName(src.name);

                if (string.Equals(node, "tvm-screen", StringComparison.Ordinal) ||
                    string.Equals(matBase, "screen", StringComparison.OrdinalIgnoreCase)) {
                    var sMat = GetScreenMaterial(src, city, effectiveLocale, materialCache, ownedMaterials);
                    if (sMat != null && renderer.sharedMaterial != sMat) {
                        renderer.sharedMaterial = sMat;
                        recapture?.Invoke(renderer);
                    }
                    continue;
                }

                if (string.Equals(node, "tvmMarquee", StringComparison.Ordinal) ||
                    string.Equals(matBase, "tvmMarquee", StringComparison.OrdinalIgnoreCase)) {
                    var mMat = GetMarqueeMaterial(src, pal, effectiveLocale, materialCache, marqueeCache, ownedMaterials, ownedTextures);
                    if (mMat != null && renderer.sharedMaterial != mMat) {
                        renderer.sharedMaterial = mMat;
                        recapture?.Invoke(renderer);
                    }
                    continue;
                }

                // Guangzhou keeps its baked stainless & navy cabinet body materials.
                if (isGuangzhou) continue;

                string hex = null;
                float roughness = 0.50f;
                float metalness = 0.08f;

                if (string.Equals(node, "tvm-shell", StringComparison.Ordinal) ||
                    string.Equals(node, "tvm-front-door", StringComparison.Ordinal) ||
                    string.Equals(node, "tvm-service-covers", StringComparison.Ordinal)) {
                    hex = pal.BodyHex;
                    roughness = 0.34f;
                    metalness = 0.06f;
                } else if (string.Equals(node, "tvm-plinth", StringComparison.Ordinal)) {
                    hex = pal.PlinthHex;
                    roughness = 0.52f;
                    metalness = 0.12f;
                } else if (string.Equals(node, "tvm-lower-trim", StringComparison.Ordinal)) {
                    hex = pal.LowerTrimHex;
                    roughness = 0.45f;
                    metalness = 0.14f;
                } else if (string.Equals(node, "tvm-console-rim", StringComparison.Ordinal)) {
                    hex = pal.ConsoleRimHex;
                    roughness = 0.44f;
                    metalness = 0.12f;
                } else if (string.Equals(node, "tvm-console", StringComparison.Ordinal)) {
                    hex = pal.ConsoleHex;
                } else if (string.Equals(node, "tvm-screen-bezel", StringComparison.Ordinal)) {
                    hex = pal.ScreenBezelHex;
                    roughness = 0.35f;
                    metalness = 0.25f;
                } else if (string.Equals(node, "tvm-instructions", StringComparison.Ordinal)) {
                    hex = pal.InstructionsHex;
                } else if (string.Equals(node, "tvm-upper-band", StringComparison.Ordinal)) {
                    hex = pal.UpperBandHex;
                    roughness = 0.45f;
                    metalness = 0.10f;
                } else if (string.Equals(node, "tvm-collection", StringComparison.Ordinal)) {
                    hex = pal.HopperHex;
                } else if (string.Equals(node, "tvm-step-dots", StringComparison.Ordinal)) {
                    hex = pal.StepDotHex;
                    roughness = 0.45f;
                }

                if (string.IsNullOrEmpty(hex)) continue;
                var mat = GetPaintedMaterial(src, hex, roughness, metalness, materialCache, ownedMaterials);
                if (mat != null) renderer.sharedMaterial = mat;
            }
        }

        /// <summary>
        /// Repaint only the touchscreen UI and top marquee on a live TVM instance (e.g. when
        /// the user switches language in settings).
        /// </summary>
        public static void ApplyScreenAndMarquee(
            GameObject instance,
            string cityStyle,
            string locale,
            Dictionary<string, Material> materialCache,
            Dictionary<string, Texture2D> marqueeCache,
            List<Material> ownedMaterials,
            List<Texture> ownedTextures,
            Action<Renderer> recapture = null) {
            if (instance == null) return;
            string city = NormalizeCity(cityStyle);
            string effectiveLocale = string.IsNullOrEmpty(locale) ? Locale : locale;
            var pal = Resolve(city, DefaultLine1Hex(city));

            var renderers = instance.GetComponentsInChildren<MeshRenderer>(true);
            for (int i = 0; i < renderers.Length; i++) {
                var renderer = renderers[i];
                if (renderer == null) continue;
                var src = renderer.sharedMaterial;
                if (src == null) continue;
                string node = renderer.gameObject.name ?? "";
                if (string.Equals(node, "tvm-screen", StringComparison.Ordinal)) {
                    var sMat = GetScreenMaterial(src, city, effectiveLocale, materialCache, ownedMaterials);
                    if (sMat != null && renderer.sharedMaterial != sMat) {
                        renderer.sharedMaterial = sMat;
                        recapture?.Invoke(renderer);
                    }
                } else if (string.Equals(node, "tvmMarquee", StringComparison.Ordinal)) {
                    var mMat = GetMarqueeMaterial(src, pal, effectiveLocale, materialCache, marqueeCache, ownedMaterials, ownedTextures);
                    if (mMat != null && renderer.sharedMaterial != mMat) {
                        renderer.sharedMaterial = mMat;
                        recapture?.Invoke(renderer);
                    }
                }
            }
        }

        static Material GetPaintedMaterial(
            Material template,
            string hex,
            float roughness,
            float metalness,
            Dictionary<string, Material> cache,
            List<Material> ownedMaterials) {
            if (template == null || string.IsNullOrEmpty(hex)) return null;
            string shaderName = template.shader != null ? template.shader.name : "";
            string key = "tvm|" + shaderName + "|" + hex + "|" + Mathf.RoundToInt(roughness * 100f) + "|" + Mathf.RoundToInt(metalness * 100f);
            if (cache != null && cache.TryGetValue(key, out var existing) && existing != null) return existing;
            if (!ColorUtility.TryParseHtmlString(hex, out var colour)) return null;
            var mat = new Material(template) {
                name = "tvm-city-" + hex,
                renderQueue = template.renderQueue,
            };
            ApplySolidColour(mat, colour, roughness, metalness);
            cache?.Add(key, mat);
            ownedMaterials?.Add(mat);
            return mat;
        }

        public static void ApplySolidColour(Material mat, Color colour, float roughness, float metalness) {
            if (mat == null) return;
            StationCommonMaterials.ClearStainless(mat);
            mat.mainTexture = null;
            if (mat.HasProperty("baseColorTexture")) mat.SetTexture("baseColorTexture", null);
            if (mat.HasProperty("_BaseMap")) mat.SetTexture("_BaseMap", null);
            if (mat.HasProperty("_MainTex")) mat.SetTexture("_MainTex", null);
            if (mat.HasProperty("baseColorFactor")) mat.SetColor("baseColorFactor", colour);
            if (mat.HasProperty("_BaseColor")) mat.SetColor("_BaseColor", colour);
            if (mat.HasProperty("_Color")) mat.color = colour;
            if (mat.HasProperty("roughnessFactor")) mat.SetFloat("roughnessFactor", roughness);
            if (mat.HasProperty("metallicFactor")) mat.SetFloat("metallicFactor", metalness);
            if (mat.HasProperty("_Smoothness")) mat.SetFloat("_Smoothness", Mathf.Clamp01(1f - roughness));
            if (mat.HasProperty("_Metallic")) mat.SetFloat("_Metallic", metalness);
        }

        static Material GetScreenMaterial(
            Material template,
            string city,
            string locale,
            Dictionary<string, Material> materialCache,
            List<Material> ownedMaterials) {
            string lang = LanguageTag(locale);
            var tex = LoadScreenTexture(city, lang);
            if (tex == null) return null;

            string shaderName = template != null && template.shader != null ? template.shader.name : "";
            string key = "tvm-screen|" + shaderName + "|" + city + "|" + lang;
            if (materialCache != null && materialCache.TryGetValue(key, out var cached) && cached != null) return cached;

            Material mat;
            if (template != null) {
                mat = new Material(template) {
                    name = "tvm-screen-" + city + "-" + lang,
                    renderQueue = template.renderQueue,
                };
            } else {
                var sh = Shader.Find("Universal Render Pipeline/Unlit") ?? Shader.Find("Unlit/Texture");
                if (sh == null) return null;
                mat = new Material(sh) { name = "tvm-screen-" + city + "-" + lang };
            }
            StationSignMaterials.ApplyTexture(mat, tex);
            materialCache?.Add(key, mat);
            ownedMaterials?.Add(mat);
            return mat;
        }

        static Material GetMarqueeMaterial(
            Material template,
            TvmPalette pal,
            string locale,
            Dictionary<string, Material> materialCache,
            Dictionary<string, Texture2D> marqueeCache,
            List<Material> ownedMaterials,
            List<Texture> ownedTextures) {
            string lang = LanguageTag(locale);
            string shaderName = template != null && template.shader != null ? template.shader.name : "";
            string key = "tvm-marquee|" + shaderName + "|" + pal.City + "|" + lang;
            if (materialCache != null && materialCache.TryGetValue(key, out var cached) && cached != null) return cached;

            Texture2D tex = LoadMarqueeTexture(pal.City, lang);
            if (tex == null) {
                string texKey = pal.City + "|" + lang;
                if (marqueeCache != null && marqueeCache.TryGetValue(texKey, out var cachedTex) && cachedTex != null) {
                    tex = cachedTex;
                } else {
                    tex = BuildMarqueeFallbackTexture(pal);
                    if (marqueeCache != null) marqueeCache[texKey] = tex;
                    ownedTextures?.Add(tex);
                }
            }

            Material mat;
            if (template != null) {
                mat = new Material(template) {
                    name = "tvm-marquee-" + pal.City,
                    renderQueue = template.renderQueue,
                };
            } else {
                var sh = Shader.Find("Universal Render Pipeline/Unlit") ?? Shader.Find("Unlit/Texture");
                if (sh == null) return null;
                mat = new Material(sh) { name = "tvm-marquee-" + pal.City };
            }
            StationSignMaterials.ApplyTexture(mat, tex);
            materialCache?.Add(key, mat);
            ownedMaterials?.Add(mat);
            return mat;
        }

        /// <summary>
        /// Minimal fallback when <c>Resources/TvmArt</c> is unavailable (e.g. stripped test host).
        /// Production builds always load the baked 512×128 bilingual PNG from <c>Resources/TvmArt/</c>.
        /// </summary>
        public static Texture2D BuildMarqueeFallbackTexture(TvmPalette pal) {
            const int w = 64, h = 16;
            var tex = new Texture2D(w, h, TextureFormat.RGBA32, false, false) {
                name = "tvm-marquee-fallback-" + pal.City,
                wrapMode = TextureWrapMode.Clamp,
                filterMode = FilterMode.Bilinear,
            };
            ColorUtility.TryParseHtmlString(pal.MarqueeBgHex, out var bg);
            Color32 bg32 = bg;
            var pixels = new Color32[w * h];
            for (int i = 0; i < pixels.Length; i++) pixels[i] = bg32;
            if (!string.IsNullOrEmpty(pal.MarqueeBorderHex) &&
                ColorUtility.TryParseHtmlString(pal.MarqueeBorderHex, out var border)) {
                Color32 b32 = border;
                for (int x = 0; x < w; x++) {
                    pixels[x] = b32;
                    pixels[(h - 1) * w + x] = b32;
                }
                for (int y = 0; y < h; y++) {
                    pixels[y * w] = b32;
                    pixels[y * w + (w - 1)] = b32;
                }
            }
            tex.SetPixels32(pixels);
            tex.Apply(false, false);
            return tex;
        }
    }
}

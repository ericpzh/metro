using System;
using System.Collections.Generic;
using Metro.Build;
using UnityEngine;

namespace Metro.App.Views {
    /// <summary>
    /// Photo-verified 12-city TVM (售票机) material and marquee styling mirroring
    /// <c>game/src/sim/concourseEquipmentStyles.ts</c> (<c>CITY_TVM_STYLES</c>) and
    /// <c>game/src/render/models/pieces/TvmModel.ts</c> on the shared TVM geometry.
    /// Guangzhou stays untouched on the baked <c>Tvm.prefab</c>.
    /// </summary>
    public static class StationTvmStyle {
        public const int MarqueeWidth = 256;
        public const int MarqueeHeight = 64;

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
            if (instance == null) return;
            string city = NormalizeCity(cityStyle);
            if (string.Equals(city, "guangzhou", StringComparison.Ordinal)) return;
            var pal = Resolve(city, primaryLineHex);

            var renderers = instance.GetComponentsInChildren<MeshRenderer>(true);
            for (int i = 0; i < renderers.Length; i++) {
                var renderer = renderers[i];
                if (renderer == null) continue;
                var src = renderer.sharedMaterial;
                if (src == null) continue;
                string node = renderer.gameObject.name ?? "";
                string matBase = OutdoorModuleViews.MaterialBaseName(src.name);

                if (string.Equals(node, "tvmMarquee", StringComparison.Ordinal) ||
                    string.Equals(matBase, "tvmMarquee", StringComparison.OrdinalIgnoreCase)) {
                    var mMat = GetMarqueeMaterial(src, pal, materialCache, marqueeCache, ownedMaterials, ownedTextures);
                    if (mMat != null) renderer.sharedMaterial = mMat;
                    continue;
                }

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

        static Material GetMarqueeMaterial(
            Material template,
            TvmPalette pal,
            Dictionary<string, Material> materialCache,
            Dictionary<string, Texture2D> marqueeCache,
            List<Material> ownedMaterials,
            List<Texture> ownedTextures) {
            string shaderName = template != null && template.shader != null ? template.shader.name : "";
            string key = "tvm-marquee|" + shaderName + "|" + pal.City;
            if (materialCache != null && materialCache.TryGetValue(key, out var cached) && cached != null) return cached;

            Texture2D tex = null;
            if (marqueeCache != null && marqueeCache.TryGetValue(pal.City, out var cachedTex) && cachedTex != null) {
                tex = cachedTex;
            } else {
                tex = BuildMarqueeTexture(pal);
                if (marqueeCache != null) marqueeCache[pal.City] = tex;
                ownedTextures?.Add(tex);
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
        /// Build a crisp 256×64 CPU marquee texture (row 0 = physical top matching glTFast's flipped V).
        /// </summary>
        public static Texture2D BuildMarqueeTexture(TvmPalette pal) {
            var tex = new Texture2D(MarqueeWidth, MarqueeHeight, TextureFormat.RGBA32, false, false) {
                name = "tvm-marquee-" + pal.City,
                wrapMode = TextureWrapMode.Clamp,
                filterMode = FilterMode.Bilinear,
            };
            ColorUtility.TryParseHtmlString(pal.MarqueeBgHex, out var bg);
            ColorUtility.TryParseHtmlString(pal.MarqueeTextHex, out var fg);
            Color32 bg32 = bg;
            Color32 fg32 = fg;
            var pixels = new Color32[MarqueeWidth * MarqueeHeight];
            for (int i = 0; i < pixels.Length; i++) pixels[i] = bg32;

            // Optional 4px border matching Web cityMarqueeCanvas.
            if (!string.IsNullOrEmpty(pal.MarqueeBorderHex) && ColorUtility.TryParseHtmlString(pal.MarqueeBorderHex, out var bCol)) {
                Color32 b32 = bCol;
                FillRect(pixels, 0, 0, MarqueeWidth, 4, b32);
                FillRect(pixels, 0, MarqueeHeight - 4, MarqueeWidth, 4, b32);
                FillRect(pixels, 0, 0, 4, MarqueeHeight, b32);
                FillRect(pixels, MarqueeWidth - 4, 0, 4, MarqueeHeight, b32);
            }

            bool hasLogo = !string.IsNullOrEmpty(pal.MarqueeLogo);
            if (hasLogo) DrawMarqueeEmblem(pixels, pal.MarqueeLogo, 34, 32);

            int textCenterX = hasLogo ? 148 : 128;
            DrawPixelTextCentered(pixels, pal.MarqueeLabel ?? "IN SERVICE", textCenterX, 32, 2, fg32);

            tex.SetPixels32(pixels);
            tex.Apply(false, false);
            return tex;
        }

        static void DrawMarqueeEmblem(Color32[] pixels, string logo, int cx, int cy) {
            string hex = "#e60012";
            if (logo == "zhengzhou") hex = "#c99a45";
            else if (logo == "xian") hex = "#e5002b";
            else if (logo == "shanghai") hex = "#e60012";
            else if (logo == "hangzhou") hex = "#e60012";
            ColorUtility.TryParseHtmlString(hex, out var col);
            Color32 c = col;
            if (logo == "zhengzhou") {
                // Stylized bronze-gold 中 emblem.
                FillRect(pixels, cx - 14, cy - 10, 28, 20, c);
                FillRect(pixels, cx - 9, cy - 5, 18, 10, pixels[0]);
                FillRect(pixels, cx - 2, cy - 15, 4, 30, c);
            } else if (logo == "xian") {
                // Red battlement square mark.
                FillRect(pixels, cx - 13, cy - 13, 26, 26, c);
                FillRect(pixels, cx - 7, cy - 4, 14, 10, pixels[0]);
                FillRect(pixels, cx - 3, cy - 13, 6, 5, pixels[0]);
            } else {
                // Circular red M/m emblem (Shanghai / Hangzhou).
                DrawDisc(pixels, cx, cy, 14, c);
                DrawDisc(pixels, cx, cy, 9, pixels[0]);
                FillRect(pixels, cx - 7, cy - 6, 3, 12, c);
                FillRect(pixels, cx + 4, cy - 6, 3, 12, c);
                FillRect(pixels, cx - 2, cy - 6, 4, 9, c);
            }
        }

        static void FillRect(Color32[] pixels, int x0, int y0, int w, int h, Color32 c) {
            int x1 = Mathf.Min(MarqueeWidth, x0 + w);
            int y1 = Mathf.Min(MarqueeHeight, y0 + h);
            x0 = Mathf.Max(0, x0);
            y0 = Mathf.Max(0, y0);
            for (int y = y0; y < y1; y++) {
                int row = y * MarqueeWidth;
                for (int x = x0; x < x1; x++) pixels[row + x] = c;
            }
        }

        static void DrawDisc(Color32[] pixels, int cx, int cy, int r, Color32 c) {
            int r2 = r * r;
            for (int y = Mathf.Max(0, cy - r); y <= Mathf.Min(MarqueeHeight - 1, cy + r); y++) {
                int dy = y - cy;
                int row = y * MarqueeWidth;
                for (int x = Mathf.Max(0, cx - r); x <= Mathf.Min(MarqueeWidth - 1, cx + r); x++) {
                    int dx = x - cx;
                    if (dx * dx + dy * dy <= r2) pixels[row + x] = c;
                }
            }
        }

        static void DrawPixelTextCentered(Color32[] pixels, string text, int cx, int cy, int scale, Color32 c) {
            if (string.IsNullOrEmpty(text)) return;
            string s = text.ToUpperInvariant();
            int charW = 5 * scale;
            int step = 6 * scale;
            int totalW = s.Length * step - scale;
            int startX = cx - totalW / 2;
            int startY = cy - (7 * scale) / 2;
            for (int i = 0; i < s.Length; i++) {
                var glyph = Glyph5x7(s[i]);
                if (glyph != null) {
                    int gx = startX + i * step;
                    for (int row = 0; row < 7; row++) {
                        int bits = glyph[row];
                        for (int col = 0; col < 5; col++) {
                            if ((bits & (1 << (4 - col))) != 0) {
                                FillRect(pixels, gx + col * scale, startY + row * scale, scale, scale, c);
                            }
                        }
                    }
                }
                if (startX + (i + 1) * step + charW > MarqueeWidth - 6) break;
            }
        }

        static readonly Dictionary<char, byte[]> Font5x7 = new Dictionary<char, byte[]> {
            ['A'] = new byte[] { 0x0E, 0x11, 0x11, 0x1F, 0x11, 0x11, 0x11 },
            ['B'] = new byte[] { 0x1E, 0x11, 0x11, 0x1E, 0x11, 0x11, 0x1E },
            ['C'] = new byte[] { 0x0E, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0E },
            ['D'] = new byte[] { 0x1E, 0x11, 0x11, 0x11, 0x11, 0x11, 0x1E },
            ['E'] = new byte[] { 0x1F, 0x10, 0x10, 0x1E, 0x10, 0x10, 0x1F },
            ['F'] = new byte[] { 0x1F, 0x10, 0x10, 0x1E, 0x10, 0x10, 0x10 },
            ['G'] = new byte[] { 0x0E, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0F },
            ['H'] = new byte[] { 0x11, 0x11, 0x11, 0x1F, 0x11, 0x11, 0x11 },
            ['I'] = new byte[] { 0x0E, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0E },
            ['J'] = new byte[] { 0x07, 0x02, 0x02, 0x02, 0x12, 0x12, 0x0C },
            ['K'] = new byte[] { 0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11 },
            ['L'] = new byte[] { 0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1F },
            ['M'] = new byte[] { 0x11, 0x1B, 0x15, 0x15, 0x11, 0x11, 0x11 },
            ['N'] = new byte[] { 0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11 },
            ['O'] = new byte[] { 0x0E, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0E },
            ['P'] = new byte[] { 0x1E, 0x11, 0x11, 0x1E, 0x10, 0x10, 0x10 },
            ['R'] = new byte[] { 0x1E, 0x11, 0x11, 0x1E, 0x14, 0x12, 0x11 },
            ['S'] = new byte[] { 0x0F, 0x10, 0x10, 0x0E, 0x01, 0x01, 0x1E },
            ['T'] = new byte[] { 0x1F, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04 },
            ['U'] = new byte[] { 0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0E },
            ['V'] = new byte[] { 0x11, 0x11, 0x11, 0x11, 0x11, 0x0A, 0x04 },
            ['W'] = new byte[] { 0x11, 0x11, 0x11, 0x15, 0x15, 0x1B, 0x11 },
            ['X'] = new byte[] { 0x11, 0x11, 0x0A, 0x04, 0x0A, 0x11, 0x11 },
            ['Y'] = new byte[] { 0x11, 0x11, 0x0A, 0x04, 0x04, 0x04, 0x04 },
            ['Z'] = new byte[] { 0x1F, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1F },
            ['\''] = new byte[] { 0x04, 0x04, 0x08, 0x00, 0x00, 0x00, 0x00 },
        };

        static byte[] Glyph5x7(char c) => Font5x7.TryGetValue(c, out var g) ? g : null;
    }
}

using System;
using System.Collections.Generic;
using Metro.App.Views;
using UnityEngine;

namespace Metro.App {
    /// <summary>
    /// Photo-verified 12-city turnstile / fare gate (闸机) styling for both classic (<c>gate</c>)
    /// and modern (<c>gate-new</c>) prefabs, mirroring <c>game/src/sim/concourseEquipmentStyles.ts</c>
    /// (<c>CITY_GATE_STYLES</c>) and <c>game/src/render/models/pieces/GateModel.ts</c> without
    /// re-exporting GLBs. Guangzhou stays untouched on <c>Gate.prefab</c> / <c>GateNew.prefab</c>.
    /// </summary>
    public static class StationGateStyle {
        const float GateCenterX = -(0.5f - OpeningModuleViews.GateWidth * 0.5f); // -0.35

        public enum AccentKind {
            None = 0,
            ShenzhenQrBox,
            ShenzhenGreenWrap,
            ShanghaiAmberStrip,
            ShanghaiVerticalLed,
            BeijingYellowHood,
            BeijingYellowStripe,
            ChengduSunbirdRing,
            ChengduTopLed,
            ChongqingSkyAccent,
            ChongqingCrtGreen,
            WuhanYellowQr,
            NanjingYellowDeck,
            TianjinCrimsonBand,
            TianjinCobaltVermilion,
            HangzhouAlipayWrap,
            HangzhouGreenPill,
            XianCrimsonSpine,
            XianFacialTablet,
            ZhengzhouBlueCollar,
            ZhengzhouFacialTablet,
        }

        public readonly struct GatePalette {
            public readonly string City;
            public readonly bool Modern;
            public readonly string BodyHex;
            public readonly string BeltHex;
            public readonly string HeadHex;
            public readonly string CapHex;
            public readonly string ReaderHex;
            public readonly string StickerHex;
            public readonly string LcdHex;
            public readonly string WingHex;
            public readonly float WingOpacity;
            public readonly AccentKind Accent;

            public GatePalette(
                string city, bool modern,
                string bodyHex, string beltHex, string headHex, string capHex,
                string readerHex, string stickerHex, string lcdHex,
                string wingHex, float wingOpacity, AccentKind accent) {
                City = city;
                Modern = modern;
                BodyHex = bodyHex;
                BeltHex = beltHex;
                HeadHex = headHex;
                CapHex = capHex;
                ReaderHex = readerHex;
                StickerHex = stickerHex;
                LcdHex = lcdHex;
                WingHex = wingHex;
                WingOpacity = wingOpacity;
                Accent = accent;
            }
        }

        public static bool UsesPrimaryLineColour(string cityStyle, bool modern) {
            switch (StationTvmStyle.NormalizeCity(cityStyle)) {
                case "chengdu":
                case "chongqing":
                    return true;
                case "zhengzhou":
                    return modern;
                default:
                    return false;
            }
        }

        public static string StyleTag(string cityStyle, bool modern, string primaryLineHex) {
            string city = StationTvmStyle.NormalizeCity(cityStyle);
            if (string.Equals(city, "guangzhou", StringComparison.Ordinal)) return "gate:static";
            string variant = modern ? "new" : "old";
            if (!UsesPrimaryLineColour(city, modern)) return "gate:static:" + city + ":" + variant;
            return "gate:static:" + city + ":" + variant + ":" + StationTvmStyle.PrimaryLineHex(city, primaryLineHex);
        }

        public static GatePalette Resolve(string cityStyle, bool modern, string primaryLineHex) {
            string city = StationTvmStyle.NormalizeCity(cityStyle);
            string line = StationTvmStyle.PrimaryLineHex(city, primaryLineHex);
            switch (city) {
                case "shenzhen":
                    return modern
                        ? new GatePalette(city, true, null, "#1ea846", null, "#e6741d", "#1ea846", "#eef1f4", "#3a4856", "#a41d2d", 1f, AccentKind.ShenzhenGreenWrap)
                        : new GatePalette(city, false, null, "#9ea4aa", "#2a2f36", "#1e2126", "#1ea846", "#eef1f4", "#3a4856", "#a41d2d", 1f, AccentKind.ShenzhenQrBox);
                case "shanghai":
                    return modern
                        ? new GatePalette(city, true, null, "#9ea4aa", null, "#262b30", "#38c878", "#1ef060", "#1ea8ee", "#94989d", 1f, AccentKind.ShanghaiVerticalLed)
                        : new GatePalette(city, false, null, "#464a50", "#464a50", "#2a2d32", "#e8ac14", "#38d66a", "#284458", "#94989d", 1f, AccentKind.ShanghaiAmberStrip);
                case "beijing":
                    return modern
                        ? new GatePalette(city, true, null, "#263445", "#263445", "#e8eef4", "#f4c826", "#eef1f4", "#364654", "#c42028", 1f, AccentKind.BeijingYellowStripe)
                        : new GatePalette(city, false, null, "#9da1a5", "#23272d", "#1c1f24", "#f5c216", "#f2b41a", "#364654", "#b81d24", 1f, AccentKind.BeijingYellowHood);
                case "chengdu":
                    return modern
                        ? new GatePalette(city, true, null, line, line, line, "#f5c418", "#f5c418", "#5ecae8", "#4a3e3a", 0.62f, AccentKind.ChengduTopLed)
                        : new GatePalette(city, false, null, line, line, line, "#ea8020", "#f5c418", "#5ecae8", "#484c50", 1f, AccentKind.ChengduSunbirdRing);
                case "chongqing":
                    return modern
                        ? new GatePalette(city, true, null, "#0fa67e", null, "#0fa67e", "#2793d8", "#eef1f4", "#4eb0e4", line, 1f, AccentKind.ChongqingCrtGreen)
                        : new GatePalette(city, false, null, "#9b9ea2", "#181a1d", "#15171a", "#2793d8", "#7dc242", "#4eb0e4", line, 1f, AccentKind.ChongqingSkyAccent);
                case "wuhan":
                    return modern
                        ? new GatePalette(city, true, null, "#2e476e", "#3b4f6b", "#2e476e", "#6674e4", "#e6d624", "#3a7cc4", "#b81d38", 1f, AccentKind.WuhanYellowQr)
                        : new GatePalette(city, false, null, "#464a50", "#464a50", "#3a3e44", "#e6d624", "#6674e4", "#3a7cc4", "#d65012", 1f, AccentKind.WuhanYellowQr);
                case "nanjing":
                    return modern
                        ? new GatePalette(city, true, null, "#a4a8aa", "#cfcbc4", "#cfcbc4", "#e0cc22", "#e0cc22", "#1e2e58", "#665e48", 0.74f, AccentKind.NanjingYellowDeck)
                        : new GatePalette(city, false, null, "#a4a8aa", "#cfcbc4", "#a4a8aa", "#e0cc22", "#e0cc22", "#1e2e58", "#5c5644", 0.78f, AccentKind.NanjingYellowDeck);
                case "tianjin":
                    return modern
                        ? new GatePalette(city, true, null, "#b6c95a", "#b6c95a", "#2a64ad", "#343f4a", "#d8ecf4", "#d8ecf4", "#ee6d28", 1f, AccentKind.TianjinCobaltVermilion)
                        : new GatePalette(city, false, null, "#b61e2e", "#b61e2e", "#90959a", "#c02430", "#d2d5d8", "#1ed4f0", "#b2202c", 1f, AccentKind.TianjinCrimsonBand);
                case "hangzhou":
                    return modern
                        ? new GatePalette(city, true, null, "#2e3338", null, "#2e3338", "#24c45a", "#1ce862", "#459bc2", "#a82528", 1f, AccentKind.HangzhouGreenPill)
                        : new GatePalette(city, false, null, "#108ee9", "#2e3338", "#108ee9", "#c82e3a", "#24c45a", "#38b2d8", "#941c24", 1f, AccentKind.HangzhouAlipayWrap);
                case "xian":
                    return modern
                        ? new GatePalette(city, true, "#e61912", "#181b1f", "#181b1f", "#e61912", "#1a68e8", "#eef1f4", "#58b8f2", "#9c161d", 1f, AccentKind.XianFacialTablet)
                        : new GatePalette(city, false, null, "#181b1f", "#181b1f", "#d61c1c", "#246b48", "#2456d8", "#dce8f2", "#96141a", 1f, AccentKind.XianCrimsonSpine);
                case "zhengzhou":
                    return modern
                        ? new GatePalette(city, true, null, line, line, line, "#e6e4ec", "#eef1f4", "#2c262e", "#d8e4ec", 0.34f, AccentKind.ZhengzhouFacialTablet)
                        : new GatePalette(city, false, null, "#4b5158", "#4b5158", "#3a3f46", "#2b5ea8", "#e07828", "#2b5ea8", "#ce202a", 1f, AccentKind.ZhengzhouBlueCollar);
                default:
                    return modern
                        ? new GatePalette("guangzhou", true, null, "#1b6fd6", null, "#1b6fd6", "#1b6fd6", "#eef1f4", "#46525f", "#bc3a2f", 1f, AccentKind.None)
                        : new GatePalette("guangzhou", false, null, "#28356a", "#28356a", "#3c434c", "#1b6fd6", "#eef1f4", "#46525f", "#bc3a2f", 1f, AccentKind.None);
            }
        }

        public static void Apply(Transform instance, bool modern, string cityStyle, string primaryLineHex, OpeningPalette paint) {
            if (instance == null || paint == null || !paint.HasMaterials) return;
            string city = StationTvmStyle.NormalizeCity(cityStyle);
            if (string.Equals(city, "guangzhou", StringComparison.Ordinal)) return;

            string lineHex = StationTvmStyle.PrimaryLineHex(city, primaryLineHex);
            var pal = Resolve(city, modern, lineHex);
            Material templateLit = null;
            Material templateBlack = null;

            var renderers = instance.GetComponentsInChildren<MeshRenderer>(true);
            for (int i = 0; i < renderers.Length; i++) {
                var renderer = renderers[i];
                if (renderer == null) continue;
                var src = renderer.sharedMaterial;
                if (src == null) continue;
                string node = renderer.gameObject.name ?? "";
                string matBase = OutdoorModuleViews.MaterialBaseName(src.name);

                if (templateLit == null && (string.Equals(matBase, "gateNavy", StringComparison.OrdinalIgnoreCase) ||
                                            string.Equals(matBase, "blue", StringComparison.OrdinalIgnoreCase) ||
                                            string.Equals(matBase, "darkSteel", StringComparison.OrdinalIgnoreCase))) {
                    templateLit = src;
                }
                if (templateBlack == null && string.Equals(matBase, "black", StringComparison.OrdinalIgnoreCase)) {
                    templateBlack = src;
                }

                // Never re-skin indicators or fence panels.
                if (string.Equals(node, "entry-arrow", StringComparison.Ordinal) ||
                    string.Equals(node, "no-entry-cross", StringComparison.Ordinal) ||
                    string.Equals(matBase, "gatePanel", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(matBase, "gatePanelBack", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(matBase, "gateCross", StringComparison.OrdinalIgnoreCase) ||
                    node.StartsWith("fence panel", StringComparison.Ordinal)) {
                    continue;
                }

                // Wing flaps (moving leaves under `wing`).
                if (string.Equals(node, "left-leaf", StringComparison.Ordinal) ||
                    string.Equals(node, "right-leaf", StringComparison.Ordinal) ||
                    string.Equals(matBase, "gateWing", StringComparison.OrdinalIgnoreCase)) {
                    var wingMat = paint.GetOrCreateCityMaterial(
                        "gate-wing|" + pal.WingHex + "|" + Mathf.RoundToInt(pal.WingOpacity * 100f),
                        () => CreateGateWingMaterial(src, pal.WingHex, pal.WingOpacity));
                    if (wingMat != null) renderer.sharedMaterial = wingMat;
                    continue;
                }

                string hex = null;
                float roughness = 0.42f;
                float metalness = 0.12f;

                if (string.Equals(node, "gate-body", StringComparison.Ordinal)) {
                    hex = pal.BodyHex;
                    roughness = 0.38f;
                } else if (string.Equals(node, "gate-belt", StringComparison.Ordinal)) {
                    hex = pal.BeltHex;
                } else if (string.Equals(matBase, "trainGlass", StringComparison.OrdinalIgnoreCase)) {
                    hex = pal.LcdHex;
                    roughness = 0.20f;
                    metalness = 0.15f;
                } else if (modern) {
                    if (string.Equals(matBase, "steel", StringComparison.OrdinalIgnoreCase)) {
                        // Modern sloped hood & cylindrical crown (everything steel except `gate-body`).
                        hex = pal.HeadHex;
                        roughness = 0.40f;
                    } else if (string.Equals(matBase, "blue", StringComparison.OrdinalIgnoreCase)) {
                        // Distinguish circular crown ends (radius 0.125 -> size ~0.25) from sloped reader pad (size ~0.13).
                        var mf = renderer.GetComponent<MeshFilter>();
                        var size = mf != null && mf.sharedMesh != null ? mf.sharedMesh.bounds.size : Vector3.zero;
                        bool isCrownEnd = Mathf.Max(size.x, Mathf.Max(size.y, size.z)) > 0.19f;
                        hex = isCrownEnd ? pal.CapHex : pal.ReaderHex;
                        roughness = isCrownEnd ? 0.42f : 0.40f;
                    } else if (string.Equals(matBase, "white", StringComparison.OrdinalIgnoreCase)) {
                        hex = pal.StickerHex;
                        roughness = 0.42f;
                        metalness = 0.06f;
                    }
                } else {
                    if (string.Equals(matBase, "gateNavy", StringComparison.OrdinalIgnoreCase)) {
                        hex = pal.HeadHex;
                        roughness = 0.40f;
                    } else if (string.Equals(matBase, "darkSteel", StringComparison.OrdinalIgnoreCase)) {
                        // Top cap sits near y ~ 1.0 in holder space; plinth sits at y ~ 0.04.
                        var mf = renderer.GetComponent<MeshFilter>();
                        bool isTopCap = mf != null && mf.sharedMesh != null && mf.sharedMesh.bounds.center.z > 0.5f;
                        if (isTopCap) {
                            hex = pal.CapHex;
                            roughness = 0.42f;
                            metalness = 0.14f;
                        }
                    } else if (string.Equals(matBase, "blue", StringComparison.OrdinalIgnoreCase)) {
                        hex = pal.ReaderHex;
                        roughness = 0.40f;
                        metalness = 0.08f;
                    } else if (string.Equals(node, "reader-sticker", StringComparison.Ordinal)) {
                        hex = pal.StickerHex;
                        roughness = 0.42f;
                        metalness = 0.06f;
                    }
                }

                if (string.IsNullOrEmpty(hex)) continue;
                var tinted = paint.GetOrCreateCityMaterial(
                    "gate-lit|" + (src.shader != null ? src.shader.name : "") + "|" + hex + "|" + Mathf.RoundToInt(roughness * 100f),
                    () => CreatePaintedMaterial(src, hex, roughness, metalness));
                if (tinted != null) renderer.sharedMaterial = tinted;
            }

            if (pal.Accent != AccentKind.None) {
                AddAccents(instance, pal.Accent, lineHex, paint, templateLit, templateBlack);
            }
        }

        static Material CreatePaintedMaterial(Material template, string hex, float roughness, float metalness) {
            if (!ColorUtility.TryParseHtmlString(hex, out var colour)) return null;
            var mat = template != null
                ? new Material(template) { name = "gate-city-" + hex, renderQueue = template.renderQueue }
                : new Material(Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Standard")) { name = "gate-city-" + hex };
            StationTvmStyle.ApplySolidColour(mat, colour, roughness, metalness);
            return mat;
        }

        static Material CreateUnlitMaterial(Material fallbackTemplate, string hex) {
            if (!ColorUtility.TryParseHtmlString(hex, out var colour)) return null;
            var unlitShader = Shader.Find("Universal Render Pipeline/Unlit") ?? Shader.Find("Unlit/Color");
            Material mat;
            if (unlitShader != null) {
                mat = new Material(unlitShader) { name = "gate-city-led-" + hex };
                StationTvmStyle.ApplySolidColour(mat, colour, 0.2f, 0f);
                return mat;
            }
            mat = CreatePaintedMaterial(fallbackTemplate, hex, 0.2f, 0f);
            if (mat != null && mat.HasProperty("_EmissionColor")) {
                mat.EnableKeyword("_EMISSION");
                mat.SetColor("_EmissionColor", colour);
            }
            return mat;
        }

        static Material CreateGateWingMaterial(Material template, string hex, float opacity) {
            if (!ColorUtility.TryParseHtmlString(hex, out var colour)) return null;
            if (opacity < 0.999f) {
                var litShader = Shader.Find("Universal Render Pipeline/Lit") ?? (template != null ? template.shader : null);
                if (litShader == null) return null;
                colour.a = opacity;
                var mat = new Material(litShader) { name = "gate-wing-glass-" + hex };
                StationTvmStyle.ApplySolidColour(mat, colour, 0.18f, 0.05f);
                StationGlass.MakeTransparent(mat, opacity);
                if (mat.HasProperty("_Cull")) mat.SetFloat("_Cull", 0f);
                return mat;
            }
            return CreatePaintedMaterial(template, hex, 0.35f, 0.10f);
        }

        static void AddAccents(
            Transform instance,
            AccentKind accent,
            string lineHex,
            OpeningPalette paint,
            Material templateLit,
            Material templateBlack) {
            var boxMesh = paint.GetOrCreateUnitBoxMesh();
            if (boxMesh == null) return;

            Material Lit(string hex, float r = 0.42f, float m = 0.10f) =>
                paint.GetOrCreateCityMaterial("gate-acc|" + hex + "|" + Mathf.RoundToInt(r * 100f),
                    () => CreatePaintedMaterial(templateLit, hex, r, m));
            Material Led(string hex) =>
                paint.GetOrCreateCityMaterial("gate-led|" + hex,
                    () => CreateUnlitMaterial(templateLit, hex));
            Material Black() => templateBlack != null ? templateBlack : Lit("#1b1e24", 0.45f, 0.08f);

            void AddBox(Material mat, float x, float y, float z, float w, float d, float h, string name = "gate-city-accent") {
                if (mat == null) return;
                var go = new GameObject(name);
                go.transform.SetParent(instance, false);
                go.transform.localPosition = OpeningModuleViews.Local(x, y, z);
                go.transform.localScale = OpeningModuleViews.LocalSize(w, d, h);
                var mf = go.AddComponent<MeshFilter>();
                mf.sharedMesh = boxMesh;
                var mr = go.AddComponent<MeshRenderer>();
                mr.sharedMaterial = mat;
            }

            const float cx = GateCenterX;
            switch (accent) {
                case AccentKind.ShenzhenQrBox:
                    for (int s = -1; s <= 1; s += 2) {
                        AddBox(Black(), cx, s * 0.464f, 0.70f, 0.115f, 0.022f, 0.085f);
                        AddBox(Led("#f8fafc"), cx, s * 0.476f, 0.70f, 0.078f, 0.006f, 0.052f);
                    }
                    break;
                case AccentKind.ShenzhenGreenWrap:
                    for (int s = -1; s <= 1; s += 2) {
                        AddBox(Lit("#1ea846"), cx, s * 0.454f, 0.21f, 0.24f, 0.012f, 0.24f);
                        AddBox(Lit("#1ea846"), cx, s * 0.454f, 0.70f, 0.24f, 0.012f, 0.26f);
                        AddBox(Black(), cx, s * 0.464f, 0.76f, 0.12f, 0.020f, 0.085f);
                        AddBox(Led("#f8fafc"), cx, s * 0.475f, 0.76f, 0.082f, 0.006f, 0.054f);
                    }
                    break;
                case AccentKind.ShanghaiAmberStrip:
                    for (int s = -1; s <= 1; s += 2) {
                        AddBox(Lit("#e8ac14", 0.40f), cx, s * 0.456f, 0.60f, 0.14f, 0.012f, 0.052f);
                        AddBox(Led("#1ef562"), cx, s * 0.456f, 0.21f, 0.028f, 0.012f, 0.20f, "gate-city-led");
                    }
                    break;
                case AccentKind.ShanghaiVerticalLed:
                    for (int s = -1; s <= 1; s += 2) {
                        AddBox(Led("#1ef562"), cx, s * 0.456f, 0.21f, 0.032f, 0.014f, 0.24f, "gate-city-led");
                        AddBox(Led("#1ef060"), cx, s * 0.456f, 0.64f, 0.11f, 0.014f, 0.022f, "gate-city-led");
                        AddBox(Black(), cx, s * 0.457f, 0.77f, 0.11f, 0.016f, 0.08f);
                        AddBox(Led("#f0eef0"), cx, s * 0.466f, 0.77f, 0.072f, 0.006f, 0.05f);
                    }
                    break;
                case AccentKind.BeijingYellowHood:
                    for (int s = -1; s <= 1; s += 2) {
                        AddBox(Lit("#f5c216", 0.40f), cx, s * 0.462f, 0.70f, 0.165f, 0.030f, 0.11f);
                        AddBox(Black(), cx, s * 0.476f, 0.70f, 0.10f, 0.008f, 0.062f);
                    }
                    break;
                case AccentKind.BeijingYellowStripe:
                    for (int s = -1; s <= 1; s += 2) {
                        AddBox(Lit("#f4c826", 0.38f), cx, s * 0.456f, 0.84f, 0.28f, 0.016f, 0.048f);
                    }
                    AddBox(Led("#e8eef4"), cx, 0f, 1.255f, 0.14f, 0.10f, 0.016f, "gate-city-led");
                    break;
                case AccentKind.ChengduSunbirdRing:
                    for (int s = -1; s <= 1; s += 2) {
                        AddBox(Lit("#ea8020"), cx, s * 0.458f, 0.70f, 0.14f, 0.020f, 0.074f);
                    }
                    break;
                case AccentKind.ChengduTopLed:
                    AddBox(Led("#e4e8ec"), cx, 0f, 1.255f, 0.18f, 0.12f, 0.016f, "gate-city-led");
                    for (int s = -1; s <= 1; s += 2) {
                        AddBox(Lit("#f5c418", 0.36f), cx, s * 0.456f, 0.74f, 0.12f, 0.014f, 0.12f);
                        AddBox(Black(), cx, s * 0.464f, 0.74f, 0.072f, 0.006f, 0.072f);
                    }
                    break;
                case AccentKind.ChongqingSkyAccent:
                    for (int s = -1; s <= 1; s += 2) {
                        AddBox(Lit("#2793d8", 0.38f), cx, s * 0.458f, 0.71f, 0.16f, 0.020f, 0.095f);
                        AddBox(Lit("#e2a41e"), cx, s * 0.456f, 0.62f, 0.12f, 0.016f, 0.032f);
                    }
                    break;
                case AccentKind.ChongqingCrtGreen:
                    for (int s = -1; s <= 1; s += 2) {
                        AddBox(Lit("#0fa67e"), cx, s * 0.454f, 0.21f, 0.24f, 0.012f, 0.24f);
                        AddBox(Lit("#0fa67e"), cx, s * 0.454f, 0.69f, 0.24f, 0.012f, 0.24f);
                        AddBox(Led("#1ee85a"), cx, s * 0.458f, 0.84f, 0.25f, 0.018f, 0.036f, "gate-city-led");
                    }
                    break;
                case AccentKind.WuhanYellowQr:
                    for (int s = -1; s <= 1; s += 2) {
                        AddBox(Lit("#e6d624", 0.38f), cx, s * 0.462f, 0.71f, 0.155f, 0.028f, 0.112f);
                        AddBox(Led("#f8fff0"), cx, s * 0.476f, 0.71f, 0.10f, 0.008f, 0.072f, "gate-city-led");
                    }
                    break;
                case AccentKind.NanjingYellowDeck:
                    for (int s = -1; s <= 1; s += 2) {
                        AddBox(Lit("#e0cc22"), cx, s * 0.456f, 0.72f, 0.20f, 0.014f, 0.13f);
                        AddBox(Lit("#1e2e58", 0.35f), cx, s * 0.463f, 0.755f, 0.14f, 0.008f, 0.042f);
                    }
                    break;
                case AccentKind.TianjinCrimsonBand:
                    for (int s = -1; s <= 1; s += 2) {
                        AddBox(Lit("#b61e2e"), cx, s * 0.456f, 0.59f, 0.24f, 0.014f, 0.07f);
                    }
                    break;
                case AccentKind.TianjinCobaltVermilion:
                    AddBox(Lit("#2a64ad", 0.40f), cx, 0f, 1.255f, 0.24f, 0.12f, 0.022f);
                    for (int s = -1; s <= 1; s += 2) {
                        AddBox(Lit("#de3128"), cx, s * 0.454f, 0.21f, 0.24f, 0.012f, 0.24f);
                        AddBox(Lit("#de3128"), cx, s * 0.454f, 0.70f, 0.24f, 0.012f, 0.26f);
                    }
                    break;
                case AccentKind.HangzhouAlipayWrap:
                    for (int s = -1; s <= 1; s += 2) {
                        AddBox(Lit("#108ee9", 0.40f), cx, s * 0.454f, 0.21f, 0.24f, 0.012f, 0.24f);
                        AddBox(Lit("#c82e3a", 0.40f), cx, s * 0.460f, 0.70f, 0.15f, 0.024f, 0.10f);
                    }
                    break;
                case AccentKind.HangzhouGreenPill:
                    for (int s = -1; s <= 1; s += 2) {
                        AddBox(Led("#24f06a"), cx, s * 0.456f, 0.68f, 0.15f, 0.016f, 0.036f, "gate-city-led");
                        AddBox(Led("#24f06a"), cx, s * 0.456f, 0.24f, 0.05f, 0.014f, 0.05f, "gate-city-led");
                    }
                    break;
                case AccentKind.XianCrimsonSpine:
                    AddBox(Lit("#d61c1c", 0.40f), cx, 0f, 1.028f, 0.075f, 0.52f, 0.014f);
                    for (int s = -1; s <= 1; s += 2) {
                        AddBox(Lit("#246b48"), cx, s * 0.458f, 0.68f, 0.14f, 0.018f, 0.07f);
                    }
                    break;
                case AccentKind.XianFacialTablet:
                    AddBox(Lit("#d0d5da", 0.32f, 0.35f), cx, 0f, 1.256f, 0.125f, 0.024f, 0.084f, "gate-facial-tablet");
                    for (int s = -1; s <= 1; s += 2) {
                        AddBox(Led("#58b8f2"), cx, s * 0.014f, 1.264f, 0.102f, 0.006f, 0.056f, "gate-facial-screen");
                        AddBox(Lit("#1a68e8", 0.38f), cx, s * 0.458f, 0.74f, 0.14f, 0.018f, 0.09f);
                    }
                    break;
                case AccentKind.ZhengzhouBlueCollar:
                    for (int s = -1; s <= 1; s += 2) {
                        AddBox(Lit("#2b5ea8", 0.40f), cx, s * 0.458f, 0.70f, 0.16f, 0.022f, 0.10f);
                        AddBox(Lit("#e07828", 0.40f), cx, s * 0.464f, 0.77f, 0.11f, 0.012f, 0.028f);
                    }
                    break;
                case AccentKind.ZhengzhouFacialTablet:
                    AddBox(Black(), cx, 0f, 1.256f, 0.125f, 0.024f, 0.082f, "gate-facial-tablet");
                    for (int s = -1; s <= 1; s += 2) {
                        AddBox(Led("#58b8f2"), cx, s * 0.014f, 1.264f, 0.102f, 0.006f, 0.054f, "gate-facial-screen");
                        AddBox(Lit(lineHex), cx, s * 0.454f, 0.70f, 0.24f, 0.012f, 0.24f);
                    }
                    break;
            }
        }
    }
}

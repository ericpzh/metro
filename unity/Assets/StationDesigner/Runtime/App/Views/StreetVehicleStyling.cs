using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using Metro.Build;
using Metro.View;
using UnityEngine;

namespace Metro.App.Views {
    /// <summary>
    /// Stores the immutable prefab template materials captured on first styling pass so a live
    /// city switch (e.g. Guangzhou -> Beijing -> Shanghai -> Guangzhou) always clones cleanly
    /// from the original prefab materials without drift or losing GPU instancing.
    /// </summary>
    internal sealed class StreetVehicleMaterialTemplates : MonoBehaviour {
        public MeshRenderer[] Renderers = Array.Empty<MeshRenderer>();
        public Material[] Originals = Array.Empty<Material>();
        public string[] Slots = Array.Empty<string>();
        public bool Captured;
    }

    /// <summary>
    /// Runtime city-aware bus livery material overrides and GA 36-2018 Chinese license plate
    /// <see cref="Texture2D"/> generator for both parked street vehicles and moving road traffic.
    ///
    /// Renders directly on CPU using the pre-baked <c>Resources/StreetFleet/PlateGlyphAtlas.bytes</c>
    /// bitmap atlas so every Chinese province glyph (<c>粤沪京川渝鄂苏津浙陕豫</c>) and serial
    /// character renders razor-sharp across EditMode headless tests, Live Editor, and Windows IL2CPP.
    /// </summary>
    public static class StreetVehicleStyling {
        public const int PlateWidth = 512;
        public const int PlateHeight = 160;
        public const string GlyphAtlasResourcePath = "StreetFleet/PlateGlyphAtlas";
        /// <summary>Number of distinct moving-traffic plate textures cached per (city, variant).</summary>
        public const int TrafficPlatePoolSize = 8;

        readonly struct GlyphBitmap {
            public readonly int Width;
            public readonly int Height;
            public readonly byte[] Alpha;

            public GlyphBitmap(int width, int height, byte[] alpha) {
                Width = width;
                Height = height;
                Alpha = alpha;
            }
        }

        static Dictionary<char, GlyphBitmap> glyphCache;
        static bool glyphAtlasLoaded;

        /// <summary>Per-world or per-RoadVehicleViews owner for cloned livery/plate materials &amp; textures.</summary>
        public sealed class Scope : IDisposable {
            public readonly Dictionary<string, Material> LiveryMaterials =
                new Dictionary<string, Material>(StringComparer.Ordinal);
            public readonly Dictionary<string, Material> PlateMaterials =
                new Dictionary<string, Material>(StringComparer.Ordinal);
            public readonly Dictionary<string, Texture2D> PlateTextures =
                new Dictionary<string, Texture2D>(StringComparer.Ordinal);
            readonly List<UnityEngine.Object> owned = new List<UnityEngine.Object>();

            internal void Own(UnityEngine.Object obj) {
                if (obj != null) owned.Add(obj);
            }

            public void Dispose() {
                for (int i = 0; i < owned.Count; i++) {
                    var obj = owned[i];
                    if (!obj) continue;
                    if (Application.isPlaying) UnityEngine.Object.Destroy(obj);
                    else UnityEngine.Object.DestroyImmediate(obj);
                }
                owned.Clear();
                LiveryMaterials.Clear();
                PlateMaterials.Clear();
                PlateTextures.Clear();
            }
        }

        /// <summary>True when the pre-baked Chinese/ASCII plate glyph atlas loaded from Resources.</summary>
        public static bool HasGlyphAtlas {
            get {
                EnsureGlyphAtlas();
                return glyphCache != null && glyphCache.Count > 0;
            }
        }

        /// <summary>True if the loaded glyph atlas contains a rasterized glyph for <paramref name="ch"/>.</summary>
        public static bool HasGlyph(char ch) {
            EnsureGlyphAtlas();
            return glyphCache != null && glyphCache.ContainsKey(ch);
        }

        static void EnsureGlyphAtlas() {
            if (glyphAtlasLoaded) return;
            glyphAtlasLoaded = true;
            var asset = Resources.Load<TextAsset>(GlyphAtlasResourcePath);
            if (asset == null || asset.bytes == null || asset.bytes.Length < 8) return;
            try {
                using var ms = new MemoryStream(asset.bytes);
                using var gz = new GZipStream(ms, CompressionMode.Decompress);
                using var reader = new BinaryReader(gz);
                byte m0 = reader.ReadByte(), m1 = reader.ReadByte(), m2 = reader.ReadByte(), m3 = reader.ReadByte();
                if (m0 != (byte)'P' || m1 != (byte)'G' || m2 != (byte)'L' || m3 != (byte)'1') return;
                int count = reader.ReadUInt16();
                var map = new Dictionary<char, GlyphBitmap>(count);
                for (int i = 0; i < count; i++) {
                    char ch = (char)reader.ReadUInt16();
                    int w = reader.ReadByte();
                    int h = reader.ReadByte();
                    byte[] alpha = reader.ReadBytes(w * h);
                    if (alpha.Length == w * h) {
                        map[ch] = new GlyphBitmap(w, h, alpha);
                    }
                }
                glyphCache = map;
            } catch (Exception ex) {
                Debug.LogWarning("StreetVehicleStyling: failed to decode PlateGlyphAtlas: " + ex.Message);
            }
        }

        /// <summary>Extract the authored material slot name (`paint`, `pale`, `accent`, `contrast`, `plate`) from an imported StreetFleet material.</summary>
        public static string MaterialSlotName(Material mat) {
            if (mat == null) return "";
            var name = mat.name ?? "";
            if (name.EndsWith(" (Instance)", StringComparison.Ordinal)) {
                name = name.Substring(0, name.Length - " (Instance)".Length);
            }
            int colon = name.LastIndexOf(':');
            if (colon >= 0 && colon + 1 < name.Length) {
                var slot = name.Substring(colon + 1);
                int bracket = slot.IndexOf(" [", StringComparison.Ordinal);
                return bracket >= 0 ? slot.Substring(0, bracket) : slot;
            }
            // Fallback for legacy v2 assets where only texture name identifies the plate slot.
            if (mat.HasProperty("_BaseMap")) {
                var tex = mat.GetTexture("_BaseMap");
                if (tex != null && string.Equals(tex.name, "Plate", StringComparison.Ordinal)) return "plate";
            }
            return "";
        }

        static StreetVehicleMaterialTemplates CaptureTemplates(GameObject root) {
            var state = root.GetComponent<StreetVehicleMaterialTemplates>();
            if (state != null && state.Captured) return state;
            if (state == null) state = root.AddComponent<StreetVehicleMaterialTemplates>();
            var renderers = root.GetComponentsInChildren<MeshRenderer>(true);
            var originals = new Material[renderers.Length];
            var slots = new string[renderers.Length];
            for (int i = 0; i < renderers.Length; i++) {
                var mr = renderers[i];
                var mat = mr != null ? mr.sharedMaterial : null;
                originals[i] = mat;
                slots[i] = MaterialSlotName(mat);
            }
            state.Renderers = renderers;
            state.Originals = originals;
            state.Slots = slots;
            state.Captured = true;
            return state;
        }

        /// <summary>
        /// Apply city-matched transit bus livery overrides (for <c>bus-orange</c>, <c>bus-red</c>,
        /// <c>bus-mosaic</c>) and a city-matched GA 36-2018 license plate texture (for all 4-wheelers)
        /// to <paramref name="root"/>. Safe to call repeatedly when switching <paramref name="city"/>.
        /// </summary>
        public static LicensePlateSpec Apply(GameObject root, string variant, string city,
            string instanceSeed, Scope scope, StationWorldView world = null, bool recapture = true) {
            if (root == null || scope == null) return default;
            var normCity = StreetVehicleCitySpec.NormalizeCity(city);
            var templates = CaptureTemplates(root);

            bool hasBusLivery = StreetVehicleCitySpec.TryGetBusLivery(normCity, variant, out var busPalette);
            bool overrideBus = hasBusLivery && !string.Equals(normCity, "guangzhou", StringComparison.Ordinal);
            var plateSpec = StreetVehicleCitySpec.GeneratePlate(normCity, variant, instanceSeed);
            var visibilityTarget = recapture ? root.GetComponentInParent<StationVisibilityTarget>(true) : null;

            for (int i = 0; i < templates.Renderers.Length; i++) {
                var mr = templates.Renderers[i];
                var original = templates.Originals[i];
                if (mr == null || original == null) continue;
                var slot = templates.Slots[i];
                Material next = original;

                if (string.Equals(slot, "plate", StringComparison.Ordinal) && plateSpec.IsValid) {
                    next = GetOrCreatePlateMaterial(scope, original, plateSpec);
                } else if (overrideBus && !string.IsNullOrEmpty(slot)) {
                    var hex = busPalette.ColorForSlot(slot);
                    if (!string.IsNullOrEmpty(hex)) {
                        next = GetOrCreateLiveryMaterial(scope, original, normCity, variant, slot, hex);
                    }
                }

                if (!ReferenceEquals(mr.sharedMaterial, next)) {
                    mr.sharedMaterial = next;
                    if (visibilityTarget != null) {
                        visibilityTarget.Recapture(mr);
                    }
                }
            }
            return plateSpec;
        }

        static Material GetOrCreateLiveryMaterial(Scope scope, Material template, string city,
            string variant, string slot, string hex) {
            string key = template.GetEntityId() + "|" + city + "|" + variant + "|" + slot + "|" + hex;
            if (scope.LiveryMaterials.TryGetValue(key, out var existing) && existing != null) return existing;
            var mat = new Material(template) {
                name = city + "|" + template.name,
                enableInstancing = template.enableInstancing,
            };
            if (ColorUtility.TryParseHtmlString(hex, out var srgb)) {
                mat.SetColor("_BaseColor", srgb);
            }
            scope.LiveryMaterials[key] = mat;
            scope.Own(mat);
            return mat;
        }

        static Material GetOrCreatePlateMaterial(Scope scope, Material template, LicensePlateSpec spec) {
            string plateKey = ((int)spec.Style) + "|" + spec.FullText;
            string matKey = template.GetEntityId() + "|" + plateKey;
            if (scope.PlateMaterials.TryGetValue(matKey, out var existing) && existing != null) return existing;

            if (!scope.PlateTextures.TryGetValue(plateKey, out var tex) || tex == null) {
                tex = PaintPlateTexture(spec);
                scope.PlateTextures[plateKey] = tex;
                scope.Own(tex);
            }
            var mat = new Material(template) {
                name = "plate:" + spec.FullText,
                enableInstancing = template.enableInstancing,
            };
            mat.SetColor("_BaseColor", Color.white);
            mat.SetTexture("_BaseMap", tex);
            scope.PlateMaterials[matKey] = mat;
            scope.Own(mat);
            return mat;
        }

        /// <summary>
        /// Paint a crisp 512x160 GA 36-2018 license plate <see cref="Texture2D"/> entirely on CPU.
        /// Mirrors <c>tools/blender-vehicles/plate-gen.mjs</c> colours, border, mounting holes,
        /// NEV emblem, and glyph layout.
        /// </summary>
        public static Texture2D PaintPlateTexture(LicensePlateSpec spec) {
            EnsureGlyphAtlas();
            int w = PlateWidth;
            int h = PlateHeight;
            var pixels = new Color32[w * h];

            bool isSmallNev = spec.Style == LicensePlateStyle.EvSmall || spec.Style == LicensePlateStyle.PhevSmall;
            bool isLargeNev = spec.Style == LicensePlateStyle.EvLarge;
            bool isBlue = spec.Style == LicensePlateStyle.GasSmall;

            // 1. Background fill obeying official GA 36-2018 colour rules (top-down py: 0=top .. h-1=bottom).
            int splitX = Mathf.RoundToInt(w * 0.310f);
            for (int py = 0; py < h; py++) {
                float t = py / (float)(h - 1);
                int row = (h - 1 - py) * w;
                if (isSmallNev) {
                    Color32 bg = SampleSmallNevGradient(t);
                    for (int px = 0; px < w; px++) pixels[row + px] = bg;
                } else if (isLargeNev) {
                    Color32 yCol = LerpColor32(new Color32(0xf9, 0xd0, 0x28, 255), new Color32(0xe8, 0xb6, 0x12, 255), t);
                    Color32 gCol = LerpColor32(new Color32(0x44, 0xd0, 0x76, 255), new Color32(0x27, 0xae, 0x59, 255), t);
                    for (int px = 0; px < splitX; px++) pixels[row + px] = yCol;
                    for (int px = splitX; px < w; px++) pixels[row + px] = gCol;
                } else if (isBlue) {
                    Color32 bg = t < 0.5f
                        ? LerpColor32(new Color32(0x1a, 0x53, 0xb8, 255), new Color32(0x15, 0x49, 0xa6, 255), t * 2f)
                        : LerpColor32(new Color32(0x15, 0x49, 0xa6, 255), new Color32(0x10, 0x3b, 0x8c, 255), (t - 0.5f) * 2f);
                    for (int px = 0; px < w; px++) pixels[row + px] = bg;
                } else {
                    Color32 bg = t < 0.5f
                        ? LerpColor32(new Color32(0xf8, 0xce, 0x24, 255), new Color32(0xf4, 0xc4, 0x18, 255), t * 2f)
                        : LerpColor32(new Color32(0xf4, 0xc4, 0x18, 255), new Color32(0xe3, 0xb0, 0x0f, 255), (t - 0.5f) * 2f);
                    for (int px = 0; px < w; px++) pixels[row + px] = bg;
                }
            }

            Color32 fg = isBlue ? new Color32(0xf6, 0xf8, 0xfc, 255) : new Color32(0x11, 0x15, 0x1a, 255);

            // 2. Crisp anti-aliased rounded inner border.
            float pad = Mathf.Round(h * 0.055f);
            float rad = Mathf.Round(h * 0.085f);
            float halfStroke = Mathf.Max(3f, Mathf.Round(h * 0.028f)) * 0.5f;
            float cxBox = w * 0.5f;
            float cyBox = h * 0.5f;
            float hxBox = cxBox - pad - rad;
            float hyBox = cyBox - pad - rad;
            for (int py = 0; py < h; py++) {
                float dy = Mathf.Abs((py + 0.5f) - cyBox) - hyBox;
                int row = (h - 1 - py) * w;
                for (int px = 0; px < w; px++) {
                    float dx = Mathf.Abs((px + 0.5f) - cxBox) - hxBox;
                    float ox = Mathf.Max(dx, 0f);
                    float oy = Mathf.Max(dy, 0f);
                    float sdf = Mathf.Sqrt(ox * ox + oy * oy) + Mathf.Min(Mathf.Max(dx, dy), 0f) - rad;
                    float dist = Mathf.Abs(sdf) - halfStroke;
                    if (dist < 1f) {
                        float a = Mathf.Clamp01(0.5f - dist);
                        if (a > 0f) pixels[row + px] = Blend(pixels[row + px], fg, a);
                    }
                }
            }

            // 3. Subtle mounting bolt holes (2 top, 2 bottom).
            Color32 boltCol = isBlue ? new Color32(255, 255, 255, 72) : new Color32(17, 21, 26, 61);
            float boltR = h * 0.022f;
            foreach (float fx in new[] { 0.22f, 0.78f }) {
                foreach (float fy in new[] { 0.135f, 0.865f }) {
                    DrawDisc(pixels, w, h, w * fx, h * fy, boltR, boltCol, boltCol.a / 255f);
                }
            }

            // 4. Typography & separator emblem matching GA 36-2018 layout.
            bool is8Char = isSmallNev || isLargeNev;
            float cy = h * 0.525f;

            // Province glyph (粤/沪/京/川/渝/鄂/苏/津/浙/陕/豫).
            if (!string.IsNullOrEmpty(spec.Province)) {
                BlitGlyph(pixels, w, h, spec.Province[0], w * (is8Char ? 0.098f : 0.108f), cy, fg, 1.0f);
            }

            // City letter (A..Z).
            if (!string.IsNullOrEmpty(spec.CityLetter)) {
                BlitGlyph(pixels, w, h, spec.CityLetter[0], w * (is8Char ? 0.218f : 0.240f), cy + h * 0.015f, fg, 1.0f);
            }

            // Separator emblem (green circular NEV badge on small EV/PHEV, solid dot on others).
            float dotX = w * (is8Char ? 0.294f : 0.324f);
            if (isSmallNev) {
                float rOuter = h * 0.068f;
                float ringHalf = Mathf.Max(2f, h * 0.018f) * 0.5f;
                DrawRing(pixels, w, h, dotX, cy, rOuter, ringHalf, new Color32(0x18, 0x7c, 0x3f, 255));
                DrawDisc(pixels, w, h, dotX, cy, rOuter * 0.48f, new Color32(0x1d, 0x96, 0x4b, 255), 1.0f);
            } else {
                DrawDisc(pixels, w, h, dotX, cy, h * 0.042f, fg, 1.0f);
            }

            // Serial characters (6 chars for EV/PHEV, 5 chars for ICE/Gas).
            var code = spec.Code ?? "";
            float xStart = w * (is8Char ? 0.372f : 0.415f);
            float xEnd = w * (is8Char ? 0.918f : 0.900f);
            float step = code.Length > 1 ? (xEnd - xStart) / (code.Length - 1) : 0f;
            float scaleX = is8Char ? 0.96f : 1.04f;
            for (int i = 0; i < code.Length; i++) {
                BlitGlyph(pixels, w, h, code[i], xStart + step * i, cy + h * 0.015f, fg, scaleX);
            }

            var texture = new Texture2D(w, h, TextureFormat.RGBA32, true) {
                name = "Plate:" + spec.FullText,
                wrapMode = TextureWrapMode.Clamp,
                filterMode = FilterMode.Bilinear,
                anisoLevel = 4,
            };
            texture.SetPixels32(pixels);
            texture.Apply(updateMipmaps: true, makeNoLongerReadable: false);
            return texture;
        }

        static Color32 SampleSmallNevGradient(float t) {
            if (t <= 0.24f) {
                return LerpColor32(new Color32(0xf7, 0xfb, 0xf8, 255), new Color32(0xef, 0xf7, 0xf2, 255), t / 0.24f);
            }
            if (t <= 0.45f) {
                return LerpColor32(new Color32(0xef, 0xf7, 0xf2, 255), new Color32(0x9c, 0xe4, 0xb5, 255), (t - 0.24f) / 0.21f);
            }
            if (t <= 0.68f) {
                return LerpColor32(new Color32(0x9c, 0xe4, 0xb5, 255), new Color32(0x36, 0xc2, 0x69, 255), (t - 0.45f) / 0.23f);
            }
            return LerpColor32(new Color32(0x36, 0xc2, 0x69, 255), new Color32(0x27, 0xad, 0x59, 255), (t - 0.68f) / 0.32f);
        }

        static void BlitGlyph(Color32[] pixels, int w, int h, char ch, float cx, float cy, Color32 fg, float scaleX) {
            if (glyphCache == null || !glyphCache.TryGetValue(ch, out var g) || g.Alpha == null) {
                // Fallback solid block marker only if atlas resource is missing.
                int bw = 24, bh = 56;
                int x0 = Mathf.Clamp(Mathf.RoundToInt(cx - bw * 0.5f), 0, w - 1);
                int y0 = Mathf.Clamp(Mathf.RoundToInt(cy - bh * 0.5f), 0, h - 1);
                int x1 = Mathf.Clamp(x0 + bw, 0, w);
                int y1 = Mathf.Clamp(y0 + bh, 0, h);
                for (int py = y0; py < y1; py++) {
                    int row = (h - 1 - py) * w;
                    for (int px = x0; px < x1; px++) pixels[row + px] = fg;
                }
                return;
            }
            float dstW = g.Width * scaleX;
            float dstH = g.Height;
            float left = cx - dstW * 0.5f;
            float top = cy - dstH * 0.5f;
            int minX = Mathf.Max(0, Mathf.FloorToInt(left));
            int maxX = Mathf.Min(w - 1, Mathf.CeilToInt(left + dstW));
            int minY = Mathf.Max(0, Mathf.FloorToInt(top));
            int maxY = Mathf.Min(h - 1, Mathf.CeilToInt(top + dstH));
            for (int py = minY; py <= maxY; py++) {
                float sy = (py + 0.5f - top) - 0.5f;
                int sy0 = Mathf.FloorToInt(sy);
                int sy1 = sy0 + 1;
                if (sy1 < 0 || sy0 >= g.Height) continue;
                float fy = sy - sy0;
                sy0 = Mathf.Clamp(sy0, 0, g.Height - 1);
                sy1 = Mathf.Clamp(sy1, 0, g.Height - 1);
                int rowDst = (h - 1 - py) * w;
                int rowS0 = sy0 * g.Width;
                int rowS1 = sy1 * g.Width;
                for (int px = minX; px <= maxX; px++) {
                    float sx = (px + 0.5f - left) / scaleX - 0.5f;
                    int sx0 = Mathf.FloorToInt(sx);
                    int sx1 = sx0 + 1;
                    if (sx1 < 0 || sx0 >= g.Width) continue;
                    float fx = sx - sx0;
                    sx0 = Mathf.Clamp(sx0, 0, g.Width - 1);
                    sx1 = Mathf.Clamp(sx1, 0, g.Width - 1);
                    float a00 = g.Alpha[rowS0 + sx0];
                    float a10 = g.Alpha[rowS0 + sx1];
                    float a01 = g.Alpha[rowS1 + sx0];
                    float a11 = g.Alpha[rowS1 + sx1];
                    float aTop = a00 + (a10 - a00) * fx;
                    float aBot = a01 + (a11 - a01) * fx;
                    float alpha = (aTop + (aBot - aTop) * fy) / 255f;
                    if (alpha > 0.004f) {
                        pixels[rowDst + px] = Blend(pixels[rowDst + px], fg, alpha);
                    }
                }
            }
        }

        static void DrawDisc(Color32[] pixels, int w, int h, float cx, float cy, float r, Color32 col, float opacity) {
            int minX = Mathf.Max(0, Mathf.FloorToInt(cx - r - 1.5f));
            int maxX = Mathf.Min(w - 1, Mathf.CeilToInt(cx + r + 1.5f));
            int minY = Mathf.Max(0, Mathf.FloorToInt(cy - r - 1.5f));
            int maxY = Mathf.Min(h - 1, Mathf.CeilToInt(cy + r + 1.5f));
            for (int py = minY; py <= maxY; py++) {
                float dy = (py + 0.5f) - cy;
                int row = (h - 1 - py) * w;
                for (int px = minX; px <= maxX; px++) {
                    float dx = (px + 0.5f) - cx;
                    float d = Mathf.Sqrt(dx * dx + dy * dy) - r;
                    if (d < 1f) {
                        float a = Mathf.Clamp01(0.5f - d) * opacity;
                        if (a > 0f) pixels[row + px] = Blend(pixels[row + px], col, a);
                    }
                }
            }
        }

        static void DrawRing(Color32[] pixels, int w, int h, float cx, float cy, float r, float halfStroke, Color32 col) {
            float outer = r + halfStroke + 1.5f;
            int minX = Mathf.Max(0, Mathf.FloorToInt(cx - outer));
            int maxX = Mathf.Min(w - 1, Mathf.CeilToInt(cx + outer));
            int minY = Mathf.Max(0, Mathf.FloorToInt(cy - outer));
            int maxY = Mathf.Min(h - 1, Mathf.CeilToInt(cy + outer));
            for (int py = minY; py <= maxY; py++) {
                float dy = (py + 0.5f) - cy;
                int row = (h - 1 - py) * w;
                for (int px = minX; px <= maxX; px++) {
                    float dx = (px + 0.5f) - cx;
                    float d = Mathf.Abs(Mathf.Sqrt(dx * dx + dy * dy) - r) - halfStroke;
                    if (d < 1f) {
                        float a = Mathf.Clamp01(0.5f - d);
                        if (a > 0f) pixels[row + px] = Blend(pixels[row + px], col, a);
                    }
                }
            }
        }

        static Color32 LerpColor32(Color32 a, Color32 b, float t) {
            t = Mathf.Clamp01(t);
            return new Color32(
                (byte)Mathf.RoundToInt(a.r + (b.r - a.r) * t),
                (byte)Mathf.RoundToInt(a.g + (b.g - a.g) * t),
                (byte)Mathf.RoundToInt(a.b + (b.b - a.b) * t),
                255);
        }

        static Color32 Blend(Color32 dst, Color32 src, float a) {
            float inv = 1f - a;
            return new Color32(
                (byte)Mathf.RoundToInt(dst.r * inv + src.r * a),
                (byte)Mathf.RoundToInt(dst.g * inv + src.g * a),
                (byte)Mathf.RoundToInt(dst.b * inv + src.b * a),
                255);
        }
    }
}

using System;
using System.Collections.Generic;
using UnityEngine;

namespace Metro.App.Views {
    /// <summary>
    /// Cached procedural backlit green textures and materials for <c>exit-light</c>
    /// (疏散指示灯) wall-mounted signs and flush floor directional discs.
    /// Uses <c>Metro/Station Sign Face</c> so the glowing graphics stay crisp,
    /// self-lit, cutaway-aware, and Ghost/Clear-aware.
    /// </summary>
    public static class StationExitLightArtwork {
        static readonly Dictionary<string, Material> MaterialCache = new Dictionary<string, Material>(StringComparer.Ordinal);
        static readonly Dictionary<string, Texture2D> TextureCache = new Dictionary<string, Texture2D>(StringComparer.Ordinal);

        public static Material MaterialFor(string variant) {
            var key = string.IsNullOrEmpty(variant) ? "wall-left" : variant;
            if (MaterialCache.TryGetValue(key, out var cached) && cached != null) return cached;

            var tex = TextureFor(key);
            var shader = Shader.Find("Metro/Station Sign Face")
                ?? Shader.Find("Universal Render Pipeline/Unlit")
                ?? Shader.Find("Unlit/Texture");
            var mat = new Material(shader) {
                name = "exit-light-face-" + key,
                hideFlags = HideFlags.HideAndDontSave,
            };
            if (mat.HasProperty("_BaseMap")) mat.SetTexture("_BaseMap", tex);
            if (mat.HasProperty("_MainTex")) mat.SetTexture("_MainTex", tex);
            if (mat.HasProperty("_BaseColor")) mat.SetColor("_BaseColor", Color.white);
            if (mat.HasProperty("_SignGlow")) {
                bool wall = key.StartsWith("wall-", StringComparison.Ordinal);
                mat.SetVector("_SignGlow", new Vector4(wall ? 0.36f : 0.18f, wall ? 0.16f : 0.18f, 1f, 1f));
            }
            if (mat.HasProperty("_SignGround")) {
                mat.SetColor("_SignGround", new Color(0.024f, 0.098f, 0.051f, 1f));
            }
            MaterialCache[key] = mat;
            return mat;
        }

        public static Texture2D TextureFor(string variant) {
            var key = string.IsNullOrEmpty(variant) ? "wall-left" : variant;
            if (TextureCache.TryGetValue(key, out var cached) && cached != null) return cached;

            bool wall = key.StartsWith("wall-", StringComparison.Ordinal);
            string arrow = key.EndsWith("-right", StringComparison.Ordinal) ? "right"
                : key.EndsWith("-both", StringComparison.Ordinal) ? "both" : "left";

            var tex = wall ? BuildWallTexture(arrow) : BuildFloorTexture(arrow);
            tex.name = "exit-light-tex-" + key;
            tex.hideFlags = HideFlags.HideAndDontSave;
            TextureCache[key] = tex;
            return tex;
        }

        static Texture2D BuildWallTexture(string arrow) {
            const int w = 256;
            const int h = 112;
            var pixels = new Color32[w * h];
            var bg = new Color32(6, 25, 13, 255);
            var glowGreen = new Color32(58, 255, 132, 255);
            var softGlow = new Color32(28, 175, 82, 255);
            var darkCut = new Color32(7, 27, 14, 255);

            // Background with soft radial emerald backlight falloff
            float cx = w * 0.5f, cy = h * 0.5f;
            float maxR = w * 0.54f;
            for (int y = 0; y < h; y++) {
                for (int x = 0; x < w; x++) {
                    float dx = (x - cx) / maxR;
                    float dy = (y - cy) / (h * 0.65f);
                    float d = Mathf.Clamp01(Mathf.Sqrt(dx * dx + dy * dy));
                    float g = (1f - d) * (1f - d) * 0.24f;
                    pixels[y * w + x] = new Color32(
                        (byte)Mathf.Clamp(bg.r + g * 45f, 0, 255),
                        (byte)Mathf.Clamp(bg.g + g * 210f, 0, 255),
                        (byte)Mathf.Clamp(bg.b + g * 105f, 0, 255),
                        255);
                }
            }

            // Crisp luminous border frame
            FillRect(pixels, w, h, 6, 6, w - 12, 3, glowGreen);
            FillRect(pixels, w, h, 6, h - 9, w - 12, 3, glowGreen);
            FillRect(pixels, w, h, 6, 6, 3, h - 12, glowGreen);
            FillRect(pixels, w, h, w - 9, 6, 3, h - 12, glowGreen);

            if (arrow == "both") {
                // 3-panel layout: [ <- ] | [ running man ] | [ -> ]
                FillRect(pixels, w, h, 83, 12, 2, h - 24, softGlow);
                FillRect(pixels, w, h, w - 85, 12, 2, h - 24, softGlow);
                DrawArrow(pixels, w, h, 45f, cy, -1, 54f, 14f, 22f, 36f, glowGreen);
                DrawRunningMan(pixels, w, h, cx, cy, 76f, 1, glowGreen, darkCut);
                DrawArrow(pixels, w, h, w - 45f, cy, 1, 54f, 14f, 22f, 36f, glowGreen);
            } else if (arrow == "left") {
                DrawArrow(pixels, w, h, 68f, cy, -1, 74f, 17f, 29f, 43f, glowGreen);
                DrawRunningMan(pixels, w, h, 178f, cy, 82f, -1, glowGreen, darkCut);
            } else {
                DrawRunningMan(pixels, w, h, 78f, cy, 82f, 1, glowGreen, darkCut);
                DrawArrow(pixels, w, h, 188f, cy, 1, 74f, 17f, 29f, 43f, glowGreen);
            }

            return MakeTexture(w, h, pixels);
        }

        static Texture2D BuildFloorTexture(string arrow) {
            const int size = 128;
            var pixels = new Color32[size * size];
            var glowGreen = new Color32(68, 255, 138, 255);
            float c = size * 0.5f;

            for (int y = 0; y < size; y++) {
                for (int x = 0; x < size; x++) {
                    float dx = (x + 0.5f - c) / (size * 0.48f);
                    float dy = (y + 0.5f - c) / (size * 0.48f);
                    float r = Mathf.Sqrt(dx * dx + dy * dy);
                    float g = Mathf.Clamp01(1f - r);
                    g = g * g * 0.30f;
                    // Subtle inner glowing ring around perimeter
                    float ring = Mathf.Exp(-Mathf.Pow((r - 0.88f) / 0.045f, 2f)) * 0.35f;
                    pixels[y * size + x] = new Color32(
                        (byte)Mathf.Clamp(5f + (g + ring) * 50f, 0, 255),
                        (byte)Mathf.Clamp(20f + (g + ring) * 215f, 0, 255),
                        (byte)Mathf.Clamp(11f + (g + ring) * 110f, 0, 255),
                        255);
                }
            }

            if (arrow == "both") {
                DrawBidirectionalArrow(pixels, size, size, c, c, 88f, 17f, 24f, 42f, glowGreen);
            } else if (arrow == "left") {
                DrawArrow(pixels, size, size, c, c, -1, 78f, 20f, 32f, 52f, glowGreen);
            } else {
                DrawArrow(pixels, size, size, c, c, 1, 78f, 20f, 32f, 52f, glowGreen);
            }

            return MakeTexture(size, size, pixels);
        }

        static Texture2D MakeTexture(int w, int h, Color32[] pixels) {
            var tex = new Texture2D(w, h, TextureFormat.RGBA32, mipChain: true, linear: false) {
                wrapMode = TextureWrapMode.Clamp,
                filterMode = FilterMode.Bilinear,
                anisoLevel = 4,
            };
            tex.SetPixels32(pixels);
            tex.Apply(updateMipmaps: true, makeNoLongerReadable: true);
            return tex;
        }

        static void FillRect(Color32[] pixels, int w, int h, int x0, int y0, int rw, int rh, Color32 c) {
            int x1 = Mathf.Min(w, x0 + rw);
            int y1 = Mathf.Min(h, y0 + rh);
            x0 = Mathf.Max(0, x0);
            y0 = Mathf.Max(0, y0);
            for (int y = y0; y < y1; y++) {
                int row = y * w;
                for (int x = x0; x < x1; x++) pixels[row + x] = c;
            }
        }

        static void FillCircle(Color32[] pixels, int w, int h, float cx, float cy, float radius, Color32 c) {
            int x0 = Mathf.Max(0, Mathf.FloorToInt(cx - radius));
            int x1 = Mathf.Min(w - 1, Mathf.CeilToInt(cx + radius));
            int y0 = Mathf.Max(0, Mathf.FloorToInt(cy - radius));
            int y1 = Mathf.Min(h - 1, Mathf.CeilToInt(cy + radius));
            float r2 = radius * radius;
            for (int y = y0; y <= y1; y++) {
                float dy = y + 0.5f - cy;
                int row = y * w;
                for (int x = x0; x <= x1; x++) {
                    float dx = x + 0.5f - cx;
                    if (dx * dx + dy * dy <= r2) pixels[row + x] = c;
                }
            }
        }

        static void DrawSegment(Color32[] pixels, int w, int h, float ax, float ay, float bx, float by, float radius, Color32 c) {
            int x0 = Mathf.Max(0, Mathf.FloorToInt(Mathf.Min(ax, bx) - radius));
            int x1 = Mathf.Min(w - 1, Mathf.CeilToInt(Mathf.Max(ax, bx) + radius));
            int y0 = Mathf.Max(0, Mathf.FloorToInt(Mathf.Min(ay, by) - radius));
            int y1 = Mathf.Min(h - 1, Mathf.CeilToInt(Mathf.Max(ay, by) + radius));
            float vx = bx - ax, vy = by - ay;
            float v2 = Mathf.Max(1e-5f, vx * vx + vy * vy);
            float r2 = radius * radius;
            for (int y = y0; y <= y1; y++) {
                float py = y + 0.5f - ay;
                int row = y * w;
                for (int x = x0; x <= x1; x++) {
                    float px = x + 0.5f - ax;
                    float t = Mathf.Clamp01((px * vx + py * vy) / v2);
                    float dx = px - vx * t;
                    float dy = py - vy * t;
                    if (dx * dx + dy * dy <= r2) pixels[row + x] = c;
                }
            }
        }

        static void DrawArrow(Color32[] pixels, int w, int h, float cx, float cy, int dir, float len, float shaftH, float headW, float headH, Color32 c) {
            float half = len * 0.5f;
            float xTip = cx + dir * half;
            float xTail = cx - dir * half;
            float xNeck = xTip - dir * headW;
            float hs = shaftH * 0.5f;
            float hh = headH * 0.5f;

            // Shaft
            float sx0 = Mathf.Min(xTail, xNeck);
            float sx1 = Mathf.Max(xTail, xNeck);
            FillRect(pixels, w, h, Mathf.RoundToInt(sx0), Mathf.RoundToInt(cy - hs),
                Mathf.RoundToInt(sx1 - sx0), Mathf.RoundToInt(shaftH), c);

            // Triangular arrowhead
            int hx0 = Mathf.Max(0, Mathf.FloorToInt(Mathf.Min(xNeck, xTip)));
            int hx1 = Mathf.Min(w - 1, Mathf.CeilToInt(Mathf.Max(xNeck, xTip)));
            int hy0 = Mathf.Max(0, Mathf.FloorToInt(cy - hh));
            int hy1 = Mathf.Min(h - 1, Mathf.CeilToInt(cy + hh));
            for (int y = hy0; y <= hy1; y++) {
                float dy = Mathf.Abs(y + 0.5f - cy);
                int row = y * w;
                for (int x = hx0; x <= hx1; x++) {
                    float frac = dir > 0
                        ? (xTip - (x + 0.5f)) / Mathf.Max(1f, headW)
                        : ((x + 0.5f) - xTip) / Mathf.Max(1f, headW);
                    if (frac >= 0f && frac <= 1f && dy <= frac * hh) pixels[row + x] = c;
                }
            }
        }

        static void DrawBidirectionalArrow(Color32[] pixels, int w, int h, float cx, float cy, float len, float shaftH, float headW, float headH, Color32 c) {
            float half = len * 0.5f;
            float leftNeck = cx - half + headW;
            float rightNeck = cx + half - headW;
            float hs = shaftH * 0.5f;
            FillRect(pixels, w, h, Mathf.RoundToInt(leftNeck), Mathf.RoundToInt(cy - hs),
                Mathf.RoundToInt(rightNeck - leftNeck), Mathf.RoundToInt(shaftH), c);
            DrawArrow(pixels, w, h, cx - half + headW * 0.5f, cy, -1, headW, shaftH, headW, headH, c);
            DrawArrow(pixels, w, h, cx + half - headW * 0.5f, cy, 1, headW, shaftH, headW, headH, c);
        }

        static void DrawRunningMan(Color32[] pixels, int w, int h, float cx, float cy, float size, int facing, Color32 fg, Color32 bg) {
            float s = size / 100f;
            // Doorway glowing rectangle (Unity Texture2D has y=0 at bottom, so invert Y offsets!)
            int dw = Mathf.RoundToInt(68f * s);
            int dh = Mathf.RoundToInt(84f * s);
            FillRect(pixels, w, h, Mathf.RoundToInt(cx - dw * 0.5f), Mathf.RoundToInt(cy - dh * 0.5f), dw, dh, fg);

            float X(float lx) => cx + facing * lx * s;
            float Y(float ly) => cy - ly * s; // invert canvas-down to Texture2D-up

            // Dark running silhouette cutout inside doorway
            FillCircle(pixels, w, h, X(8f), Y(-24f), 7.5f * s, bg);
            DrawSegment(pixels, w, h, X(4f), Y(-13f), X(-4f), Y(10f), 5.0f * s, bg);
            DrawSegment(pixels, w, h, X(4f), Y(-10f), X(18f), Y(-3f), 3.3f * s, bg);
            DrawSegment(pixels, w, h, X(18f), Y(-3f), X(25f), Y(-9f), 3.3f * s, bg);
            DrawSegment(pixels, w, h, X(1f), Y(-10f), X(-14f), Y(-4f), 3.3f * s, bg);
            DrawSegment(pixels, w, h, X(-14f), Y(-4f), X(-22f), Y(6f), 3.3f * s, bg);
            DrawSegment(pixels, w, h, X(-3f), Y(9f), X(12f), Y(18f), 3.8f * s, bg);
            DrawSegment(pixels, w, h, X(12f), Y(18f), X(19f), Y(36f), 3.8f * s, bg);
            DrawSegment(pixels, w, h, X(-5f), Y(9f), X(-18f), Y(22f), 3.8f * s, bg);
            DrawSegment(pixels, w, h, X(-18f), Y(22f), X(-28f), Y(34f), 3.8f * s, bg);
            // Bottom threshold bar
            FillRect(pixels, w, h, Mathf.RoundToInt(cx - dw * 0.5f), Mathf.RoundToInt(cy - dh * 0.5f), dw, Mathf.Max(2, Mathf.RoundToInt(4f * s)), fg);
        }
    }
}

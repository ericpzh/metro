using System;
using UnityEngine;

namespace Metro.App.Views {
    /// <summary>
    /// Deterministic procedural road textures for Unity 6 URP mirroring
    /// <c>game/src/render/models/pieces/RoadSurfaceTextures.ts</c>: AC-13 urban asphalt,
    /// weathered concrete utility patches, segmented granite curbstones, micro-weathered
    /// thermoplastic road paint, circular cast-iron municipal manhole covers, rectangular
    /// twin-lid handhole covers, and transverse-slot stormwater drain grates.
    /// </summary>
    public static class StationRoadTextures {
        public const float AsphaltTileMetres = 6f;
        public const float ConcreteTileMetres = 3f;
        public const float CurbTileMetres = 2f;
        public const float PaintTileMetres = 4f;

        static Texture2D asphalt;
        static Texture2D concretePatch;
        static Texture2D curbGranite;
        static Texture2D paintGrain;
        static Texture2D manholeRound;
        static Texture2D handholeRect;
        static Texture2D drainGrate;

        public static Texture2D Asphalt => asphalt != null ? asphalt : (asphalt = BuildAsphalt());
        public static Texture2D ConcretePatch => concretePatch != null ? concretePatch : (concretePatch = BuildConcretePatch());
        public static Texture2D CurbGranite => curbGranite != null ? curbGranite : (curbGranite = BuildCurbGranite());
        public static Texture2D PaintGrain => paintGrain != null ? paintGrain : (paintGrain = BuildPaintGrain());
        public static Texture2D ManholeRound => manholeRound != null ? manholeRound : (manholeRound = BuildManholeRound());
        public static Texture2D HandholeRect => handholeRect != null ? handholeRect : (handholeRect = BuildHandholeRect());
        public static Texture2D DrainGrate => drainGrate != null ? drainGrate : (drainGrate = BuildDrainGrate());

        struct Mulberry32 {
            uint state;
            public Mulberry32(uint seed) { state = seed; }
            public float Next() {
                state = unchecked(state + 0x6d2b79f5u);
                uint t = unchecked((state ^ (state >> 15)) * (1u | state));
                t = unchecked((t + ((t ^ (t >> 7)) * (61u | t))) ^ t);
                return ((t ^ (t >> 14)) & 0xffffffffu) / 4294967296f;
            }
        }

        static byte ClampByte(float v, int lo, int hi) => (byte)Mathf.Clamp(Mathf.RoundToInt(v), lo, hi);

        static Texture2D FinishTexture(string name, int w, int h, Color32[] pixels, TextureWrapMode wrap) {
            var tex = new Texture2D(w, h, TextureFormat.RGBA32, mipChain: true, linear: false) {
                name = name,
                wrapMode = wrap,
                filterMode = FilterMode.Trilinear,
                anisoLevel = 8,
                hideFlags = HideFlags.HideAndDontSave,
            };
            tex.SetPixels32(pixels);
            tex.Apply(updateMipmaps: true, makeNoLongerReadable: true);
            return tex;
        }

        static float[] MakeGrid(ref Mulberry32 rand, int cells) {
            var vals = new float[cells * cells];
            for (int i = 0; i < vals.Length; i++) vals[i] = rand.Next() * 2f - 1f;
            return vals;
        }

        static float SampleGrid(float[] vals, int cells, int size, int x, int y) {
            float sx = ((float)x / size) * cells;
            float sy = ((float)y / size) * cells;
            int ix = (int)Math.Floor(sx), iy = (int)Math.Floor(sy);
            float fx = sx - ix, fy = sy - iy;
            float ux = fx * fx * (3f - 2f * fx);
            float uy = fy * fy * (3f - 2f * fy);
            int mask = cells - 1;
            int r0 = (iy & mask) * cells, r1 = ((iy + 1) & mask) * cells;
            int c0 = ix & mask, c1 = (ix + 1) & mask;
            float a = vals[r0 + c0] + (vals[r0 + c1] - vals[r0 + c0]) * ux;
            float b = vals[r1 + c0] + (vals[r1 + c1] - vals[r1 + c0]) * ux;
            return a + (b - a) * uy;
        }

        static void BlendPixel(Color32[] pixels, int w, int h, int x, int y, byte r, byte g, byte b, float alpha) {
            if (x < 0 || x >= w || y < 0 || y >= h) return;
            int idx = y * w + x;
            var dst = pixels[idx];
            float inv = 1f - alpha;
            pixels[idx] = new Color32(
                (byte)Mathf.Clamp(Mathf.RoundToInt(dst.r * inv + r * alpha), 0, 255),
                (byte)Mathf.Clamp(Mathf.RoundToInt(dst.g * inv + g * alpha), 0, 255),
                (byte)Mathf.Clamp(Mathf.RoundToInt(dst.b * inv + b * alpha), 0, 255),
                255);
        }

        static void FillRect(Color32[] pixels, int w, int h, int x0, int y0, int rw, int rh, byte r, byte g, byte b, float alpha = 1f) {
            int ix0 = Math.Max(0, x0), iy0 = Math.Max(0, y0);
            int ix1 = Math.Min(w, x0 + rw), iy1 = Math.Min(h, y0 + rh);
            for (int y = iy0; y < iy1; y++) {
                for (int x = ix0; x < ix1; x++) {
                    if (alpha >= 0.999f) pixels[y * w + x] = new Color32(r, g, b, 255);
                    else BlendPixel(pixels, w, h, x, y, r, g, b, alpha);
                }
            }
        }

        static void StrokeRect(Color32[] pixels, int w, int h, int x0, int y0, int rw, int rh, int lw, byte r, byte g, byte b) {
            FillRect(pixels, w, h, x0, y0, rw, lw, r, g, b);
            FillRect(pixels, w, h, x0, y0 + rh - lw, rw, lw, r, g, b);
            FillRect(pixels, w, h, x0, y0, lw, rh, r, g, b);
            FillRect(pixels, w, h, x0 + rw - lw, y0, lw, rh, r, g, b);
        }

        static Texture2D BuildAsphalt() {
            const int size = 512;
            var rand = new Mulberry32(0x41535048u);
            var pixels = new Color32[size * size];
            var macro = MakeGrid(ref rand, 16);
            var medium = MakeGrid(ref rand, 64);
            var fine = MakeGrid(ref rand, 256);

            for (int y = 0; y < size; y++) {
                for (int x = 0; x < size; x++) {
                    float m1 = SampleGrid(macro, 16, size, x, y);
                    float m2 = SampleGrid(medium, 64, size, x, y);
                    float m3 = SampleGrid(fine, 256, size, x, y);
                    float speck = (rand.Next() - 0.5f) * 14f;
                    float tone = m1 * 7.5f + m2 * 6.0f + m3 * 8.5f + speck;
                    float quartz = rand.Next() > 0.968f ? 14f + rand.Next() * 18f : 0f;
                    float pore = rand.Next() < 0.045f ? -(10f + rand.Next() * 12f) : 0f;
                    byte r = ClampByte(58f + tone + quartz + pore, 24, 130);
                    byte g = ClampByte(62f + tone + quartz * 0.96f + pore, 26, 134);
                    byte b = ClampByte(68f + tone + quartz * 0.92f + pore, 28, 142);
                    pixels[y * size + x] = new Color32(r, g, b, 255);
                }
            }

            for (int i = 0; i < 4200; i++) {
                int cx = (int)(rand.Next() * size);
                int cy = (int)(rand.Next() * size);
                int cw = 1 + (int)(rand.Next() * 2.4f);
                int ch = 1 + (int)(rand.Next() * 2.0f);
                byte v = rand.Next() < 0.45f ? (byte)(36 + (int)(rand.Next() * 18f)) : (byte)(72 + (int)(rand.Next() * 34f));
                for (int dy = 0; dy < ch; dy++) {
                    int py = (cy + dy) & (size - 1);
                    for (int dx = 0; dx < cw; dx++) {
                        int px = (cx + dx) & (size - 1);
                        BlendPixel(pixels, size, size, px, py, v, (byte)Math.Min(255, v + 2), (byte)Math.Min(255, v + 5), 0.34f);
                    }
                }
            }
            return FinishTexture("road-asphalt", size, size, pixels, TextureWrapMode.Repeat);
        }

        static Texture2D BuildConcretePatch() {
            const int size = 256;
            var rand = new Mulberry32(0x434f4e43u);
            var pixels = new Color32[size * size];
            var macro = MakeGrid(ref rand, 8);
            for (int y = 0; y < size; y++) {
                float broom = Mathf.Sin(((float)y / size) * Mathf.PI * 2f * 44f) * 2.2f;
                for (int x = 0; x < size; x++) {
                    float m = SampleGrid(macro, 8, size, x, y) * 11f;
                    float grit = (rand.Next() - 0.5f) * 13f;
                    float pore = rand.Next() < 0.025f ? -(14f + rand.Next() * 14f) : 0f;
                    float baseVal = 140f + m + broom + grit + pore;
                    pixels[y * size + x] = new Color32(
                        ClampByte(baseVal + 2f, 70, 200),
                        ClampByte(baseVal + 1f, 70, 200),
                        ClampByte(baseVal - 2f, 68, 198),
                        255);
                }
            }
            return FinishTexture("road-concrete-patch", size, size, pixels, TextureWrapMode.Repeat);
        }

        static Texture2D BuildCurbGranite() {
            const int w = 256, h = 128;
            var rand = new Mulberry32(0x43555242u);
            var pixels = new Color32[w * h];
            for (int y = 0; y < h; y++) {
                float grime = Math.Max(0f, 1f - (float)y / (h * 0.35f)) * 14f;
                for (int x = 0; x < w; x++) {
                    float blockTint = x < w / 2 ? 3f : -3f;
                    float mineral = (rand.Next() - 0.5f) * 18f;
                    float roll = rand.Next();
                    float mica = roll < 0.06f ? -24f : roll > 0.94f ? 18f : 0f;
                    float v = 160f + blockTint + mineral + mica - grime;
                    pixels[y * w + x] = new Color32(
                        ClampByte(v, 65, 220),
                        ClampByte(v + 2f, 66, 220),
                        ClampByte(v + 4f, 68, 222),
                        255);
                }
            }
            foreach (int jointX in new[] { 0, w / 2 }) {
                FillRect(pixels, w, h, jointX, 0, 3, h, 52, 56, 62, 0.78f);
                FillRect(pixels, w, h, (jointX + 3) % w, 0, 2, h, 218, 222, 226, 0.45f);
            }
            return FinishTexture("road-curb-granite", w, h, pixels, TextureWrapMode.Repeat);
        }

        static Texture2D BuildPaintGrain() {
            const int size = 256;
            var rand = new Mulberry32(0x5041494eu);
            var pixels = new Color32[size * size];
            for (int y = 0; y < size; y++) {
                for (int x = 0; x < size; x++) {
                    float pinhole = rand.Next() < 0.022f ? -(48f + rand.Next() * 44f) : 0f;
                    float scuff = (rand.Next() - 0.5f) * 12f;
                    byte v = ClampByte(246f + scuff + pinhole, 130, 255);
                    pixels[y * size + x] = new Color32(v, v, v, 255);
                }
            }
            for (int i = 0; i < 24; i++) {
                int y = (int)(rand.Next() * size);
                int sh = 3 + (int)(rand.Next() * 9f);
                float alpha = 0.04f + rand.Next() * 0.06f;
                FillRect(pixels, size, size, 0, y, size, sh, 60, 64, 70, alpha);
            }
            return FinishTexture("road-paint-grain", size, size, pixels, TextureWrapMode.Repeat);
        }

        static Texture2D BuildManholeRound() {
            const int size = 256;
            var rand = new Mulberry32(0x4d414e48u);
            var pixels = new Color32[size * size];
            float cx = size * 0.5f, cy = size * 0.5f;
            float outerR = size * 0.49f, lidR = size * 0.435f;

            for (int y = 0; y < size; y++) {
                for (int x = 0; x < size; x++) {
                    float dx = x + 0.5f - cx, dy = y + 0.5f - cy;
                    float r = Mathf.Sqrt(dx * dx + dy * dy);
                    float ratio = r / size;
                    Color32 col;
                    if (r > outerR) {
                        col = new Color32(42, 46, 52, 255);
                    } else if (r > outerR - 4f) {
                        col = new Color32(30, 34, 39, 255);
                    } else if (r > lidR + 4f) {
                        col = new Color32(51, 56, 64, 255);
                    } else if (r > lidR) {
                        col = new Color32(27, 30, 35, 255);
                    } else {
                        float grain = (rand.Next() - 0.5f) * 18f;
                        float rust = rand.Next() < 0.22f ? 7f : 0f;
                        float baseR = 71f + grain + rust;
                        float baseG = 76f + grain + rust * 0.5f;
                        float baseB = 83f + grain;

                        // Concentric embossed iron rings.
                        bool darkRing = Math.Abs(ratio - 0.415f) < 0.007f ||
                                        Math.Abs(ratio - 0.315f) < 0.007f ||
                                        Math.Abs(ratio - 0.195f) < 0.007f;
                        bool brightRing = Math.Abs(ratio - 0.398f) < 0.005f ||
                                          Math.Abs(ratio - 0.302f) < 0.004f ||
                                          Math.Abs(ratio - 0.184f) < 0.004f;
                        if (darkRing) { baseR -= 24f; baseG -= 24f; baseB -= 24f; }
                        else if (brightRing) { baseR += 20f; baseG += 20f; baseB += 20f; }

                        // Radial anti-slip tread lugs in outer & middle annuli.
                        float ang = Mathf.Atan2(dy, dx);
                        if (ang < 0) ang += Mathf.PI * 2f;
                        if (ratio >= 0.328f && ratio <= 0.388f) {
                            float seg = (ang / (Mathf.PI * 2f)) * 28f;
                            float frac = seg - Mathf.Floor(seg);
                            if (frac < 0.28f) { baseR -= 20f; baseG -= 20f; baseB -= 20f; }
                            else if (frac < 0.44f) { baseR += 18f; baseG += 18f; baseB += 18f; }
                        } else if (ratio >= 0.212f && ratio <= 0.285f) {
                            float seg = (ang / (Mathf.PI * 2f)) * 18f;
                            float frac = seg - Mathf.Floor(seg);
                            if (frac < 0.28f) { baseR -= 20f; baseG -= 20f; baseB -= 20f; }
                            else if (frac < 0.44f) { baseR += 18f; baseG += 18f; baseB += 18f; }
                        }

                        // Central cross-rib hub medallion.
                        if (ratio < 0.145f && (Math.Abs(dx) < 2.2f || Math.Abs(dy) < 2.2f)) {
                            baseR -= 22f; baseG -= 22f; baseB -= 22f;
                        }
                        if (ratio < 0.068f) {
                            baseR = ratio > 0.056f ? 42f : 86f + grain * 0.5f;
                            baseG = ratio > 0.056f ? 46f : 92f + grain * 0.5f;
                            baseB = ratio > 0.056f ? 52f : 100f + grain * 0.5f;
                        }

                        col = new Color32(
                            ClampByte(baseR, 20, 145),
                            ClampByte(baseG, 22, 150),
                            ClampByte(baseB, 25, 160),
                            255);
                    }
                    pixels[y * size + x] = col;
                }
            }

            // Two opposing lifting keyholes near the lid rim.
            foreach (int s in new[] { -1, 1 }) {
                int kx = Mathf.RoundToInt(cx + s * (lidR - 14f)) - 5;
                int ky = Mathf.RoundToInt(cy) - 11;
                StrokeRect(pixels, size, size, kx - 1, ky - 1, 12, 24, 1, 99, 105, 114);
                FillRect(pixels, size, size, kx, ky, 10, 22, 23, 26, 31);
            }
            return FinishTexture("road-manhole-round", size, size, pixels, TextureWrapMode.Clamp);
        }

        static Texture2D BuildHandholeRect() {
            const int size = 256;
            var rand = new Mulberry32(0x48414e44u);
            var pixels = new Color32[size * size];
            FillRect(pixels, size, size, 0, 0, size, size, 43, 47, 53);
            StrokeRect(pixels, size, size, 5, 5, size - 10, size - 10, 3, 85, 91, 99);

            void DrawPanel(int y0, int ph) {
                FillRect(pixels, size, size, 14, y0, size - 28, ph, 69, 74, 82);
                StrokeRect(pixels, size, size, 14, y0, size - 28, ph, 3, 28, 32, 38);
                for (int x = 26; x < size - 22; x += 16)
                    FillRect(pixels, size, size, x, y0 + 6, 2, ph - 12, 51, 56, 64);
                for (int y = y0 + 14; y < y0 + ph - 8; y += 16)
                    FillRect(pixels, size, size, 20, y, size - 40, 2, 51, 56, 64);
                for (int x = 22; x < size - 24; x += 16)
                    for (int y = y0 + 10; y < y0 + ph - 10; y += 16)
                        FillRect(pixels, size, size, x, y, 5, 5, 90, 96, 105);
                FillRect(pixels, size, size, size / 2 - 14, y0 + ph / 2 - 4, 28, 8, 24, 27, 32);
            }
            DrawPanel(14, size / 2 - 18);
            DrawPanel(size / 2 + 4, size / 2 - 18);

            for (int i = 0; i < 900; i++) {
                int px = (int)(rand.Next() * size);
                int py = (int)(rand.Next() * size);
                byte v = (byte)(50 + (int)(rand.Next() * 42f));
                byte rust = rand.Next() < 0.25f ? (byte)8 : (byte)0;
                FillRect(pixels, size, size, px, py, 2, 2, (byte)(v + rust), (byte)(v + rust / 2), v, 0.28f);
            }
            return FinishTexture("road-handhole-rect", size, size, pixels, TextureWrapMode.Clamp);
        }

        static Texture2D BuildDrainGrate() {
            const int w = 128, h = 256;
            var rand = new Mulberry32(0x47524154u);
            var pixels = new Color32[w * h];
            FillRect(pixels, w, h, 0, 0, w, h, 56, 61, 68);
            for (int i = 0; i < 600; i++) {
                int px = (int)(rand.Next() * w);
                int py = (int)(rand.Next() * h);
                byte v = (byte)(42 + (int)(rand.Next() * 38f));
                FillRect(pixels, w, h, px, py, 2, 2, (byte)(v + 4), (byte)(v + 2), v, 0.35f);
            }
            StrokeRect(pixels, w, h, 0, 0, w, h, 4, 29, 32, 38);
            StrokeRect(pixels, w, h, 6, 6, w - 12, h - 12, 2, 83, 89, 98);

            const int slots = 11;
            const int padY = 16;
            float pitch = (float)(h - padY * 2) / slots;
            int slotH = Math.Max(4, Mathf.RoundToInt(pitch * 0.56f));
            for (int i = 0; i < slots; i++) {
                int y = Mathf.RoundToInt(padY + i * pitch + (pitch - slotH) * 0.5f);
                FillRect(pixels, w, h, 14, y, w / 2 - 20, slotH, 18, 21, 25);
                FillRect(pixels, w, h, w / 2 + 6, y, w / 2 - 20, slotH, 18, 21, 25);
                FillRect(pixels, w, h, 14, y - 2, w / 2 - 20, 2, 128, 136, 146, 0.45f);
                FillRect(pixels, w, h, w / 2 + 6, y - 2, w / 2 - 20, 2, 128, 136, 146, 0.45f);
            }
            return FinishTexture("road-drain-grate", w, h, pixels, TextureWrapMode.Clamp);
        }
    }
}

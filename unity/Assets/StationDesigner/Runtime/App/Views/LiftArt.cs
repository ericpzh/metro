// Elevator (电梯) art: the baked 2048×2048 Chinese/English sticker, LED and round
// push-button atlas (exported from game/src/render/models/pieces/LiftDetail.ts via
// tools/unity-assets/export-lift-art.mjs into Resources/LiftArt/lift-atlas.png),
// plus the car's granite floor, modular brushed stainless panels and material kit.

using System;
using System.Collections.Generic;
using UnityEngine;

namespace Metro.App.Views {
    public static class LiftArt {
        /// <summary>Logical atlas layout grid (backed by a 2048×2048 PNG at 2× scale).</summary>
        public const int Size = 1024;
        public const string AtlasResourcePath = "LiftArt/lift-atlas";

        /// <summary>One rectangle of the atlas in top-down logical pixels.</summary>
        public readonly struct Cell {
            public readonly int X, Y, W, H;
            public Cell(int x, int y, int w, int h) { X = x; Y = y; W = w; H = h; }
            public float U0 => (X + 1f) / Size;
            public float U1 => (X + W - 1f) / Size;
            /// <summary>Texture V of the cell's top edge (Unity textures are bottom-up).</summary>
            public float VTop => 1f - (Y + 1f) / Size;
            public float VBottom => 1f - (Y + H - 1f) / Size;
        }

        /// <summary>Floor names the displays and button caps can print, lowest first.</summary>
        static readonly string[] Labels = {
            "B9", "B8", "B7", "B6", "B5", "B4", "B3", "B2", "B1", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "-",
        };

        static int LabelIndex(string label) {
            int i = Array.IndexOf(Labels, label);
            return i >= 0 ? i : Labels.Length - 1;
        }

        static Cell Slot(int i, int y0) => new Cell(i % 16 * 64, y0 + i / 16 * 64, 64, 64);
        /// <summary>Orange-on-black LED digits (hall and car position indicators).</summary>
        public static Cell Led(string label) => Slot(LabelIndex(label), 0);
        /// <summary>Black-on-satin square floor plates (landing header number).</summary>
        public static Cell Plate(string label) => Slot(LabelIndex(label), 128);
        /// <summary>Round brushed stainless push-button faces (car floor keys).</summary>
        public static Cell Button(string label) => Slot(LabelIndex(label), 768);

        public static readonly Cell ArrowUp = new Cell(0, 256, 64, 64);
        public static readonly Cell ArrowDown = new Cell(64, 256, 64, 64);
        public static readonly Cell DoorOpen = new Cell(128, 256, 64, 64);
        public static readonly Cell DoorClose = new Cell(192, 256, 64, 64);
        public static readonly Cell Bell = new Cell(256, 256, 64, 64);
        public static readonly Cell CallUp = new Cell(320, 256, 64, 64);
        public static readonly Cell CallDown = new Cell(384, 256, 64, 64);
        public static readonly Cell DoorWarning = new Cell(0, 320, 384, 128);
        public static readonly Cell Capacity = new Cell(0, 448, 384, 128);
        public static readonly Cell FireBox = new Cell(0, 576, 192, 128);
        public static readonly Cell Notice = new Cell(384, 320, 256, 320);
        public static readonly Cell Accessible = new Cell(640, 320, 192, 256);
        public static readonly Cell NoFire = new Cell(832, 320, 192, 256);
        public static readonly Cell HandSticker = new Cell(640, 576, 128, 128);
        public static readonly Cell Inspection = new Cell(768, 576, 256, 128);
        public static readonly Cell CautionBand = new Cell(0, 704, 1024, 64);

        /// <summary>
        /// Lift floor names: storeys at or above grade count up from 1, storeys below it
        /// count down from B1, among the levels the shaft actually serves.
        /// </summary>
        public static string[] FloorLabels(IReadOnlyList<int> levels) {
            var labels = new string[levels.Count];
            for (int i = 0; i < levels.Count; i++) {
                int z = levels[i], count = 0;
                for (int j = 0; j < levels.Count; j++) {
                    if (z >= 0 ? levels[j] >= 0 && levels[j] <= z : levels[j] < 0 && levels[j] >= z) count++;
                }
                labels[i] = z >= 0 ? count.ToString() : "B" + count;
            }
            return labels;
        }

        /* ------------------------------------------------------------ painter */

        sealed class Painter {
            public readonly int W, H;
            public readonly Color32[] Px;

            public Painter(int w, int h, Color32 fill) {
                W = w; H = h;
                Px = new Color32[w * h];
                for (int i = 0; i < Px.Length; i++) Px[i] = fill;
            }

            public void Blend(int x, int y, Color32 c, float a) {
                if (x < 0 || x >= W || y < 0 || y >= H || a <= 0f) return;
                a = Mathf.Min(1f, a) * c.a / 255f;
                int i = (H - 1 - y) * W + x;
                var d = Px[i];
                Px[i] = new Color32((byte)(d.r + (c.r - d.r) * a + .5f), (byte)(d.g + (c.g - d.g) * a + .5f),
                    (byte)(d.b + (c.b - d.b) * a + .5f), 255);
            }

            public void Rect(float x, float y, float w, float h, Color32 c) {
                int x0 = Mathf.RoundToInt(x), y0 = Mathf.RoundToInt(y), x1 = Mathf.RoundToInt(x + w), y1 = Mathf.RoundToInt(y + h);
                for (int j = y0; j < y1; j++) for (int i = x0; i < x1; i++) Blend(i, j, c, 1f);
            }
        }

        static Texture2D atlas;

        /// <summary>The shared 2048×2048 lift signage/LED/button atlas loaded from Resources.</summary>
        public static Texture2D Atlas() {
            if (atlas) return atlas;
            atlas = Resources.Load<Texture2D>(AtlasResourcePath);
            if (atlas) return atlas;
            Debug.LogError($"LiftArt: missing baked atlas at Resources/{AtlasResourcePath}.png (run node tools/unity-assets/export-lift-art.mjs)");
            var p = new Painter(16, 16, new Color32(220, 224, 228, 255));
            atlas = Upload(p, "lift-atlas-fallback", 4);
            return atlas;
        }

        static Texture2D Upload(Painter p, string name, int aniso) {
            var texture = new Texture2D(p.W, p.H, TextureFormat.RGBA32, true, false) {
                name = name, wrapMode = TextureWrapMode.Clamp, filterMode = FilterMode.Trilinear, anisoLevel = aniso,
            };
            texture.SetPixels32(p.Px);
            texture.Apply(true, true);
            return texture;
        }

        /* --------------------------------------------------------------- floor */

        static Texture2D floorTexture;

        /// <summary>
        /// The car floor: four polished grey granite tiles in fine grout, each with its own
        /// shade, a soft cloudy variation and a fine three-mineral grain (dark biotite, grey
        /// quartz, pale feldspar). Seeded, so every build lays the same floor.
        /// </summary>
        public static Texture2D Floor() {
            if (floorTexture) return floorTexture;
            const int n = 512;
            var p = new Painter(n, n, new Color32(124, 127, 130, 255));
            var shades = new[] { new Color32(124, 127, 130, 255), new Color32(131, 134, 138, 255), new Color32(120, 123, 127, 255), new Color32(128, 131, 134, 255) };
            int half = n / 2;
            for (int y = 0; y < n; y++) for (int x = 0; x < n; x++) {
                var baseColour = shades[(y / half) * 2 + x / half];
                float cloud = Mathf.PerlinNoise(x * .012f + 31f, y * .012f + 17f) * .7f + Mathf.PerlinNoise(x * .05f, y * .05f + 5f) * .3f;
                float k = .88f + cloud * .24f;
                p.Px[(n - 1 - y) * n + x] = new Color32((byte)Mathf.Min(255, baseColour.r * k), (byte)Mathf.Min(255, baseColour.g * k),
                    (byte)Mathf.Min(255, baseColour.b * k), 255);
            }
            var rng = new System.Random(51973);
            int grains = (int)(n * n * .075f);
            for (int i = 0; i < grains; i++) {
                double roll = rng.NextDouble();
                Color32 colour;
                float alpha = .45f + (float)rng.NextDouble() * .45f;
                if (roll < .38) colour = new Color32(28, 29, 31, 255);
                else if (roll < .78) colour = new Color32(150, 152, 155, 255);
                else colour = new Color32(214, 212, 206, 255);
                int s = rng.NextDouble() < .08 ? 2 + rng.Next(2) : 1;
                int gx = rng.Next(n), gy = rng.Next(n);
                for (int j = 0; j < s; j++) for (int q = 0; q < s; q++) p.Blend(gx + q, gy + j, colour, alpha);
            }
            // Grout, with a thin highlight on each tile edge.
            p.Rect(half - 2, 0, 4, n, new Color32(74, 76, 79, 255));
            p.Rect(0, half - 2, n, 4, new Color32(74, 76, 79, 255));
            p.Rect(half + 2, 0, 1, n, new Color32(255, 255, 255, 46));
            p.Rect(0, half + 2, n, 1, new Color32(255, 255, 255, 46));
            floorTexture = Upload(p, "lift-granite-floor", 8);
            return floorTexture;
        }

        /* ------------------------------------------------------- brushed steel */

        static Texture2D panel2x1Texture;
        static Texture2D panel1x1Texture;
        static Texture2D satin2x1Texture;
        static Texture2D satin1x1Texture;

        /// <summary>
        /// Hairline-brushed 304 stainless steel sheet for modular 1×2 (512×256) and 1×1
        /// (256×256) shaft cladding panels. Both sizes share the same physical grain pitch
        /// (~294 px/m) so pieced panels never stretch or shift brush density across seams.
        /// </summary>
        static void PaintBrushedSteel(Painter p, int seed, float strength = 1f) {
            int w = p.W, h = p.H;
            var rng = new System.Random(seed);
            for (int y = 0; y < h; y++) {
                float band = ((float)rng.NextDouble() - .5f) * 6f;
                for (int x = 0; x < w; x++) {
                    float u = x / (float)w, v = y / (float)h;
                    // Soft diagonal satin sheen roll-off + faint darkening right at the sheet ends.
                    float diag = (u * .65f + v * .35f);
                    float sheen = Mathf.Cos(diag * Mathf.PI * 1.4f) * 5.5f;
                    float edge = 0f;
                    if (x < 10) edge = -(1f - x / 10f) * 14f;
                    else if (x >= w - 10) edge = -(1f - (w - 1 - x) / 10f) * 14f;
                    float d = (band + sheen + edge) * strength;
                    byte r = (byte)Mathf.Clamp(Mathf.RoundToInt(212f + d), 0, 255);
                    byte g = (byte)Mathf.Clamp(Mathf.RoundToInt(217f + d), 0, 255);
                    byte b = (byte)Mathf.Clamp(Mathf.RoundToInt(222f + d), 0, 255);
                    p.Px[(h - 1 - y) * w + x] = new Color32(r, g, b, 255);
                }
            }
            int streaks = w * h / 22;
            for (int i = 0; i < streaks; i++) {
                int y = rng.Next(h);
                int len = 32 + rng.Next(140);
                int x0 = rng.Next(w + len / 2) - len / 4;
                bool bright = rng.NextDouble() < .52;
                float alpha = (.045f + (float)rng.NextDouble() * .09f) * strength;
                var c = bright ? new Color32(244, 248, 252, 255) : new Color32(82, 90, 98, 255);
                int from = Mathf.Max(0, x0), to = Mathf.Min(w, x0 + len);
                for (int x = from; x < to; x++) p.Blend(x, y, c, alpha);
            }
        }

        public static Texture2D SteelPanel2x1() {
            if (panel2x1Texture) return panel2x1Texture;
            var p = new Painter(512, 256, new Color32(188, 194, 200, 255));
            PaintBrushedSteel(p, 31847);
            panel2x1Texture = Upload(p, "lift-steel-panel-2x1", 8);
            return panel2x1Texture;
        }

        public static Texture2D SteelPanel1x1() {
            if (panel1x1Texture) return panel1x1Texture;
            var p = new Painter(256, 256, new Color32(188, 194, 200, 255));
            PaintBrushedSteel(p, 67129);
            panel1x1Texture = Upload(p, "lift-steel-panel-1x1", 8);
            return panel1x1Texture;
        }

        /// <summary>The same sheet pitch with softer brush marks for counters and worktops.</summary>
        public static Texture2D SatinSteelPanel(bool wide) {
            var cached = wide ? satin2x1Texture : satin1x1Texture;
            if (cached) return cached;
            var p = new Painter(wide ? 512 : 256, 256, new Color32(188, 194, 200, 255));
            PaintBrushedSteel(p, wide ? 31847 : 67129, .30f);
            var texture = Upload(p, wide ? "satin-steel-panel-2x1" : "satin-steel-panel-1x1", 8);
            if (wide) satin2x1Texture = texture;
            else satin1x1Texture = texture;
            return texture;
        }

        /* ----------------------------------------------------------- materials */

        /// <summary>The small material kit one lift builds with, shared by every lift.</summary>
        internal sealed class Kit {
            public Material Decal, Led, Floor, Panel2x1, Panel1x1, Frame, Machine, Black, Red, Glow;
        }

        static Kit kit;
        static Shader kitShader;

        static void SetColour(Material m, Color32 c) {
            if (m.HasProperty("_BaseColor")) m.SetColor("_BaseColor", c);
            if (m.HasProperty("_Color")) m.SetColor("_Color", c);
        }

        static Material Solid(Shader shader, string name, Color32 colour, float metallic, float smoothness) {
            var m = new Material(shader) { name = name };
            SetColour(m, colour);
            if (m.HasProperty("_Metallic")) m.SetFloat("_Metallic", metallic);
            if (m.HasProperty("_Smoothness")) m.SetFloat("_Smoothness", smoothness);
            m.enableInstancing = true;
            return m;
        }

        static Material Textured(Shader shader, string name, Texture texture, float metallic, float smoothness) {
            var m = Solid(shader, name, new Color32(255, 255, 255, 255), metallic, smoothness);
            if (m.HasProperty("_BaseMap")) m.SetTexture("_BaseMap", texture);
            if (m.HasProperty("_MainTex")) m.SetTexture("_MainTex", texture);
            return m;
        }

        /// <summary>
        /// The kit for the station's lit shader (the palette materials' own, so cutaway and
        /// Ghost/Clear treat the lift like every other piece). LED and glow use the URP unlit
        /// shader the other self-lit props use.
        /// </summary>
        internal static Kit KitFor(Shader lit) {
            if (kit != null && kitShader == lit && kit.Decal && kit.Floor && kit.Panel2x1 && kit.Panel1x1) return kit;
            kitShader = lit;
            var unlit = Shader.Find("Universal Render Pipeline/Unlit") ?? Shader.Find("Unlit/Texture") ?? lit;
            var glow = Solid(unlit, "lift-glow", new Color32(255, 247, 224, 255), 0f, 0f);
            var led = Textured(unlit, "lift-led", Atlas(), 0f, 0f);
            kit = new Kit {
                Decal = Textured(lit, "lift-decal", Atlas(), 0f, .42f),
                Led = led,
                Floor = Textured(lit, "lift-floor", Floor(), .05f, .72f),
                Panel2x1 = StationCommonMaterials.CreateStainless(lit, "lift-panel-2x1",
                    StationStainlessPreset.SatinSheet, tint: Color.white, customBaseMap: SteelPanel2x1())
                    ?? Textured(lit, "lift-panel-2x1", SteelPanel2x1(), .42f, .64f),
                Panel1x1 = StationCommonMaterials.CreateStainless(lit, "lift-panel-1x1",
                    StationStainlessPreset.SatinSheet, tint: Color.white, customBaseMap: SteelPanel1x1())
                    ?? Textured(lit, "lift-panel-1x1", SteelPanel1x1(), .42f, .64f),
                Frame = Solid(lit, "lift-frame", new Color32(115, 123, 132, 255), .12f, .42f),
                Machine = Solid(lit, "lift-machine", new Color32(63, 111, 90, 255), .1f, .5f),
                Black = Solid(lit, "lift-black", new Color32(27, 30, 36, 255), .1f, .35f),
                Red = Solid(lit, "lift-stripe", new Color32(196, 38, 30, 255), 0f, .3f),
                Glow = glow,
            };
            return kit;
        }
    }
}

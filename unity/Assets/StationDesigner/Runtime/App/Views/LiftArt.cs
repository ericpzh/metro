// Elevator (电梯) art, painted on the CPU: the sticker/LED atlas, the car's granite
// floor and the small material kit the lift builder draws with. Unity has no CJK
// text painter (the web shell owns that), so Latin captions use a 5 × 7 bitmap
// font and Chinese captions are set as pseudo-ideograph strokes at sticker scale.

using System;
using System.Collections.Generic;
using UnityEngine;

namespace Metro.App.Views {
    public static class LiftArt {
        public const int Size = 1024;

        /// <summary>One rectangle of the atlas in top-down pixels.</summary>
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
        /// <summary>Black-on-satin floor plates (header number, button caps).</summary>
        public static Cell Plate(string label) => Slot(LabelIndex(label), 128);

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
            /// <summary>Optional clip rectangle (top-down pixels); drawing outside it is dropped.</summary>
            int clipX0, clipY0, clipX1, clipY1;

            public void Clip(Cell c) { clipX0 = c.X; clipY0 = c.Y; clipX1 = c.X + c.W; clipY1 = c.Y + c.H; }
            public void Unclip() { clipX0 = 0; clipY0 = 0; clipX1 = W; clipY1 = H; }

            public Painter(int w, int h, Color32 fill) {
                W = w; H = h;
                clipX1 = w; clipY1 = h;
                Px = new Color32[w * h];
                for (int i = 0; i < Px.Length; i++) Px[i] = fill;
            }

            public void Blend(int x, int y, Color32 c, float a) {
                if (x < clipX0 || x >= clipX1 || y < clipY0 || y >= clipY1 || a <= 0f) return;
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

            public void Frame(float x, float y, float w, float h, float t, Color32 c) {
                Rect(x, y, w, t, c); Rect(x, y + h - t, w, t, c); Rect(x, y, t, h, c); Rect(x + w - t, y, t, h, c);
            }

            public void Disc(float cx, float cy, float r, Color32 c) {
                for (int j = Mathf.FloorToInt(cy - r - 1); j <= Mathf.CeilToInt(cy + r + 1); j++)
                    for (int i = Mathf.FloorToInt(cx - r - 1); i <= Mathf.CeilToInt(cx + r + 1); i++) {
                        float d = Mathf.Sqrt((i + .5f - cx) * (i + .5f - cx) + (j + .5f - cy) * (j + .5f - cy));
                        Blend(i, j, c, r - d + .5f);
                    }
            }

            public void Ring(float cx, float cy, float r, float t, Color32 c) {
                float outer = r + t * .5f;
                for (int j = Mathf.FloorToInt(cy - outer - 1); j <= Mathf.CeilToInt(cy + outer + 1); j++)
                    for (int i = Mathf.FloorToInt(cx - outer - 1); i <= Mathf.CeilToInt(cx + outer + 1); i++) {
                        float d = Mathf.Sqrt((i + .5f - cx) * (i + .5f - cx) + (j + .5f - cy) * (j + .5f - cy));
                        Blend(i, j, c, t * .5f - Mathf.Abs(d - r) + .5f);
                    }
            }

            public void Seg(float x0, float y0, float x1, float y1, float t, Color32 c) {
                float dx = x1 - x0, dy = y1 - y0, len2 = Mathf.Max(1e-6f, dx * dx + dy * dy), pad = t * .5f + 1f;
                for (int j = Mathf.FloorToInt(Mathf.Min(y0, y1) - pad); j <= Mathf.CeilToInt(Mathf.Max(y0, y1) + pad); j++)
                    for (int i = Mathf.FloorToInt(Mathf.Min(x0, x1) - pad); i <= Mathf.CeilToInt(Mathf.Max(x0, x1) + pad); i++) {
                        float px = i + .5f - x0, py = j + .5f - y0;
                        float s = Mathf.Clamp01((px * dx + py * dy) / len2);
                        float ex = px - dx * s, ey = py - dy * s;
                        Blend(i, j, c, t * .5f - Mathf.Sqrt(ex * ex + ey * ey) + .5f);
                    }
            }

            /// <summary>Even-odd polygon, 3 × 3 supersampled.</summary>
            public void Poly(float[] p, Color32 c) {
                float minX = float.MaxValue, minY = float.MaxValue, maxX = float.MinValue, maxY = float.MinValue;
                for (int k = 0; k < p.Length; k += 2) {
                    minX = Mathf.Min(minX, p[k]); maxX = Mathf.Max(maxX, p[k]);
                    minY = Mathf.Min(minY, p[k + 1]); maxY = Mathf.Max(maxY, p[k + 1]);
                }
                for (int j = Mathf.FloorToInt(minY); j <= Mathf.CeilToInt(maxY); j++)
                    for (int i = Mathf.FloorToInt(minX); i <= Mathf.CeilToInt(maxX); i++) {
                        int hit = 0;
                        for (int sy = 0; sy < 3; sy++) for (int sx = 0; sx < 3; sx++)
                            if (Inside(p, i + (sx + .5f) / 3f, j + (sy + .5f) / 3f)) hit++;
                        Blend(i, j, c, hit / 9f);
                    }
            }

            static bool Inside(float[] p, float x, float y) {
                bool inside = false;
                for (int a = 0, b = p.Length - 2; a < p.Length; b = a, a += 2) {
                    float ax = p[a], ay = p[a + 1], bx = p[b], by = p[b + 1];
                    if ((ay > y) != (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
                }
                return inside;
            }

            public int TextWidth(string s, int scale) => s.Length == 0 ? 0 : s.Length * 6 * scale - scale;

            public void Text(string s, float cx, float top, int scale, Color32 c) {
                float x = cx - TextWidth(s, scale) * .5f;
                foreach (char ch in s) {
                    if (Font.TryGetValue(ch, out var rows)) {
                        for (int r = 0; r < 7; r++) for (int q = 0; q < 5; q++)
                            if (rows[r][q] == '#') Rect(x + q * scale, top + r * scale, scale, scale, c);
                    }
                    x += 6 * scale;
                }
            }

            /// <summary>One pseudo-ideograph: a handful of strokes in a square, seeded by <paramref name="seed"/>.</summary>
            public void Hanzi(float x, float y, float s, int seed, Color32 c) {
                var r = new System.Random(seed);
                float t = Mathf.Max(1f, s * .09f);
                int horizontals = 2 + r.Next(3), verticals = 1 + r.Next(2);
                for (int k = 0; k < horizontals; k++) {
                    float yy = y + s * (.12f + .76f * (k + .5f) / horizontals);
                    float a = x + s * (.06f + .2f * (float)r.NextDouble()), b = x + s * (.74f + .2f * (float)r.NextDouble());
                    Seg(a, yy, b, yy, t, c);
                }
                for (int k = 0; k < verticals; k++) {
                    float xx = x + s * (.25f + .5f * (k + (float)r.NextDouble() * .6f) / verticals);
                    Seg(xx, y + s * .08f, xx + s * ((float)r.NextDouble() - .5f) * .2f, y + s * .92f, t, c);
                }
            }

            /// <summary>A centred line of pseudo-ideographs, the stand-in for Chinese captions.</summary>
            public void Hanzis(float cx, float y, int count, float s, int seed, Color32 c) {
                float x = cx - count * s * 1.08f * .5f;
                for (int k = 0; k < count; k++) Hanzi(x + k * s * 1.08f, y, s, seed * 31 + k * 17, c);
            }
        }

        static readonly Dictionary<char, string[]> Font = BuildFont();

        static Dictionary<char, string[]> BuildFont() {
            const string table =
                "A=.###./#...#/#...#/#####/#...#/#...#/#...#;B=####./#...#/#...#/####./#...#/#...#/####.;" +
                "C=.###./#...#/#..../#..../#..../#...#/.###.;D=####./#...#/#...#/#...#/#...#/#...#/####.;" +
                "E=#####/#..../#..../####./#..../#..../#####;F=#####/#..../#..../####./#..../#..../#....;" +
                "G=.###./#...#/#..../#.###/#...#/#...#/.###.;H=#...#/#...#/#...#/#####/#...#/#...#/#...#;" +
                "I=.###./..#../..#../..#../..#../..#../.###.;J=..###/...#./...#./...#./...#./#..#./.##..;" +
                "K=#...#/#..#./#.#../##.../#.#../#..#./#...#;L=#..../#..../#..../#..../#..../#..../#####;" +
                "M=#...#/##.##/#.#.#/#.#.#/#...#/#...#/#...#;N=#...#/##..#/#.#.#/#..##/#...#/#...#/#...#;" +
                "O=.###./#...#/#...#/#...#/#...#/#...#/.###.;P=####./#...#/#...#/####./#..../#..../#....;" +
                "Q=.###./#...#/#...#/#...#/#.#.#/#..#./.##.#;R=####./#...#/#...#/####./#.#../#..#./#...#;" +
                "S=.####/#..../#..../.###./....#/....#/####.;T=#####/..#../..#../..#../..#../..#../..#..;" +
                "U=#...#/#...#/#...#/#...#/#...#/#...#/.###.;V=#...#/#...#/#...#/#...#/#...#/.#.#./..#..;" +
                "W=#...#/#...#/#...#/#.#.#/#.#.#/##.##/#...#;X=#...#/#...#/.#.#./..#../.#.#./#...#/#...#;" +
                "Y=#...#/#...#/.#.#./..#../..#../..#../..#..;Z=#####/....#/...#./..#../.#.../#..../#####;" +
                "0=.###./#...#/#..##/#.#.#/##..#/#...#/.###.;1=..#../.##../..#../..#../..#../..#../.###.;" +
                "2=.###./#...#/....#/...#./..#../.#.../#####;3=.###./#...#/....#/..##./....#/#...#/.###.;" +
                "4=...#./..##./.#.#./#..#./#####/...#./...#.;5=#####/#..../####./....#/....#/#...#/.###.;" +
                "6=..##./.#.../#..../####./#...#/#...#/.###.;7=#####/....#/...#./..#../.#.../.#.../.#...;" +
                "8=.###./#...#/#...#/.###./#...#/#...#/.###.;9=.###./#...#/#...#/.####/....#/...#./.##..;" +
                "!=..#../..#../..#../..#../..#../...../..#..;-=...../...../...../#####/...../...../.....;" +
                ".=...../...../...../...../...../.##../.##..;/=....#/....#/...#./..#../.#.../#..../#....";
            var map = new Dictionary<char, string[]> { [' '] = new[] { ".....", ".....", ".....", ".....", ".....", ".....", "....." } };
            foreach (var entry in table.Split(';')) map[entry[0]] = entry.Substring(2).Split('/');
            return map;
        }

        static readonly Color32 Ink = new Color32(27, 30, 34, 255);
        static readonly Color32 White = new Color32(255, 255, 255, 255);
        static readonly Color32 Red = new Color32(214, 32, 28, 255);
        static readonly Color32 LedOn = new Color32(255, 106, 28, 255);
        static readonly Color32 LedOff = new Color32(13, 9, 7, 255);
        static readonly Color32 Satin = new Color32(215, 219, 223, 255);
        static readonly Color32 Cap = new Color32(201, 206, 211, 255);
        static readonly Color32 Yellow = new Color32(245, 196, 0, 255);
        static readonly Color32 Green = new Color32(47, 168, 74, 255);

        static void Fill(Painter p, Cell c, Color32 colour) => p.Rect(c.X, c.Y, c.W, c.H, colour);

        static void LabelText(Painter p, Cell c, string label, Color32 colour) {
            int scale = label.Length > 1 ? 4 : 6;
            int h = 7 * scale;
            p.Text(label, c.X + c.W * .5f, c.Y + (c.H - h) * .5f, scale, colour);
        }

        static void Arrow(Painter p, float cx, float cy, float s, bool up, Color32 colour) {
            float d = up ? 1f : -1f;
            p.Poly(new[] {
                cx, cy - d * s * .38f, cx + s * .32f, cy + d * (-s * .02f), cx + s * .12f, cy + d * (-s * .02f),
                cx + s * .12f, cy + d * s * .38f, cx - s * .12f, cy + d * s * .38f, cx - s * .12f, cy + d * (-s * .02f),
                cx - s * .32f, cy + d * (-s * .02f),
            }, colour);
        }

        static void Wheelchair(Painter p, float cx, float cy, float s, Color32 c) {
            float t = s * .085f;
            p.Disc(cx - s * .02f, cy - s * .38f, s * .09f, c);
            p.Seg(cx - s * .06f, cy - s * .24f, cx - s * .06f, cy + s * .04f, t, c);
            p.Seg(cx - s * .06f, cy + s * .04f, cx + s * .24f, cy + s * .04f, t, c);
            p.Seg(cx + s * .24f, cy + s * .04f, cx + s * .34f, cy + s * .34f, t, c);
            p.Seg(cx - s * .06f, cy - s * .1f, cx + s * .16f, cy - s * .1f, t, c);
            p.Ring(cx - s * .06f, cy + s * .2f, s * .22f, t, c);
        }

        static void Hand(Painter p, float cx, float cy, float s) {
            p.Rect(cx - s * .2f, cy - s * .05f, s * .4f, s * .38f, Ink);
            for (int i = 0; i < 4; i++) p.Rect(cx - s * .2f + i * s * .105f, cy - s * .36f, s * .08f, s * .34f, Ink);
            p.Seg(cx - s * .22f, cy + s * .02f, cx - s * .34f, cy - s * .16f, s * .08f, Ink);
        }

        static void Prohibition(Painter p, float cx, float cy, float r, Action icon) {
            p.Disc(cx, cy, r, White);
            icon?.Invoke();
            p.Ring(cx, cy, r * .9f, r * .2f, Red);
            p.Seg(cx - r * .64f, cy - r * .64f, cx + r * .64f, cy + r * .64f, r * .2f, Red);
        }

        static void WarningTriangle(Painter p, float cx, float cy, float s) {
            p.Poly(new[] { cx, cy - s * .5f, cx + s * .56f, cy + s * .44f, cx - s * .56f, cy + s * .44f }, Ink);
            p.Poly(new[] { cx, cy - s * .38f, cx + s * .45f, cy + s * .36f, cx - s * .45f, cy + s * .36f }, Yellow);
            p.Rect(cx - s * .035f, cy - s * .12f, s * .07f, s * .27f, Ink);
            p.Disc(cx, cy + s * .24f, s * .045f, Ink);
        }

        static Texture2D atlas;

        /// <summary>The shared, lazily painted lift atlas.</summary>
        public static Texture2D Atlas() {
            if (atlas) return atlas;
            var p = new Painter(Size, Size, new Color32(255, 255, 255, 255));
            p.Unclip();
            PaintAtlas(p);
            atlas = Upload(p, "lift-atlas", 4);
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

        static void PaintAtlas(Painter p) {
            // LED floor digits and satin plate digits.
            foreach (var label in Labels) {
                var led = Led(label);
                Fill(p, led, LedOff);
                // A dim halo under the lit digits reads as LED bloom.
                LabelText(p, new Cell(led.X + 1, led.Y, led.W, led.H), label, new Color32(255, 80, 20, 90));
                LabelText(p, led, label, LedOn);
                var plate = Plate(label);
                Fill(p, plate, Satin);
                p.Frame(plate.X + 2, plate.Y + 2, 60, 60, 3, new Color32(143, 150, 157, 255));
                LabelText(p, plate, label, Ink);
            }
            // Lit direction arrows on the LED black.
            foreach (var (cell, up) in new[] { (ArrowUp, true), (ArrowDown, false) }) {
                Fill(p, cell, LedOff);
                Arrow(p, cell.X + 32 + 1, cell.Y + 32, 52, up, new Color32(255, 80, 20, 90));
                Arrow(p, cell.X + 32, cell.Y + 32, 52, up, LedOn);
            }
            // Engraved hall-call arrows on brushed caps.
            foreach (var (cell, up) in new[] { (CallUp, true), (CallDown, false) }) {
                Fill(p, cell, Cap);
                Arrow(p, cell.X + 32, cell.Y + 32, 40, up, Ink);
            }
            // Door open ◀|▶ and close ▶|◀ caps.
            foreach (var (cell, open) in new[] { (DoorOpen, true), (DoorClose, false) }) {
                Fill(p, cell, Cap);
                p.Rect(cell.X + 30, cell.Y + 14, 4, 36, Ink);
                foreach (float dir in new[] { -1f, 1f }) {
                    float tip = cell.X + 32 + dir * (open ? 26 : 6), bas = cell.X + 32 + dir * (open ? 8 : 24);
                    p.Poly(new[] { tip, cell.Y + 32f, bas, cell.Y + 20f, bas, cell.Y + 44f }, Ink);
                }
            }
            // Alarm bell cap.
            Fill(p, Bell, Yellow);
            p.Disc(Bell.X + 32, Bell.Y + 28, 13, Ink);
            p.Poly(new float[] { Bell.X + 17, Bell.Y + 44, Bell.X + 19, Bell.Y + 28, Bell.X + 45, Bell.Y + 28, Bell.X + 47, Bell.Y + 44 }, Ink);
            p.Disc(Bell.X + 32, Bell.Y + 48, 5, Ink);

            // Door-leaf warning strip.
            var dw = DoorWarning;
            Fill(p, dw, White);
            p.Frame(dw.X + 6, dw.Y + 6, dw.W - 12, dw.H - 12, 8, Red);
            WarningTriangle(p, dw.X + 64, dw.Y + 52, 70);
            Prohibition(p, dw.X + 168, dw.Y + 52, 38, () => Hand(p, dw.X + 168, dw.Y + 54, 60));
            Prohibition(p, dw.X + 266, dw.Y + 52, 38, () => {
                p.Disc(dw.X + 262, dw.Y + 30, 8, Ink);
                p.Rect(dw.X + 255, dw.Y + 40, 14, 34, Ink);
            });
            Prohibition(p, dw.X + 340, dw.Y + 52, 30, () => p.Rect(dw.X + 330, dw.Y + 42, 20, 24, Ink));
            p.Hanzis(dw.X + dw.W * .5f, dw.Y + 94, 6, 18, 7, Red);

            // Rated-load plate.
            var cp = Capacity;
            Fill(p, cp, new Color32(228, 231, 234, 255));
            p.Frame(cp.X + 4, cp.Y + 4, cp.W - 8, cp.H - 8, 4, new Color32(125, 132, 139, 255));
            p.Text("1000KG", cp.X + cp.W * .5f, cp.Y + 20, 6, Ink);
            p.Text("13 PERSONS", cp.X + cp.W * .5f, cp.Y + 82, 3, Ink);

            // Fire-service switch: red/white stripes with a white label.
            var fb = FireBox;
            Fill(p, fb, White);
            p.Clip(fb);
            for (int i = -6; i < 12; i++) {
                float x0 = fb.X + i * 30f;
                p.Poly(new[] { x0, fb.Y + fb.H, x0 + 15, fb.Y + fb.H, x0 + 15 + fb.H, (float)fb.Y, x0 + fb.H, (float)fb.Y }, Red);
            }
            p.Unclip();
            p.Rect(fb.X + 46, fb.Y + 30, 100, 68, White);
            p.Text("FIRE", fb.X + 96, fb.Y + 50, 4, Red);

            // Notice board.
            var nb = Notice;
            Fill(p, nb, White);
            p.Rect(nb.X, nb.Y, nb.W, 84, Green);
            p.Rect(nb.X, nb.Y + nb.H - 18, nb.W, 18, Green);
            p.Hanzis(nb.X + nb.W * .5f, nb.Y + 12, 4, 30, 3, White);
            p.Text("NOTICE", nb.X + nb.W * .5f, nb.Y + 54, 3, White);
            for (int i = 0; i < 4; i++) {
                float y = nb.Y + 104 + i * 50;
                p.Disc(nb.X + 20, y + 10, 3, Ink);
                p.Hanzis(nb.X + 34 + 4 * 20 * .54f, y, 4 + (i % 2), 20, 11 + i, Ink);
                p.Rect(nb.X + 34, y + 28, 150 - i * 12, 4, new Color32(110, 115, 120, 255));
            }

            // Accessible lift sticker.
            var ac = Accessible;
            Fill(p, ac, White);
            p.Rect(ac.X + 10, ac.Y + 10, ac.W - 20, ac.W - 20, new Color32(29, 95, 184, 255));
            Wheelchair(p, ac.X + ac.W * .5f, ac.Y + ac.W * .5f + 6, 120, White);
            p.Hanzis(ac.X + ac.W * .5f, ac.Y + 196, 5, 24, 5, Ink);
            p.Text("ACCESSIBLE", ac.X + ac.W * .5f, ac.Y + 230, 2, Ink);

            // 火灾时请勿使用电梯.
            var nf = NoFire;
            Fill(p, nf, White);
            p.Frame(nf.X + 4, nf.Y + 4, nf.W - 8, nf.H - 8, 4, Red);
            float mx = nf.X + nf.W * .5f;
            Prohibition(p, mx, nf.Y + 90, 66, () => {
                p.Rect(mx - 26, nf.Y + 50, 52, 74, Ink);
                p.Rect(mx - 2, nf.Y + 54, 4, 66, White);
                p.Poly(new[] { mx + 30, nf.Y + 124f, mx + 52, nf.Y + 96f, mx + 40, nf.Y + 70f, mx + 34, nf.Y + 92f, mx + 22, nf.Y + 96f },
                    new Color32(240, 138, 18, 255));
            });
            p.Hanzis(mx, nf.Y + 170, 5, 24, 9, Red);
            p.Text("NO USE", mx, nf.Y + 208, 3, Red);
            p.Text("IN FIRE", mx, nf.Y + 232, 2, Red);

            // Round yellow 小心夹手 sticker for the car leaves.
            var hs = HandSticker;
            Fill(p, hs, new Color32(184, 189, 194, 255));
            p.Disc(hs.X + 64, hs.Y + 64, 60, Yellow);
            p.Ring(hs.X + 64, hs.Y + 64, 54, 4, Ink);
            Hand(p, hs.X + 64, hs.Y + 56, 62);
            p.Hanzis(hs.X + 64, hs.Y + 92, 4, 14, 2, Ink);

            // Inspection / maintenance plate.
            var ip = Inspection;
            Fill(p, ip, White);
            p.Rect(ip.X, ip.Y, ip.W, 36, new Color32(43, 111, 208, 255));
            p.Hanzis(ip.X + ip.W * .5f, ip.Y + 6, 6, 24, 4, White);
            p.Text("2027-06", ip.X + ip.W * .5f, ip.Y + 50, 3, Ink);
            p.Hanzis(ip.X + ip.W * .5f, ip.Y + 86, 7, 18, 8, Ink);

            // 小心玻璃 Caution! Glass band.
            var cb = CautionBand;
            Fill(p, cb, new Color32(100, 194, 58, 255));
            for (int i = 0; i < 2; i++) {
                float x = cb.X + i * 512f;
                p.Hanzis(x + 112, cb.Y + 14, 4, 34, 20 + i, new Color32(18, 51, 21, 255));
                p.Text("CAUTION! GLASS", x + 336, cb.Y + 21, 3, new Color32(18, 51, 21, 255));
            }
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
            p.Unclip();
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
            p.Unclip();
            PaintBrushedSteel(p, 31847);
            panel2x1Texture = Upload(p, "lift-steel-panel-2x1", 8);
            return panel2x1Texture;
        }

        public static Texture2D SteelPanel1x1() {
            if (panel1x1Texture) return panel1x1Texture;
            var p = new Painter(256, 256, new Color32(188, 194, 200, 255));
            p.Unclip();
            PaintBrushedSteel(p, 67129);
            panel1x1Texture = Upload(p, "lift-steel-panel-1x1", 8);
            return panel1x1Texture;
        }

        /// <summary>The same sheet pitch with softer brush marks for counters and worktops.</summary>
        public static Texture2D SatinSteelPanel(bool wide) {
            var cached = wide ? satin2x1Texture : satin1x1Texture;
            if (cached) return cached;
            var p = new Painter(wide ? 512 : 256, 256, new Color32(188, 194, 200, 255));
            p.Unclip();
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

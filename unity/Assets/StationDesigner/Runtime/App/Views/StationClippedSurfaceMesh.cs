using System;
using System.Collections.Generic;
using Metro.Build;
using Metro.Sim;
using UnityEngine;

namespace Metro.App.Views {
    /// <summary>
    /// Procedural clipped 3D mesh builder for <c>sidewalk</c> and <c>lawn</c> tiles that carry
    /// tile-local <c>cfg.patches</c> from multi-angle joins. Mirrors
    /// <c>outdoorSurfaceClippedGeometry</c> in <c>game/src/render/models/pieces/OutdoorSurfaceModel.ts</c>
    /// in Unity Y-up coordinates (document <c>(lx, ly, lz)</c> → Unity <c>(lx, lz, ly)</c>).
    /// </summary>
    public static class StationClippedSurfaceMesh {
        readonly struct SurfaceBox {
            public readonly int Colour;
            public readonly float X0, X1, Y0, Y1, Z0, Z1;
            public SurfaceBox(int colour, float x0, float x1, float y0, float y1, float z0, float z1) {
                Colour = colour; X0 = x0; X1 = x1; Y0 = y0; Y1 = y1; Z0 = z0; Z1 = z1;
            }
        }

        static (int Top, int Side) SidewalkPalette(string variant) =>
            StationSurfaceRules.NormalizeSidewalkVariant(variant) switch {
                "granite" => (0xd0d4d7, 0x989fa3),
                "slate" => (0x61676f, 0x484d53),
                "warm-stone" => (0xd1c2a5, 0x968973),
                "red-brick" => (0xb05f4a, 0x7c574a),
                "rose-granite" => (0xc5a6a1, 0x947d7a),
                "basketweave" => (0xbab3a6, 0x878177),
                "cobble" => (0x9b958d, 0x6c6862),
                "checker" => (0x9ba2a8, 0x7c8288),
                "stripe" => (0xa2a9af, 0x757b82),
                _ => (0xaeb5b7, 0x8f9699),
            };

        static (int Top, int Side) LawnPalette(string variant) =>
            StationSurfaceRules.NormalizeLawnVariant(variant) switch {
                "striped" => (0x64943e, 0x655c43),
                "clover" => (0x3f7539, 0x534c3b),
                "meadow" => (0x729f46, 0x665a42),
                "dry" => (0x969047, 0x75664b),
                "stepping-stone" => (0x8ea26c, 0x645b43),
                "grass-paver" => (0x8e9f7b, 0x7d8285),
                _ => (0x70964a, 0x6a6046),
            };

        static Color Hex(int hex) => new Color(
            ((hex >> 16) & 0xFF) / 255f,
            ((hex >> 8) & 0xFF) / 255f,
            (hex & 0xFF) / 255f,
            1f);

        static List<SurfaceBox> SurfaceBoxes(string type, string variant, bool flat) {
            float h = (float)(flat ? StationFootprints.OutdoorSurfaceFlatHeight : StationFootprints.OutdoorSurfaceHeight);
            float baseH = flat ? h * 0.5f : h - 0.02f;
            float paverH = flat ? h * 0.5f : 0.018f;
            float paverZ = h - paverH * 0.5f;
            var boxes = new List<SurfaceBox>(32);

            void Slab(int col, float x, float y, float z, float sx, float sy, float sz) {
                boxes.Add(new SurfaceBox(col, x - sx * 0.5f, x + sx * 0.5f, y - sy * 0.5f, y + sy * 0.5f, z - sz * 0.5f, z + sz * 0.5f));
            }
            void Paver(int col, float x0, float x1, float y0, float y1, float gx0 = 0.004f, float gx1 = 0.004f, float gy0 = 0.004f, float gy1 = 0.004f) {
                float lx = x0 + gx0, rx = x1 - gx1, by = y0 + gy0, ty = y1 - gy1;
                Slab(col, (lx + rx) * 0.5f, (by + ty) * 0.5f, paverZ, rx - lx, ty - by, paverH);
            }

            if (string.Equals(type, "sidewalk", StringComparison.Ordinal)) {
                var style = StationSurfaceRules.NormalizeSidewalkVariant(variant);
                Slab(SidewalkPalette(style).Side, 0f, 0f, baseH * 0.5f, 1f, 1f, baseH);
                switch (style) {
                    case "granite": {
                        int[] colours = { 0xd2d6d8, 0xc7ccd0, 0xd9dddf, 0xccd1d4 };
                        float[] cuts = { -0.5f, 0f, 0.5f };
                        for (int r = 0; r < 2; r++)
                            for (int c = 0; c < 2; c++)
                                Paver(colours[r * 2 + c], cuts[c], cuts[c + 1], cuts[r], cuts[r + 1]);
                        break;
                    }
                    case "slate": {
                        int[] colours = { 0x60666d, 0x6a7179, 0x565c63, 0x656c74 };
                        float[] cuts = { -0.5f, -1f / 6f, 1f / 6f, 0.5f };
                        for (int r = 0; r < 3; r++)
                            for (int c = 0; c < 3; c++)
                                Paver(colours[(r * 3 + c * 2) % colours.Length], cuts[c], cuts[c + 1], cuts[r], cuts[r + 1], 0.0045f, 0.0045f, 0.0045f, 0.0045f);
                        break;
                    }
                    case "warm-stone": {
                        int[] colours = { 0xd5c7ab, 0xccbca0, 0xded2b8, 0xc3b295 };
                        float[] ys = { -0.5f, -1f / 6f, 1f / 6f, 0.5f };
                        float[][] rows = {
                            new[] { -0.5f, 0.1f, 0.5f },
                            new[] { -0.5f, -0.15f, 0.5f },
                            new[] { -0.5f, -0.35f, 0.25f, 0.5f },
                        };
                        for (int r = 0; r < 3; r++) {
                            var cuts = rows[r];
                            for (int i = 0; i < cuts.Length - 1; i++)
                                Paver(colours[(r * 2 + i) % colours.Length], cuts[i], cuts[i + 1], ys[r], ys[r + 1]);
                        }
                        break;
                    }
                    case "red-brick": {
                        int[] colours = { 0xb4624c, 0xa85843, 0xbf6c55, 0x9e523f };
                        const float g = 0.005f;
                        float U(int k) => -0.5f + k * 0.25f;
                        Paver(colours[0], U(0), U(2), U(0), U(1), g, g, g, g);
                        Paver(colours[1], U(1), U(3), U(1), U(2), g, g, g, g);
                        Paver(colours[2], U(2), U(4), U(2), U(3), g, g, g, g);
                        Paver(colours[3], U(3), U(4), U(3), U(4), g, 0f, g, g);
                        Paver(colours[3], U(0), U(1), U(3), U(4), 0f, g, g, g);
                        Paver(colours[2], U(3), U(4), U(0), U(2), g, g, g, g);
                        Paver(colours[3], U(0), U(1), U(1), U(3), g, g, g, g);
                        Paver(colours[0], U(1), U(2), U(2), U(4), g, g, g, g);
                        Paver(colours[1], U(2), U(3), U(3), U(4), g, g, g, 0f);
                        Paver(colours[1], U(2), U(3), U(0), U(1), g, g, 0f, g);
                        break;
                    }
                    case "rose-granite": {
                        int[] colours = { 0xc7a8a3, 0xd0b3ae, 0xbd9d98, 0xc3a39e };
                        float[] ys = { -0.5f, -1f / 6f, 1f / 6f, 0.5f };
                        for (int r = 0; r < 3; r++) {
                            float[] cuts = r % 2 == 1 ? new[] { -0.5f, -0.25f, 0.25f, 0.5f } : new[] { -0.5f, 0f, 0.5f };
                            for (int i = 0; i < cuts.Length - 1; i++)
                                Paver(colours[(r * 2 + i) % colours.Length], cuts[i], cuts[i + 1], ys[r], ys[r + 1]);
                        }
                        break;
                    }
                    case "basketweave": {
                        int[] colours = { 0xbcb5a8, 0xb2ab9d, 0xc5beb2, 0xa9a294 };
                        const float g = 0.0045f;
                        Paver(colours[0], -0.5f, 0f, -0.5f, -0.25f, g, g, g, g);
                        Paver(colours[1], -0.5f, 0f, -0.25f, 0f, g, g, g, g);
                        Paver(colours[2], 0f, 0.25f, -0.5f, 0f, g, g, g, g);
                        Paver(colours[3], 0.25f, 0.5f, -0.5f, 0f, g, g, g, g);
                        Paver(colours[3], -0.5f, -0.25f, 0f, 0.5f, g, g, g, g);
                        Paver(colours[2], -0.25f, 0f, 0f, 0.5f, g, g, g, g);
                        Paver(colours[1], 0f, 0.5f, 0f, 0.25f, g, g, g, g);
                        Paver(colours[0], 0f, 0.5f, 0.25f, 0.5f, g, g, g, g);
                        break;
                    }
                    case "cobble": {
                        int[] colours = { 0x9a958d, 0xa8a197, 0x8c8882, 0xb0a79b, 0x928e88 };
                        const float g = 0.007f;
                        for (int r = 0; r < 4; r++) {
                            float y0 = -0.5f + r * 0.25f, y1 = y0 + 0.25f;
                            if (r % 2 == 0) {
                                for (int c = 0; c < 4; c++)
                                    Paver(colours[(r * 3 + c * 2) % colours.Length], -0.5f + c * 0.25f, -0.25f + c * 0.25f, y0, y1, g, g, g, g);
                            } else {
                                float[] cuts = { -0.5f, -0.375f, -0.125f, 0.125f, 0.375f, 0.5f };
                                int wrapCol = colours[(r * 3 + 4) % colours.Length];
                                for (int i = 0; i < cuts.Length - 1; i++) {
                                    bool first = i == 0, last = i == cuts.Length - 2;
                                    int col = first || last ? wrapCol : colours[(r * 3 + i * 2) % colours.Length];
                                    Paver(col, cuts[i], cuts[i + 1], y0, y1, first ? 0f : g, last ? 0f : g, g, g);
                                }
                            }
                        }
                        break;
                    }
                    case "checker": {
                        int[] light = { 0xd1d6d9, 0xc9cfd2 };
                        int[] dark = { 0x697078, 0x616870 };
                        float[] cuts = { -0.5f, 0f, 0.5f };
                        for (int r = 0; r < 2; r++)
                            for (int c = 0; c < 2; c++)
                                Paver((r + c) % 2 == 0 ? light[r] : dark[r], cuts[c], cuts[c + 1], cuts[r], cuts[r + 1]);
                        break;
                    }
                    case "stripe": {
                        int[] light = { 0xcbd0d3, 0xc3c9cc };
                        int[] dark = { 0x777e86, 0x6f767e };
                        for (int r = 0; r < 4; r++) {
                            float y0 = -0.5f + r * 0.25f, y1 = y0 + 0.25f;
                            bool isDark = r % 2 == 1;
                            float[] cuts = isDark ? new[] { -0.5f, -0.25f, 0.25f, 0.5f } : new[] { -0.5f, 0f, 0.5f };
                            int[] pal = isDark ? dark : light;
                            for (int i = 0; i < cuts.Length - 1; i++)
                                Paver(pal[(r + i) % pal.Length], cuts[i], cuts[i + 1], y0, y1);
                        }
                        break;
                    }
                    default: {
                        int[] colours = { 0xaeb5b7, 0xb8bec0, 0xa4adaf };
                        for (int r = 0; r < 4; r++) {
                            float[] cuts = r % 2 == 1 ? new[] { -0.5f, -0.25f, 0.25f, 0.5f } : new[] { -0.5f, 0f, 0.5f };
                            for (int i = 0; i < cuts.Length - 1; i++) {
                                float left = cuts[i], right = cuts[i + 1];
                                Slab(colours[(r + i) % colours.Length], (left + right) * 0.5f, -0.375f + r * 0.25f, paverZ, right - left - 0.008f, 0.242f, paverH);
                            }
                        }
                        break;
                    }
                }
            } else {
                var style = StationSurfaceRules.NormalizeLawnVariant(variant);
                float turfH = flat ? h * 0.5f : 0.02f;
                float turfZ = h - turfH * 0.5f;
                var pal = LawnPalette(style);
                Slab(pal.Side, 0f, 0f, baseH * 0.5f, 1f, 1f, baseH);
                switch (style) {
                    case "striped":
                        Slab(0x7ba948, 0f, -0.25f, turfZ, 1f, 0.5f, turfH);
                        Slab(0x528138, 0f, 0.25f, turfZ, 1f, 0.5f, turfH);
                        break;
                    case "stepping-stone": {
                        float stoneProud = flat ? 0.0008f : 0.01f;
                        float lowTurfH = turfH - stoneProud;
                        float lowTurfZ = baseH + lowTurfH * 0.5f;
                        Slab(0x668f40, 0f, 0f, lowTurfZ, 1f, 1f, lowTurfH);
                        float stoneZ = h - stoneProud * 0.5f;
                        Slab(0xcfd4d6, -0.20f, -0.22f, stoneZ, 0.44f, 0.32f, stoneProud);
                        Slab(0xc4cacd, 0.20f, 0.22f, stoneZ, 0.44f, 0.32f, stoneProud);
                        break;
                    }
                    case "grass-paver": {
                        float recess = flat ? 0.0008f : 0.008f;
                        float pocketH = turfH - recess;
                        float pocketZ = baseH + pocketH * 0.5f;
                        float ribZ = h - turfH * 0.5f;
                        const float halfRib = 0.032f;
                        float[] b0 = { -0.5f, -1f / 6f - halfRib, 1f / 6f - halfRib, 0.5f - halfRib };
                        float[] b1 = { -0.5f + halfRib, -1f / 6f + halfRib, 1f / 6f + halfRib, 0.5f };
                        int[] ribCols = { 0xb4babf, 0xabb2b7 };
                        for (int r = 0; r < 4; r++)
                            Slab(ribCols[r % 2], 0f, (b0[r] + b1[r]) * 0.5f, ribZ, 1f, b1[r] - b0[r], turfH);
                        for (int r = 0; r < 3; r++) {
                            float py0 = b1[r], py1 = b0[r + 1];
                            float pcy = (py0 + py1) * 0.5f, ph = py1 - py0;
                            for (int c = 0; c < 4; c++)
                                Slab(ribCols[(r + c + 1) % 2], (b0[c] + b1[c]) * 0.5f, pcy, ribZ, b1[c] - b0[c], ph, turfH);
                            for (int c = 0; c < 3; c++) {
                                float px0 = b1[c], px1 = b0[c + 1];
                                Slab(0x618d3c, (px0 + px1) * 0.5f, pcy, pocketZ, px1 - px0, ph, pocketH);
                            }
                        }
                        break;
                    }
                    default:
                        Slab(pal.Top, 0f, 0f, turfZ, 1f, 1f, turfH);
                        break;
                }
            }
            return boxes;
        }

        static List<Vector2> ClipHalfPlane(List<Vector2> poly, Func<Vector2, float> inside) {
            int n = poly.Count;
            if (n < 3) return null;
            var outPoly = new List<Vector2>(n + 1);
            var prev = poly[n - 1];
            float dp = inside(prev);
            for (int i = 0; i < n; i++) {
                var cur = poly[i];
                float dc = inside(cur);
                if ((dp > 1e-6f && dc < -1e-6f) || (dc > 1e-6f && dp < -1e-6f)) {
                    float t = dp / (dp - dc);
                    outPoly.Add(new Vector2(prev.x + t * (cur.x - prev.x), prev.y + t * (cur.y - prev.y)));
                }
                if (dc >= -1e-6f) outPoly.Add(cur);
                prev = cur;
                dp = dc;
            }
            return outPoly.Count >= 3 ? outPoly : null;
        }

        static List<Vector2> ClipPolyToRect(List<Vector2> poly, float x0, float x1, float y0, float y1) {
            var p = ClipHalfPlane(poly, v => v.x - x0);
            if (p == null) return null;
            p = ClipHalfPlane(p, v => x1 - v.x);
            if (p == null) return null;
            p = ClipHalfPlane(p, v => v.y - y0);
            if (p == null) return null;
            p = ClipHalfPlane(p, v => y1 - v.y);
            if (p == null) return null;
            float area = 0f;
            float ox = p[0].x, oy = p[0].y;
            for (int i = 2; i < p.Count; i++)
                area += (p[i - 1].x - ox) * (p[i].y - oy) - (p[i - 1].y - oy) * (p[i].x - ox);
            return area > 1e-6f ? p : null;
        }

        /// <summary>Build a clipped local-space Unity mesh for a patched sidewalk or lawn tile.</summary>
        public static Mesh Build(string type, string variant, bool flat, double[][] patches, bool coarse) {
            float h = (float)(flat ? StationFootprints.OutdoorSurfaceFlatHeight : StationFootprints.OutdoorSurfaceHeight);
            var verts = new List<Vector3>(128);
            var norms = new List<Vector3>(128);
            var cols = new List<Color>(128);
            var uvs = new List<Vector2>(128);
            var tris = new List<int>(256);

            void EmitPrism(List<Vector2> poly, float z0, float z1, Color topCol, Color sideCol) {
                int n = poly.Count;
                if (n < 3) return;
                // Top cap (+Y in Unity; CCW in doc XY -> (0, i+1, i) for +Y outward normal)
                int topBase = verts.Count;
                for (int i = 0; i < n; i++) {
                    verts.Add(new Vector3(poly[i].x, z1, poly[i].y));
                    norms.Add(Vector3.up);
                    cols.Add(topCol);
                    uvs.Add(new Vector2(poly[i].x + 0.5f, poly[i].y + 0.5f));
                }
                for (int i = 1; i + 1 < n; i++) {
                    tris.Add(topBase);
                    tris.Add(topBase + i + 1);
                    tris.Add(topBase + i);
                }
                // Bottom cap (-Y)
                int botBase = verts.Count;
                for (int i = 0; i < n; i++) {
                    verts.Add(new Vector3(poly[i].x, z0, poly[i].y));
                    norms.Add(Vector3.down);
                    cols.Add(sideCol);
                    uvs.Add(new Vector2(poly[i].x + 0.5f, poly[i].y + 0.5f));
                }
                for (int i = 1; i + 1 < n; i++) {
                    tris.Add(botBase);
                    tris.Add(botBase + i);
                    tris.Add(botBase + i + 1);
                }
                // Side walls
                for (int i = 0; i < n; i++) {
                    var a = poly[i];
                    var b = poly[(i + 1) % n];
                    float dx = b.x - a.x, dy = b.y - a.y;
                    float len = Mathf.Sqrt(dx * dx + dy * dy);
                    if (len < 1e-6f) continue;
                    var normal = new Vector3(dy / len, 0f, -dx / len);
                    int s = verts.Count;
                    verts.Add(new Vector3(a.x, z0, a.y));
                    verts.Add(new Vector3(b.x, z0, b.y));
                    verts.Add(new Vector3(b.x, z1, b.y));
                    verts.Add(new Vector3(a.x, z1, a.y));
                    norms.Add(normal); norms.Add(normal); norms.Add(normal); norms.Add(normal);
                    cols.Add(sideCol); cols.Add(sideCol); cols.Add(sideCol); cols.Add(sideCol);
                    uvs.Add(new Vector2(0f, 0f)); uvs.Add(new Vector2(1f, 0f)); uvs.Add(new Vector2(1f, 1f)); uvs.Add(new Vector2(0f, 1f));
                    tris.Add(s); tris.Add(s + 2); tris.Add(s + 1);
                    tris.Add(s); tris.Add(s + 3); tris.Add(s + 2);
                }
            }

            var tone = string.Equals(type, "lawn", StringComparison.Ordinal)
                ? LawnPalette(variant)
                : SidewalkPalette(variant);
            var boxes = coarse ? null : SurfaceBoxes(type, variant, flat);

            for (int p = 0; p < patches.Length; p++) {
                var path = patches[p];
                if (path == null || path.Length < 6) continue;
                int n = path.Length / 2;
                var poly = new List<Vector2>(n);
                float minX = float.PositiveInfinity, maxX = float.NegativeInfinity;
                float minY = float.PositiveInfinity, maxY = float.NegativeInfinity;
                for (int i = 0; i < n; i++) {
                    float x = (float)path[i * 2], y = (float)path[i * 2 + 1];
                    poly.Add(new Vector2(x, y));
                    if (x < minX) minX = x;
                    if (x > maxX) maxX = x;
                    if (y < minY) minY = y;
                    if (y > maxY) maxY = y;
                }
                if (coarse) {
                    EmitPrism(poly, 0f, h, Hex(tone.Top), Hex(tone.Side));
                    continue;
                }
                int tx0 = Mathf.FloorToInt(minX + 0.5f - 1e-5f);
                int tx1 = Mathf.FloorToInt(maxX + 0.5f - 1e-5f);
                int ty0 = Mathf.FloorToInt(minY + 0.5f - 1e-5f);
                int ty1 = Mathf.FloorToInt(maxY + 0.5f - 1e-5f);
                for (int tx = tx0; tx <= tx1; tx++) {
                    for (int ty = ty0; ty <= ty1; ty++) {
                        for (int bIdx = 0; bIdx < boxes.Count; bIdx++) {
                            var b = boxes[bIdx];
                            float bx0 = b.X0 + tx, bx1 = b.X1 + tx, by0 = b.Y0 + ty, by1 = b.Y1 + ty;
                            if (bx1 <= minX + 1e-6f || bx0 >= maxX - 1e-6f || by1 <= minY + 1e-6f || by0 >= maxY - 1e-6f) continue;
                            var clipped = ClipPolyToRect(poly, bx0, bx1, by0, by1);
                            if (clipped != null) {
                                var col = Hex(b.Colour);
                                EmitPrism(clipped, b.Z0, b.Z1, col, col);
                            }
                        }
                    }
                }
            }

            var mesh = new Mesh { name = "clipped-" + type };
            if (verts.Count > 65535) mesh.indexFormat = UnityEngine.Rendering.IndexFormat.UInt32;
            mesh.SetVertices(verts);
            mesh.SetNormals(norms);
            mesh.SetColors(cols);
            mesh.SetTriangles(tris, 0);
            mesh.SetUVs(0, uvs);
            mesh.RecalculateBounds();
            return mesh;
        }
    }
}

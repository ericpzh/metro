using System;
using System.Collections.Generic;
using Metro.Build;
using Metro.View;
using UnityEngine;

namespace Metro.App.Views {
    /// <summary>
    /// Procedural Unity 6 URP mesh builders for <c>parking-lot</c> (reusing
    /// <see cref="StationRoadTextures.Asphalt"/> with 6 m world-space UVs and
    /// <see cref="StationRoadTextures.PaintGrain"/>) and <c>parking-gate</c>
    /// (3 / 4 / 6 m smart barrier gates with closed/open boom arms), matching
    /// Web <c>ParkingLotModel.ts</c> and <c>ParkingGateModel.ts</c>.
    /// </summary>
    public static class StationParkingLotView {
        sealed class MeshBuf {
            public readonly List<Vector3> V = new List<Vector3>(32);
            public readonly List<Vector3> N = new List<Vector3>(32);
            public readonly List<Vector2> U = new List<Vector2>(32);
            public readonly List<int> T = new List<int>(48);

            public bool Empty => T.Count == 0;

            public void Quad(Vector3 a, Vector3 b, Vector3 c, Vector3 d, Vector3 normal,
                Vector2 ua, Vector2 ub, Vector2 uc, Vector2 ud) {
                var cross = Vector3.Cross(b - a, c - a);
                if (Vector3.Dot(cross, normal) < 0f) {
                    (b, d) = (d, b);
                    (ub, ud) = (ud, ub);
                }
                int i = V.Count;
                V.Add(a); V.Add(b); V.Add(c); V.Add(d);
                N.Add(normal); N.Add(normal); N.Add(normal); N.Add(normal);
                U.Add(ua); U.Add(ub); U.Add(uc); U.Add(ud);
                T.Add(i); T.Add(i + 1); T.Add(i + 2);
                T.Add(i); T.Add(i + 2); T.Add(i + 3);
            }

            public void Tri(Vector3 a, Vector3 b, Vector3 c, Vector3 normal,
                Vector2 ua, Vector2 ub, Vector2 uc) {
                var cross = Vector3.Cross(b - a, c - a);
                if (Vector3.Dot(cross, normal) < 0f) {
                    (b, c) = (c, b);
                    (ub, uc) = (uc, ub);
                }
                int i = V.Count;
                V.Add(a); V.Add(b); V.Add(c);
                N.Add(normal); N.Add(normal); N.Add(normal);
                U.Add(ua); U.Add(ub); U.Add(uc);
                T.Add(i); T.Add(i + 1); T.Add(i + 2);
            }

            public void Ribbon(float x0, float z0, float x1, float z1, float y, float w, float tileMetres) {
                float dx = x1 - x0, dz = z1 - z0;
                float len = Mathf.Sqrt(dx * dx + dz * dz);
                if (len < 1e-4f) return;
                float nx = (-dz / len) * (w * 0.5f);
                float nz = (dx / len) * (w * 0.5f);
                Quad(
                    new Vector3(x0 - nx, y, z0 - nz),
                    new Vector3(x0 + nx, y, z0 + nz),
                    new Vector3(x1 + nx, y, z1 + nz),
                    new Vector3(x1 - nx, y, z1 - nz),
                    Vector3.up,
                    new Vector2(0f, 0f), new Vector2(0f, w / tileMetres),
                    new Vector2(len / tileMetres, w / tileMetres), new Vector2(len / tileMetres, 0f));
            }

            public void Arrow(float cx, float cz, float y, float length, float angleRad) {
                float c = Mathf.Cos(angleRad), s = Mathf.Sin(angleRad);
                Vector3 Pt(float lx, float lz) => new Vector3(cx + lx * c - lz * s, y, cz + lx * s + lz * c);
                float shaftLen = length * 0.58f;
                float headLen = length * 0.42f;
                float shaftHalf = length * 0.08f;
                float headHalf = length * 0.24f;
                float tail = -length * 0.5f;
                float neck = tail + shaftLen;
                float tip = neck + headLen;
                Quad(Pt(tail, -shaftHalf), Pt(tail, shaftHalf), Pt(neck, shaftHalf), Pt(neck, -shaftHalf),
                    Vector3.up, Vector2.zero, Vector2.up, Vector2.one, Vector2.right);
                Tri(Pt(neck, -headHalf), Pt(neck, headHalf), Pt(tip, 0f),
                    Vector3.up, Vector2.zero, Vector2.up, new Vector2(1f, 0.5f));
            }

            public void Box(float cx, float cy, float cz, float sx, float sy, float sz, float yawRad = 0f, float pitchRad = 0f) {
                float hx = sx * 0.5f, hy = sy * 0.5f, hz = sz * 0.5f;
                var rot = Quaternion.Euler(0f, -yawRad * Mathf.Rad2Deg, pitchRad * Mathf.Rad2Deg);
                var center = new Vector3(cx, cy, cz);
                Vector3 P(float lx, float ly, float lz) => center + rot * new Vector3(lx, ly, lz);
                Vector3 Nrm(Vector3 v) => rot * v;

                // +Y top
                Quad(P(-hx, hy, -hz), P(-hx, hy, hz), P(hx, hy, hz), P(hx, hy, -hz), Nrm(Vector3.up),
                    Vector2.zero, Vector2.up, Vector2.one, Vector2.right);
                // -Y bottom
                Quad(P(-hx, -hy, -hz), P(hx, -hy, -hz), P(hx, -hy, hz), P(-hx, -hy, hz), Nrm(Vector3.down),
                    Vector2.zero, Vector2.right, Vector2.one, Vector2.up);
                // +X
                Quad(P(hx, -hy, -hz), P(hx, hy, -hz), P(hx, hy, hz), P(hx, -hy, hz), Nrm(Vector3.right),
                    Vector2.zero, Vector2.up, Vector2.one, Vector2.right);
                // -X
                Quad(P(-hx, -hy, hz), P(-hx, hy, hz), P(-hx, hy, -hz), P(-hx, -hy, -hz), Nrm(Vector3.left),
                    Vector2.zero, Vector2.up, Vector2.one, Vector2.right);
                // +Z
                Quad(P(hx, -hy, hz), P(hx, hy, hz), P(-hx, hy, hz), P(-hx, -hy, hz), Nrm(Vector3.forward),
                    Vector2.zero, Vector2.up, Vector2.one, Vector2.right);
                // -Z
                Quad(P(-hx, -hy, -hz), P(-hx, hy, -hz), P(hx, hy, -hz), P(hx, -hy, -hz), Nrm(Vector3.back),
                    Vector2.zero, Vector2.up, Vector2.one, Vector2.right);
            }

            public Mesh Build(string name) {
                if (Empty) return null;
                var mesh = new Mesh { name = name };
                if (V.Count > 65000) mesh.indexFormat = UnityEngine.Rendering.IndexFormat.UInt32;
                mesh.SetVertices(V);
                mesh.SetNormals(N);
                mesh.SetUVs(0, U);
                mesh.SetTriangles(T, 0);
                mesh.RecalculateBounds();
                return mesh;
            }
        }

        static Material MakeMat(Shader shader, Color color, float smoothness, float metallic = 0f, Texture2D map = null, List<Material> owned = null) {
            var mat = new Material(shader) { color = color };
            if (mat.HasProperty("_BaseColor")) mat.SetColor("_BaseColor", color);
            if (mat.HasProperty("_Smoothness")) mat.SetFloat("_Smoothness", smoothness);
            if (mat.HasProperty("_Metallic")) mat.SetFloat("_Metallic", metallic);
            if (mat.HasProperty("_VertexColorWeight")) mat.SetFloat("_VertexColorWeight", 0f);
            if (map != null) {
                if (mat.HasProperty("_BaseMap")) mat.SetTexture("_BaseMap", map);
                if (mat.HasProperty("_MainTex")) mat.SetTexture("_MainTex", map);
            }
            mat.EnableKeyword("_ENVIRONMENTREFLECTIONS_OFF");
            owned?.Add(mat);
            return mat;
        }

        static void AttachPart(Transform parent, MeshBuf buf, Material mat, string name, List<Mesh> meshes) {
            if (buf == null || buf.Empty) return;
            var mesh = buf.Build(name);
            if (mesh == null) return;
            meshes?.Add(mesh);
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var renderer = go.AddComponent<MeshRenderer>();
            renderer.sharedMaterial = mat;
        }

        public static GameObject BuildParkingLot(ModuleFacts module, Transform parent, Shader shader,
            List<Mesh> meshes, List<Material> materials, Material overrideGhost = null,
            IReadOnlyList<StationModuleRecord> allModules = null) {
            var root = new GameObject(module.Id + " parking-lot");
            root.transform.SetParent(parent, false);
            root.transform.SetPositionAndRotation(
                new Vector3(module.X + 0.5f, (float)module.ExactZ + 1f, module.Y + 0.5f) + ModulePlacement.AnchorOffset(module),
                ModulePlacement.Rotation(module));

            var arr = StationParkingLot.ParseArrangement(module.Config.Text("arrangement"));
            bool lines = StationParkingLot.LinesEnabled(arr, module.Config.Bool("lines", true));
            int W = Math.Max(1, module.Width);
            int D = Math.Max(1, module.Depth);
            var plan = StationParkingLot.Plan(W, D, arr, lines);
            float deckY = (float)StationParkingLot.ParkingLotHeight;

            Material asphaltMat = overrideGhost ?? MakeMat(shader, Color.white, 0.06f, 0f, StationRoadTextures.Asphalt, materials);
            Material whiteMat = overrideGhost ?? MakeMat(shader, new Color(0xee / 255f, 0xf1 / 255f, 0xf4 / 255f), 0.22f, 0f, StationRoadTextures.PaintGrain, materials);
            Material yellowMat = overrideGhost ?? MakeMat(shader, new Color(0xf7 / 255f, 0xc8 / 255f, 0x3c / 255f), 0.22f, 0f, StationRoadTextures.PaintGrain, materials);
            Material blackMat = overrideGhost ?? MakeMat(shader, new Color(0x26 / 255f, 0x2a / 255f, 0x30 / 255f), 0.15f, 0f, null, materials);

            // 1. Asphalt deck with world-space 6 m UVs matching StationRoadView.
            var deck = new MeshBuf();
            StationParkingLot.WorldPoint(module.X, module.Y, module.Rotation, module.Axis, module.HasRailOffset, module.RailOffsetX, module.RailOffsetY, 0, 0, out double w00x, out double w00y);
            StationParkingLot.WorldPoint(module.X, module.Y, module.Rotation, module.Axis, module.HasRailOffset, module.RailOffsetX, module.RailOffsetY, W, 0, out double w10x, out double w10y);
            StationParkingLot.WorldPoint(module.X, module.Y, module.Rotation, module.Axis, module.HasRailOffset, module.RailOffsetX, module.RailOffsetY, W, D, out double w11x, out double w11y);
            StationParkingLot.WorldPoint(module.X, module.Y, module.Rotation, module.Axis, module.HasRailOffset, module.RailOffsetX, module.RailOffsetY, 0, D, out double w01x, out double w01y);
            float tile = StationRoadTextures.AsphaltTileMetres;
            float x0 = -0.5f, x1 = W - 0.5f, z0 = -0.5f, z1 = D - 0.5f;
            deck.Quad(
                new Vector3(x0, deckY, z0), new Vector3(x0, deckY, z1),
                new Vector3(x1, deckY, z1), new Vector3(x1, deckY, z0),
                Vector3.up,
                new Vector2((float)(w00x / tile), (float)(w00y / tile)),
                new Vector2((float)(w01x / tile), (float)(w01y / tile)),
                new Vector2((float)(w11x / tile), (float)(w11y / tile)),
                new Vector2((float)(w10x / tile), (float)(w10y / tile)));
            float hUv = deckY / tile;
            deck.Quad(new Vector3(x0, 0, z0), new Vector3(x0, deckY, z0), new Vector3(x1, deckY, z0), new Vector3(x1, 0, z0), Vector3.back, Vector2.zero, new Vector2(0, hUv), new Vector2(W / tile, hUv), new Vector2(W / tile, 0));
            deck.Quad(new Vector3(x1, 0, z1), new Vector3(x1, deckY, z1), new Vector3(x0, deckY, z1), new Vector3(x0, 0, z1), Vector3.forward, Vector2.zero, new Vector2(0, hUv), new Vector2(W / tile, hUv), new Vector2(W / tile, 0));
            deck.Quad(new Vector3(x0, 0, z1), new Vector3(x0, deckY, z1), new Vector3(x0, deckY, z0), new Vector3(x0, 0, z0), Vector3.left, Vector2.zero, new Vector2(0, hUv), new Vector2(D / tile, hUv), new Vector2(D / tile, 0));
            deck.Quad(new Vector3(x1, 0, z0), new Vector3(x1, deckY, z0), new Vector3(x1, deckY, z1), new Vector3(x1, 0, z1), Vector3.right, Vector2.zero, new Vector2(0, hUv), new Vector2(D / tile, hUv), new Vector2(D / tile, 0));

            var driveways = allModules != null && allModules.Count > 0 ? StationParkingLot.PlanDriveways(module, allModules) : null;
            if (driveways != null && driveways.Count > 0) {
                double yawRad = (module.Rotation * 90.0 + module.Axis) * Math.PI / 180.0;
                double cosY = Math.Cos(yawRad), sinY = Math.Sin(yawRad);
                double ox = module.HasRailOffset ? module.RailOffsetX : 0.0;
                double oy = module.HasRailOffset ? module.RailOffsetY : 0.0;
                Vector3 ToLocal(double wx, double wy, float y) {
                    double rx = wx - (module.X + 0.5 + ox);
                    double ry = wy - (module.Y + 0.5 + oy);
                    return new Vector3((float)(rx * cosY + ry * sinY), y, (float)(-rx * sinY + ry * cosY));
                }
                float apronY = deckY + 0.0004f;
                var curbBuf = new MeshBuf();
                for (int i = 0; i < driveways.Count; i++) {
                    var dw = driveways[i];
                    var p0 = ToLocal(dw.CornersX[0], dw.CornersY[0], apronY);
                    var p1 = ToLocal(dw.CornersX[1], dw.CornersY[1], apronY);
                    var p2 = ToLocal(dw.CornersX[2], dw.CornersY[2], apronY);
                    var p3 = ToLocal(dw.CornersX[3], dw.CornersY[3], apronY);
                    deck.Quad(p0, p1, p2, p3, Vector3.up,
                        new Vector2((float)(dw.CornersX[0] / tile), (float)(dw.CornersY[0] / tile)),
                        new Vector2((float)(dw.CornersX[1] / tile), (float)(dw.CornersY[1] / tile)),
                        new Vector2((float)(dw.CornersX[2] / tile), (float)(dw.CornersY[2] / tile)),
                        new Vector2((float)(dw.CornersX[3] / tile), (float)(dw.CornersY[3] / tile)));
                    for (int c = 0; c < dw.Curbs.Count; c++) {
                        var curb = dw.Curbs[c];
                        var ca = ToLocal(curb.X0, curb.Y0, 0f);
                        var cb = ToLocal(curb.X1, curb.Y1, 0f);
                        float cdx = cb.x - ca.x, cdz = cb.z - ca.z;
                        float clen = Mathf.Sqrt(cdx * cdx + cdz * cdz);
                        if (clen < 0.2f) continue;
                        float ch = (float)StationRoadDetails.CurbHeight;
                        float cw = (float)StationRoadDetails.CurbWidth;
                        curbBuf.Box((ca.x + cb.x) * 0.5f, ch * 0.5f, (ca.z + cb.z) * 0.5f, clen, ch, cw, Mathf.Atan2(cdz, cdx));
                    }
                }
                if (!curbBuf.Empty) {
                    Material curbMat = overrideGhost ?? MakeMat(shader, Color.white, 0.14f, 0f, StationRoadTextures.CurbGranite, materials);
                    AttachPart(root.transform, curbBuf, curbMat, "parking-lot-driveway-curbs", meshes);
                }
            }
            AttachPart(root.transform, deck, asphaltMat, "parking-lot-asphalt", meshes);

            if (plan.Lines) {
                var white = new MeshBuf();
                float whiteY = deckY + 0.004f;
                for (int i = 0; i < plan.WhiteLines.Count; i++) {
                    var l = plan.WhiteLines[i];
                    white.Ribbon((float)(l.X0 - 0.5), (float)(l.Y0 - 0.5), (float)(l.X1 - 0.5), (float)(l.Y1 - 0.5), whiteY, (float)l.Width, StationRoadTextures.PaintTileMetres);
                }
                for (int i = 0; i < plan.Arrows.Count; i++) {
                    var a = plan.Arrows[i];
                    white.Arrow((float)(a.Cx - 0.5), (float)(a.Cy - 0.5), whiteY + 0.0005f, (float)a.Length, (float)(a.AngleDeg * Math.PI / 180.0));
                }
                AttachPart(root.transform, white, whiteMat, "parking-lot-lines-white", meshes);

                if (plan.YellowLines.Count > 0) {
                    var yellow = new MeshBuf();
                    float yellowY = deckY + 0.0045f;
                    for (int i = 0; i < plan.YellowLines.Count; i++) {
                        var l = plan.YellowLines[i];
                        yellow.Ribbon((float)(l.X0 - 0.5), (float)(l.Y0 - 0.5), (float)(l.X1 - 0.5), (float)(l.Y1 - 0.5), yellowY, (float)l.Width, StationRoadTextures.PaintTileMetres);
                    }
                    AttachPart(root.transform, yellow, yellowMat, "parking-lot-lines-yellow", meshes);
                }

                if (plan.WheelStops.Count > 0) {
                    var stopBlack = new MeshBuf();
                    var stopYellow = new MeshBuf();
                    const float stopH = 0.095f, stopD = 0.14f;
                    const int segs = 5;
                    for (int i = 0; i < plan.WheelStops.Count; i++) {
                        var ws = plan.WheelStops[i];
                        float rad = (float)(ws.AngleDeg * Math.PI / 180.0);
                        float c = Mathf.Cos(rad), s = Mathf.Sin(rad);
                        float segLen = (float)(ws.Length / segs);
                        for (int k = 0; k < segs; k++) {
                            float off = -(float)(ws.Length * 0.5) + (k + 0.5f) * segLen;
                            float sx = (float)(ws.Cx - 0.5) + c * off;
                            float sz = (float)(ws.Cy - 0.5) + s * off;
                            var target = (k & 1) == 0 ? stopBlack : stopYellow;
                            target.Box(sx, deckY + stopH * 0.5f, sz, segLen, stopH, stopD, rad);
                        }
                    }
                    AttachPart(root.transform, stopBlack, blackMat, "parking-lot-wheel-stops-black", meshes);
                    AttachPart(root.transform, stopYellow, yellowMat, "parking-lot-wheel-stops-yellow", meshes);
                }
            }

            return root;
        }

        public static GameObject BuildParkingGate(ModuleFacts module, Transform parent, Shader shader,
            List<Mesh> meshes, List<Material> materials, Material overrideGhost = null, float lift = 0f) {
            var root = new GameObject(module.Id + " parking-gate");
            root.transform.SetParent(parent, false);
            root.transform.SetPositionAndRotation(
                new Vector3(module.X + 0.5f, (float)module.ExactZ + 1f + lift, module.Y + 0.5f) + ModulePlacement.AnchorOffset(module),
                ModulePlacement.Rotation(module));

            int w = StationParkingLot.NormalizeGateWidth(module.Width > 0 ? module.Width : StationParkingLot.DefaultParkingGateWidth);
            bool isOpen = module.Config.Bool("open");

            Material islandMat = overrideGhost ?? MakeMat(shader, Color.white, 0.14f, 0f, StationRoadTextures.CurbGranite, materials);
            Material steelMat = overrideGhost ?? MakeMat(shader, new Color(0xc8 / 255f, 0xce / 255f, 0xd4 / 255f), 0.55f, 0.45f, null, materials);
            Material darkMat = overrideGhost ?? MakeMat(shader, new Color(0x2d / 255f, 0x33 / 255f, 0x3c / 255f), 0.35f, 0.25f, null, materials);
            Material blueMat = overrideGhost ?? MakeMat(shader, new Color(0x1f / 255f, 0x5c / 255f, 0xae / 255f), 0.38f, 0.1f, null, materials);
            Material yellowMat = overrideGhost ?? MakeMat(shader, new Color(0xe6 / 255f, 0xb4 / 255f, 0x29 / 255f), 0.28f, 0f, null, materials);
            Material blackMat = overrideGhost ?? MakeMat(shader, new Color(0x1c / 255f, 0x20 / 255f, 0x26 / 255f), 0.25f, 0f, null, materials);
            Material redMat = overrideGhost ?? MakeMat(shader, new Color(0xd6 / 255f, 0x28 / 255f, 0x28 / 255f), 0.32f, 0f, null, materials);
            Material whiteMat = overrideGhost ?? MakeMat(shader, new Color(0xf4 / 255f, 0xf6 / 255f, 0xf8 / 255f), 0.28f, 0f, null, materials);
            Material ledMat = overrideGhost ?? (isOpen
                ? MakeMat(shader, new Color(0x2e / 255f, 0xc8 / 255f, 0x66 / 255f), 0.5f, 0f, null, materials)
                : redMat);

            var island = new MeshBuf();
            var steel = new MeshBuf();
            var dark = new MeshBuf();
            var blue = new MeshBuf();
            var yellow = new MeshBuf();
            var black = new MeshBuf();
            var red = new MeshBuf();
            var white = new MeshBuf();
            var led = new MeshBuf();

            void AddIsland(float cx, float sx, float sz, float sy) {
                island.Box(cx, sy * 0.5f, 0f, sx, sy, sz);
                int stripes = Math.Max(3, Mathf.RoundToInt(sx / 0.16f));
                float sw = sx / stripes;
                for (int i = 0; i < stripes; i++) {
                    float x = cx - sx * 0.5f + (i + 0.5f) * sw;
                    var tgt = (i & 1) == 0 ? yellow : black;
                    tgt.Box(x, sy * 0.5f, -sz * 0.5f - 0.008f, sw, sy * 0.72f, 0.016f);
                    tgt.Box(x, sy * 0.5f, sz * 0.5f + 0.008f, sw, sy * 0.72f, 0.016f);
                }
            }

            void AddBarrier(float cabX, float baseY, int dirX, float boomLen, float restX) {
                const float cabW = 0.34f, cabD = 0.30f, cabH = 1.04f;
                steel.Box(cabX, baseY + cabH * 0.5f, 0f, cabW, cabH, cabD);
                dark.Box(cabX, baseY + 0.04f, 0f, cabW + 0.04f, 0.08f, cabD + 0.04f);
                blue.Box(cabX, baseY + cabH + 0.035f, 0f, cabW + 0.02f, 0.07f, cabD + 0.02f);
                led.Box(cabX, baseY + cabH + 0.08f, 0f, cabW * 0.72f, 0.025f, cabD * 0.78f);

                float pivotX = cabX + dirX * (cabW * 0.5f + 0.03f);
                float pivotY = baseY + 0.84f;
                float pitch = isOpen ? dirX * (82f * Mathf.Deg2Rad) : 0f;
                float cp = Mathf.Cos(pitch), sp = Mathf.Sin(pitch);
                const float boomH = 0.085f, boomT = 0.045f;
                const int segs = 8;
                float segLen = boomLen / segs;
                for (int i = 0; i < segs; i++) {
                    float along = dirX * ((i + 0.5f) * segLen);
                    float bx = pivotX + along * cp;
                    float by = pivotY + along * sp;
                    ((i & 1) == 0 ? red : white).Box(bx, by, 0f, segLen, boomH, boomT, 0f, pitch);
                }

                float restH = baseY + 0.79f;
                dark.Box(restX, restH * 0.5f, 0f, 0.055f, restH, 0.055f);
                dark.Box(restX, 0.02f, 0f, 0.16f, 0.04f, 0.16f);
                yellow.Box(restX, restH + 0.01f, 0f, 0.07f, 0.025f, 0.12f);
            }

            void AddLpr(float cx, float cz, float baseY, int faceDirZ) {
                const float colH = 1.38f;
                dark.Box(cx, baseY + colH * 0.5f, cz, 0.22f, colH, 0.16f);
                blue.Box(cx, baseY + colH + 0.02f, cz, 0.24f, 0.04f, 0.18f);
                black.Box(cx, baseY + 0.98f, cz + faceDirZ * 0.085f, 0.17f, 0.34f, 0.012f);
                led.Box(cx, baseY + 1.07f, cz + faceDirZ * 0.09f, 0.14f, 0.055f, 0.008f);
                black.Box(cx, baseY + 1.24f, cz + faceDirZ * 0.10f, 0.10f, 0.08f, 0.06f);
            }

            if (w == 6) {
                const float islandY = 0.11f;
                AddIsland(2.5f, 0.86f, 0.62f, islandY);
                AddBarrier(2.28f, islandY, -1, 2.44f, -0.34f);
                AddBarrier(2.72f, islandY, 1, 2.44f, 5.34f);
                AddLpr(2.26f, -0.22f, islandY, -1);
                AddLpr(2.74f, 0.22f, islandY, 1);
            } else if (w == 3) {
                const float islandY = 0.08f;
                AddIsland(-0.22f, 0.50f, 0.44f, islandY);
                AddBarrier(-0.22f, islandY, 1, 2.38f, 2.36f);
                AddLpr(-0.22f, -0.24f, islandY, -1);
            } else {
                const float islandY = 0.11f;
                AddIsland(-0.08f, 0.78f, 0.54f, islandY);
                AddBarrier(-0.06f, islandY, 1, 3.16f, 3.30f);
                AddLpr(-0.06f, -0.26f, islandY, -1);
            }

            AttachPart(root.transform, island, islandMat, "parking-gate-island", meshes);
            AttachPart(root.transform, steel, steelMat, "parking-gate-cabinet", meshes);
            AttachPart(root.transform, dark, darkMat, "parking-gate-dark", meshes);
            AttachPart(root.transform, blue, blueMat, "parking-gate-accent", meshes);
            AttachPart(root.transform, yellow, yellowMat, "parking-gate-yellow", meshes);
            AttachPart(root.transform, black, blackMat, "parking-gate-black", meshes);
            AttachPart(root.transform, red, redMat, "parking-gate-red", meshes);
            AttachPart(root.transform, white, whiteMat, "parking-gate-white", meshes);
            AttachPart(root.transform, led, ledMat, "parking-gate-led", meshes);
            return root;
        }
    }
}

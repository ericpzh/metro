using System;
using System.Collections.Generic;
using Metro.Build;
using Metro.View;
using UnityEngine;

namespace Metro.App.Views {
    /// <summary>
    /// Procedural 3D GPU-instanced grass blade and wildflower meshes for Unity lawn tiles
    /// (<c>Resources/StationGrass.shader</c>).
    ///
    /// Builds two deterministic detail tiers per <see cref="StationSurfaceRules"/> lawn variant:
    /// <list type="bullet">
    ///   <item><b>Close LOD</b> (0–22 m on High): folded, curved blades and 3D flowers.</item>
    ///   <item><b>Mid LOD</b> (22–52 m on High, 0–36 m on Balanced): lightweight 1-segment tapered
    ///         blades (3 verts / 1 tri) that fade smoothly into the matching slab underneath.</item>
    /// </list>
    /// All geometry stays strictly inside the 1 × 1 m tile footprint (<c>[-0.5, 0.5]</c>), respects
    /// <c>stepping-stone</c> granite flagstones and <c>grass-paver</c> concrete lattice pockets with
    /// zero stone/rib clipping, and sits directly on top of either the 10 cm raised slab or the 4 mm
    /// flush slab at full natural blade height.
    /// </summary>
    public static class StationLawnGrass {
        public const string ShaderName = "Metro/Station Grass";
        public const string ShaderResource = "StationGrass";

        public const float CloseLodDistance = 22f;
        public const float HighMaxDrawDistance = 52f;
        public const float HighFadeStartDistance = 36f;
        public const float BalancedMaxDrawDistance = 36f;
        public const float BalancedFadeStartDistance = 24f;
        public const float MaxRenderedHeight = 0.20f;

        // The shader bends tips by up to 8 mm in world space. Keep the mesh inside
        // the tile and any hardscape by that much before the wind is applied.
        const float WindClearance = 0.008f;
        static readonly Vector2 TileMin = new Vector2(-0.5f + WindClearance, -0.5f + WindClearance);
        static readonly Vector2 TileMax = -TileMin;

        /// <summary>Exact stepping-stone exclusion boxes in Unity local XZ (matching OutdoorSurfaceModel.ts).</summary>
        public const float StoneClearance = 0.022f;

        /// <summary>Half-width of each grass pocket inside the 3 × 3 grass-paver grid.</summary>
        public const float GrassPaverPocketHalf = 0.112f;

        static readonly float[] GrassPaverCentres = { -1f / 3f, 0f, 1f / 3f };

        static readonly Dictionary<string, Mesh> MeshCache =
            new Dictionary<string, Mesh>(StringComparer.Ordinal);
        static ModelDetailTier cachedTier = ModelDetailTier.High;

        static Shader cachedShader;
        static Material sharedMaterial;

        public static Shader FindShader() {
            if (cachedShader != null) return cachedShader;
            cachedShader = Resources.Load<Shader>(ShaderResource) ?? Shader.Find(ShaderName);
            return cachedShader;
        }

        public static Material SharedMaterial() {
            if (sharedMaterial != null) return sharedMaterial;
            var shader = FindShader();
            if (shader == null || !shader.isSupported) return null;
            sharedMaterial = new Material(shader) {
                name = "station-grass-3d",
                enableInstancing = true,
            };
            return sharedMaterial;
        }

        public static void ClearCache() {
            foreach (var mesh in MeshCache.Values) {
                if (mesh == null) continue;
                if (Application.isPlaying) UnityEngine.Object.Destroy(mesh);
                else UnityEngine.Object.DestroyImmediate(mesh);
            }
            MeshCache.Clear();
        }

        public static Mesh GetMesh(string rawVariant, ModelDetailTier? tier = null) {
            var resolved = tier ?? ModelDetailTiers.Active;
            if (resolved == ModelDetailTier.Low) return null;
            if (cachedTier != resolved) {
                ClearCache();
                cachedTier = resolved;
            }
            var variant = StationSurfaceRules.NormalizeLawnVariant(rawVariant);
            var key = variant.Length > 0 ? variant : "standard";
            if (MeshCache.TryGetValue(key, out var cached) && cached != null) return cached;
            var built = BuildTileMesh(key, highDetail: ModelDetailTiers.IsHigh(resolved));
            MeshCache[key] = built;
            return built;
        }

        public static (Mesh Close, Mesh Mid) GetMeshes(string rawVariant) {
            var mesh = GetMesh(rawVariant);
            return (mesh, null);
        }

        /// <summary>
        /// Build a clipped 3D grass mesh for a patched lawn tile, keeping only triangles whose
        /// centroid lies strictly inside <paramref name="patches"/> (in tile-local XZ coordinates).
        /// Returns null on Low detail or if no blades fit inside the clipped footprint.
        /// </summary>
        public static Mesh BuildClippedMesh(string rawVariant, double[][] patches, ModelDetailTier? tier = null) {
            if (patches == null || patches.Length == 0) return null;
            var source = GetMesh(rawVariant, tier);
            if (source == null) return null;
            var polys = new List<Metro.Sim.PlanPoint[]>(patches.Length);
            double minX = double.PositiveInfinity, maxX = double.NegativeInfinity;
            double minY = double.PositiveInfinity, maxY = double.NegativeInfinity;
            for (int p = 0; p < patches.Length; p++) {
                var path = patches[p];
                if (path == null || path.Length < 6) continue;
                int n = path.Length / 2;
                var poly = new Metro.Sim.PlanPoint[n];
                for (int i = 0; i < n; i++) {
                    double x = path[i * 2], y = path[i * 2 + 1];
                    poly[i] = new Metro.Sim.PlanPoint(x, y);
                    if (x < minX) minX = x;
                    if (x > maxX) maxX = x;
                    if (y < minY) minY = y;
                    if (y > maxY) maxY = y;
                }
                polys.Add(poly);
            }
            if (polys.Count == 0) return null;

            bool Inside(double x, double y) {
                for (int p = 0; p < polys.Count; p++) {
                    if (Metro.Sim.StationBlockPlans.PointInPolygon(x, y, polys[p], -0.015)) return true;
                }
                return false;
            }

            var srcVerts = source.vertices;
            var srcNorms = source.normals;
            var srcCols = source.colors;
            var srcUvs = source.uv;
            var srcTris = source.triangles;
            int tx0 = Mathf.FloorToInt((float)minX + 0.5f - 1e-5f);
            int tx1 = Mathf.FloorToInt((float)maxX + 0.5f - 1e-5f);
            int ty0 = Mathf.FloorToInt((float)minY + 0.5f - 1e-5f);
            int ty1 = Mathf.FloorToInt((float)maxY + 0.5f - 1e-5f);

            var outVerts = new List<Vector3>();
            var outNorms = new List<Vector3>();
            var outCols = new List<Color>();
            var outUvs = new List<Vector2>();
            var outTris = new List<int>();
            bool hasNorms = srcNorms != null && srcNorms.Length == srcVerts.Length;
            bool hasCols = srcCols != null && srcCols.Length == srcVerts.Length;
            bool hasUvs = srcUvs != null && srcUvs.Length == srcVerts.Length;

            for (int tx = tx0; tx <= tx1; tx++) {
                for (int ty = ty0; ty <= ty1; ty++) {
                    var offset = new Vector3(tx, 0f, ty);
                    for (int t = 0; t + 2 < srcTris.Length; t += 3) {
                        int i0 = srcTris[t], i1 = srcTris[t + 1], i2 = srcTris[t + 2];
                        var v0 = srcVerts[i0] + offset;
                        var v1 = srcVerts[i1] + offset;
                        var v2 = srcVerts[i2] + offset;
                        double cx = (v0.x + v1.x + v2.x) / 3.0;
                        double cz = (v0.z + v1.z + v2.z) / 3.0;
                        if (!Inside(cx, cz)) continue;
                        int b = outVerts.Count;
                        outVerts.Add(v0); outVerts.Add(v1); outVerts.Add(v2);
                        if (hasNorms) { outNorms.Add(srcNorms[i0]); outNorms.Add(srcNorms[i1]); outNorms.Add(srcNorms[i2]); }
                        if (hasCols) { outCols.Add(srcCols[i0]); outCols.Add(srcCols[i1]); outCols.Add(srcCols[i2]); }
                        if (hasUvs) { outUvs.Add(srcUvs[i0]); outUvs.Add(srcUvs[i1]); outUvs.Add(srcUvs[i2]); }
                        outTris.Add(b); outTris.Add(b + 1); outTris.Add(b + 2);
                    }
                }
            }
            if (outTris.Count == 0) return null;
            var mesh = new Mesh { name = source.name + "-clipped" };
            if (outVerts.Count > 65535) mesh.indexFormat = UnityEngine.Rendering.IndexFormat.UInt32;
            mesh.SetVertices(outVerts);
            if (hasNorms) mesh.SetNormals(outNorms);
            if (hasCols) mesh.SetColors(outCols);
            if (hasUvs) mesh.SetUVs(0, outUvs);
            mesh.SetTriangles(outTris, 0);
            mesh.RecalculateBounds();
            return mesh;
        }

        /// <summary>True when local Unity (x, z) lies inside either granite stepping stone (plus margin).</summary>
        public static bool IsInsideSteppingStone(float x, float z, float margin = StoneClearance) {
            // Matches OutdoorSurfaceModel.ts:
            //   Stone 1: x in [-0.42, 0.02], y(z) in [-0.38, -0.06]
            //   Stone 2: x in [-0.02, 0.42], y(z) in [ 0.06,  0.38]
            bool stone1 = x >= -0.42f - margin && x <= 0.02f + margin &&
                          z >= -0.38f - margin && z <= -0.06f + margin;
            bool stone2 = x >= -0.02f - margin && x <= 0.42f + margin &&
                          z >= 0.06f - margin && z <= 0.38f + margin;
            return stone1 || stone2;
        }

        /// <summary>True when local Unity (x, z) lies strictly inside one of the 9 grass-paver pockets.</summary>
        public static bool IsInsideGrassPaverPocket(float x, float z, float halfExtent = GrassPaverPocketHalf) {
            for (int r = 0; r < 3; r++) {
                if (Mathf.Abs(z - GrassPaverCentres[r]) > halfExtent) continue;
                for (int c = 0; c < 3; c++) {
                    if (Mathf.Abs(x - GrassPaverCentres[c]) <= halfExtent) return true;
                }
            }
            return false;
        }

        /// <summary>World-space Y elevation where 3D grass blades root for a lawn tile (embedded 2 mm into turf top).</summary>
        public static float GrassRootOffsetY(bool flat, string rawVariant = "") {
            if (flat) return (float)StationFootprints.OutdoorSurfaceFlatHeight - 0.002f;
            float top = (float)StationFootprints.OutdoorSurfaceHeight;
            var variant = StationSurfaceRules.NormalizeLawnVariant(rawVariant);
            float recess = variant switch {
                "stepping-stone" => 0.010f,
                "grass-paver" => 0.008f,
                "meadow" => 0.006f,
                "clover" => 0.005f,
                _ => 0f,
            };
            return top - recess - 0.002f;
        }

        /// <summary>Dispose cached procedural meshes and shared material (used by test teardown/domain cleanup).</summary>
        public static void DisposeShared() {
            ClearCache();
            DestroyObject(sharedMaterial);
            sharedMaterial = null;
            cachedShader = null;
        }

        static void DestroyObject(UnityEngine.Object obj) {
            if (!obj) return;
            if (Application.isPlaying) UnityEngine.Object.Destroy(obj);
            else UnityEngine.Object.DestroyImmediate(obj);
        }

        struct Rng {
            uint state;
            public Rng(uint seed) { state = seed == 0 ? 0x9e3779b9u : seed; }
            public uint NextU32() {
                uint x = state;
                x ^= x << 13;
                x ^= x >> 17;
                x ^= x << 5;
                state = x;
                return x;
            }
            public float Next01() => (NextU32() & 0x00FFFFFFu) / 16777216f;
            public float Range(float min, float max) => min + (max - min) * Next01();
        }

        sealed class MeshBuilder {
            public readonly List<Vector3> Positions = new List<Vector3>(512);
            public readonly List<Vector3> Normals = new List<Vector3>(512);
            public readonly List<Vector3> Uvs = new List<Vector3>(512);
            public readonly List<Vector2> RootXzs = new List<Vector2>(512);
            public readonly List<Color> Colors = new List<Color>(512);
            public readonly List<int> Indices = new List<int>(768);

            void AddVertex(Vector2 xz, float y, Vector3 normal, Vector3 uv, Vector2 root, Color color) {
                Positions.Add(new Vector3(xz.x, y, xz.y));
                Normals.Add(normal);
                Uvs.Add(uv);
                RootXzs.Add(root);
                Colors.Add(color);
            }

            void AddTriangle(int a, int b, int c) {
                Indices.Add(a);
                Indices.Add(b);
                Indices.Add(c);
            }

            public void AddBlade(
                Vector2 root, float yaw, float width, float height, float lean, float phase,
                Color rootColor, Color tipColor, bool folded, Vector2 min, Vector2 max) {
                var side = new Vector2(Mathf.Cos(yaw), Mathf.Sin(yaw));
                var bend = new Vector2(-side.y, side.x);
                var across = new Vector3(side.x, 0f, side.y);
                var normal = new Vector3(bend.x * 0.68f, 0.74f, bend.y * 0.68f).normalized;
                int baseIndex = Positions.Count;

                void BladeVertex(Vector2 xz, float acrossBlade, float alongBlade, Vector3 n, Color color) {
                    xz = Vector2.Max(min, Vector2.Min(max, xz));
                    AddVertex(xz, height * alongBlade, n, new Vector3(acrossBlade, alongBlade, phase), root, color);
                }

                void BladeRow(float alongBlade, float bendAmount, float halfWidth, Color color) {
                    var center = root + bend * bendAmount;
                    var foldNormal = across * (folded ? 0.42f : 0f);
                    BladeVertex(center - side * halfWidth, 0f, alongBlade, (normal - foldNormal).normalized, color);
                    if (folded) BladeVertex(center - bend * (halfWidth * 0.40f), 0.5f, alongBlade, normal, color);
                    BladeVertex(center + side * halfWidth, 1f, alongBlade, (normal + foldNormal).normalized, color);
                }

                BladeRow(0f, 0f, width * 0.43f, rootColor);
                if (folded) {
                    BladeRow(0.52f, lean * 0.27f, width * 0.50f, Color.Lerp(rootColor, tipColor, 0.63f));
                    AddTriangle(baseIndex, baseIndex + 3, baseIndex + 1);
                    AddTriangle(baseIndex + 1, baseIndex + 3, baseIndex + 4);
                    AddTriangle(baseIndex + 1, baseIndex + 4, baseIndex + 2);
                    AddTriangle(baseIndex + 2, baseIndex + 4, baseIndex + 5);
                    AddTriangle(baseIndex + 3, baseIndex + 6, baseIndex + 4);
                    AddTriangle(baseIndex + 4, baseIndex + 6, baseIndex + 5);
                } else {
                    AddTriangle(baseIndex, baseIndex + 2, baseIndex + 1);
                }
                BladeVertex(root + bend * lean, 0.5f, 1f, normal, tipColor);
            }

            public void AddFlower(
                float rx, float rz,
                float stemHeight,
                float radius,
                float yawRad,
                float phase,
                Color stemColor,
                Color petalColor,
                Color centerColor,
                bool includeStem) {
                rx = Mathf.Clamp(rx, -0.46f, 0.46f);
                rz = Mathf.Clamp(rz, -0.46f, 0.46f);
                var rootXz = new Vector2(rx, rz);
                if (includeStem) {
                    AddBlade(rootXz, yawRad, 0.008f, stemHeight, 0.014f, phase, stemColor, stemColor * 1.15f,
                        false, TileMin, TileMax);
                }
                float bx = -Mathf.Sin(yawRad);
                float bz = Mathf.Cos(yawRad);
                float flowerLimit = TileMax.x - radius;
                float cx = Mathf.Clamp(rx + bx * 0.014f, -flowerLimit, flowerLimit);
                float cz = Mathf.Clamp(rz + bz * 0.014f, -flowerLimit, flowerLimit);
                float cy = stemHeight + 0.002f;

                // Alpha = 1.0 marks wildflower petals so the shader preserves their vivid floral hue.
                var petalCol = new Color(petalColor.r, petalColor.g, petalColor.b, 1f);
                var centerCol = new Color(centerColor.r, centerColor.g, centerColor.b, 1f);
                var up = Vector3.up;

                int centerIdx = Positions.Count;
                Positions.Add(new Vector3(cx, cy + radius * 0.16f, cz));
                Normals.Add(up);
                Uvs.Add(new Vector3(0.5f, 1f, phase));
                RootXzs.Add(rootXz);
                Colors.Add(centerCol);

                const int petals = 4;
                for (int p = 0; p < petals; p++) {
                    float a = yawRad + p * (Mathf.PI * 2f / petals);
                    float aL = a - 0.52f;
                    float aR = a + 0.52f;
                    float ca = Mathf.Cos(a), sa = Mathf.Sin(a);
                    int i0 = Positions.Count;
                    Positions.Add(new Vector3(cx + Mathf.Cos(aL) * (radius * 0.48f), cy, cz + Mathf.Sin(aL) * (radius * 0.48f)));
                    Positions.Add(new Vector3(cx + ca * radius, cy + radius * 0.08f, cz + sa * radius));
                    Positions.Add(new Vector3(cx + Mathf.Cos(aR) * (radius * 0.48f), cy, cz + Mathf.Sin(aR) * (radius * 0.48f)));
                    for (int k = 0; k < 3; k++) {
                        Normals.Add(up);
                        Uvs.Add(new Vector3(0.5f, 1f, phase));
                        RootXzs.Add(rootXz);
                        Colors.Add(petalCol);
                    }
                    Indices.Add(centerIdx); Indices.Add(i0 + 0); Indices.Add(i0 + 1);
                    Indices.Add(centerIdx); Indices.Add(i0 + 1); Indices.Add(i0 + 2);
                }
            }

            public Mesh Build(string name) {
                var mesh = new Mesh { name = name };
                mesh.SetVertices(Positions);
                mesh.SetNormals(Normals);
                mesh.SetUVs(0, Uvs);
                mesh.SetUVs(1, RootXzs);
                mesh.SetColors(Colors);
                mesh.SetTriangles(Indices, 0, calculateBounds: true);
                return mesh;
            }
        }

        static Color Hex(int rgb, float alpha = 0f) {
            var srgb = new Color(((rgb >> 16) & 0xFF) / 255f, ((rgb >> 8) & 0xFF) / 255f, (rgb & 0xFF) / 255f, alpha);
            var c = QualitySettings.activeColorSpace == ColorSpace.Linear ? srgb.linear : srgb;
            return new Color(c.r, c.g, c.b, alpha);
        }

        static Mesh BuildTileMesh(string variant, bool highDetail) {
            var b = new MeshBuilder();
            uint seed = highDetail ? 0x47524052u : 0x47524351u;
            foreach (char ch in variant) seed = unchecked((seed ^ ch) * 16777619u);
            var rng = new Rng(seed);

            if (variant == "grass-paver") {
                // Distribute grass across the pocket rather than leaving a tuft in its centre.
                int gridSize = highDetail ? 5 : 3;
                const float plantedHalfWidth = 0.106f;
                var pocketLimit = Vector2.one * GrassPaverPocketHalf;
                for (int r = 0; r < 3; r++) {
                    for (int c = 0; c < 3; c++) {
                        var center = new Vector2(GrassPaverCentres[c], GrassPaverCentres[r]);
                        var min = center - pocketLimit;
                        var max = center + pocketLimit;
                        for (int y = 0; y < gridSize; y++) {
                            for (int x = 0; x < gridSize; x++) {
                                var root = center + Vector2.one * -plantedHalfWidth +
                                    new Vector2(x + rng.Range(0.18f, 0.82f), y + rng.Range(0.18f, 0.82f)) *
                                    (2f * plantedHalfWidth / gridSize);
                                float yaw = rng.Range(0f, Mathf.PI * 2f);
                                float height = rng.Range(0.026f, 0.068f);
                                float width = highDetail ? rng.Range(0.011f, 0.019f) : rng.Range(0.020f, 0.029f);
                                float lean = rng.Range(0.013f, 0.032f);
                                var rootCol = Color.Lerp(Hex(0x466b28), Hex(0x527830), rng.Next01());
                                var tipCol = Color.Lerp(Hex(0x6e9d44), Hex(0x82b253), rng.Next01());
                                b.AddBlade(root, yaw, width, height, lean, rng.Next01(), rootCol, tipCol, highDetail, min, max);
                            }
                        }
                    }
                }
                return b.Build("lawn-grass-" + variant + (highDetail ? "-close" : "-mid"));
            }

            // Scatter the short blades around each taller blade to fill the gaps between tufts.
            int grid = highDetail ? 11 : 10;
            int bladesPerCluster = highDetail ? 3 : 1;
            float cell = 1f / grid;
            for (int gy = 0; gy < grid; gy++) {
                for (int gx = 0; gx < grid; gx++) {
                    float cx = -0.5f + (gx + rng.Range(0.14f, 0.86f)) * cell;
                    float cz = -0.5f + (gy + rng.Range(0.14f, 0.86f)) * cell;
                    float tuftYaw = rng.Range(0f, Mathf.PI * 2f);
                    float tuftPhase = rng.Next01();

                    for (int k = 0; k < bladesPerCluster; k++) {
                        float rx = cx;
                        float rz = cz;
                        if (bladesPerCluster > 1) {
                            float offAngle = tuftYaw + k * (Mathf.PI * 2f / bladesPerCluster) + rng.Range(-0.45f, 0.45f);
                            float offDist = k == 0 ? rng.Range(0.002f, 0.009f) : rng.Range(0.019f, 0.039f);
                            rx += Mathf.Cos(offAngle) * offDist;
                            rz += Mathf.Sin(offAngle) * offDist;
                        }

                        float yaw = bladesPerCluster > 1
                            ? tuftYaw + k * (Mathf.PI * 2f / bladesPerCluster) + rng.Range(-0.55f, 0.55f)
                            : rng.Range(0f, Mathf.PI * 2f);
                        float phase = (tuftPhase + rng.Range(-0.08f, 0.08f) + 1f) % 1f;
                        float sizeScale = bladesPerCluster > 1
                            ? (k == 0 ? rng.Range(0.95f, 1.10f) : rng.Range(0.48f, 0.86f))
                            : 1f;
                        float width = highDetail ? rng.Range(0.012f, 0.023f) : rng.Range(0.023f, 0.035f);
                        float height;
                        float lean;
                        Color rootCol;
                        Color tipCol;

                        switch (variant) {
                            case "striped": {
                                bool lightBand = rz < 0f;
                                height = rng.Range(0.045f, 0.069f) * sizeScale;
                                lean = rng.Range(0.022f, 0.038f) * sizeScale;
                                // Alternating mower passes lean opposite directions along Z with slight tuft splay.
                                yaw = lightBand
                                    ? rng.Range(-0.55f, 0.55f)
                                    : Mathf.PI + rng.Range(-0.55f, 0.55f);
                                rootCol = lightBand
                                    ? Color.Lerp(Hex(0x598632), Hex(0x649138), rng.Next01())
                                    : Color.Lerp(Hex(0x366222), Hex(0x3e6b28), rng.Next01());
                                tipCol = lightBand
                                    ? Color.Lerp(Hex(0x86ba4e), Hex(0x96c85c), rng.Next01())
                                    : Color.Lerp(Hex(0x578e3c), Hex(0x629944), rng.Next01());
                                break;
                            }
                            case "clover": {
                                height = rng.Range(0.049f, 0.088f) * sizeScale;
                                width *= 1.15f;
                                lean = rng.Range(0.024f, 0.048f) * sizeScale;
                                rootCol = Color.Lerp(Hex(0x275023), Hex(0x305d2a), rng.Next01());
                                tipCol = Color.Lerp(Hex(0x498440), Hex(0x5a974e), rng.Next01());
                                break;
                            }
                            case "meadow": {
                                height = rng.Range(0.088f, 0.148f) * sizeScale;
                                lean = rng.Range(0.034f, 0.068f) * sizeScale;
                                rootCol = Color.Lerp(Hex(0x426c29), Hex(0x4e7930), rng.Next01());
                                tipCol = Color.Lerp(Hex(0x75a646), Hex(0x8bb956), rng.Next01());
                                break;
                            }
                            case "dry": {
                                height = rng.Range(0.072f, 0.116f) * sizeScale;
                                lean = rng.Range(0.032f, 0.062f) * sizeScale;
                                rootCol = Color.Lerp(Hex(0x6d6934), Hex(0x7b7439), rng.Next01());
                                tipCol = Color.Lerp(Hex(0xb4a954), Hex(0xc8b962), rng.Next01());
                                break;
                            }
                            case "stepping-stone": {
                                height = rng.Range(0.060f, 0.092f) * sizeScale;
                                lean = rng.Range(0.018f, 0.036f) * sizeScale;
                                rootCol = Color.Lerp(Hex(0x4b702c), Hex(0x557b33), rng.Next01());
                                tipCol = Color.Lerp(Hex(0x73a148), Hex(0x85b256), rng.Next01());
                                break;
                            }
                            default: {
                                // Classic park lawn (`standard`)
                                height = rng.Range(0.051f, 0.085f) * sizeScale;
                                lean = rng.Range(0.024f, 0.048f) * sizeScale;
                                rootCol = Color.Lerp(Hex(0x4d712e), Hex(0x587c35), rng.Next01());
                                tipCol = Color.Lerp(Hex(0x79a74b), Hex(0x8bb659), rng.Next01());
                                break;
                            }
                        }

                        var rootInset = Vector2.one * (width * 0.5f);
                        var root = Vector2.Max(TileMin + rootInset, Vector2.Min(TileMax - rootInset, new Vector2(rx, rz)));
                        float reach = Mathf.Max(lean, width * 0.55f) + WindClearance;
                        if (variant == "stepping-stone" && IsInsideSteppingStone(root.x, root.y, reach)) continue;
                        b.AddBlade(root, yaw, width, height, lean, phase, rootCol, tipCol, highDetail, TileMin, TileMax);
                    }
                }
            }

            if (variant == "meadow") {
                // Match the wildflower coordinates in OutdoorSurfaceModel.ts (document y -> Unity z).
                (float x, float z, int petal, int center, float h)[] flowers = {
                    (-0.31f, -0.26f, 0xf6d34a, 0xd88c1e, 0.145f),
                    (-0.08f, -0.34f, 0xf7f5eb, 0xf0c438, 0.128f),
                    ( 0.24f, -0.21f, 0xec99b6, 0xf5dc76, 0.152f),
                    (-0.25f,  0.07f, 0xf7f5eb, 0xf0c438, 0.132f),
                    ( 0.05f,  0.02f, 0xf4ca3e, 0xd4851c, 0.158f),
                    ( 0.33f,  0.12f, 0xf7f5eb, 0xf0c438, 0.126f),
                    (-0.14f,  0.32f, 0xe892b0, 0xf5dc76, 0.144f),
                    ( 0.21f,  0.34f, 0xf6d34a, 0xd88c1e, 0.138f),
                };
                int count = highDetail ? flowers.Length : 4;
                for (int i = 0; i < count; i++) {
                    var f = flowers[highDetail ? i : i * 2];
                    b.AddFlower(
                        f.x, f.z,
                        f.h,
                        highDetail ? 0.036f : 0.044f,
                        rng.Range(0f, Mathf.PI * 2f),
                        rng.Next01(),
                        Hex(0x4b7a30),
                        Hex(f.petal, 1f),
                        Hex(f.center, 1f),
                        includeStem: highDetail);
                }
            } else if (variant == "clover" && highDetail) {
                (float x, float z)[] blooms = {
                    (-0.26f, -0.18f),
                    ( 0.19f, -0.29f),
                    (-0.12f,  0.24f),
                    ( 0.28f,  0.17f),
                };
                for (int i = 0; i < blooms.Length; i++) {
                    b.AddFlower(
                        blooms[i].x, blooms[i].z,
                        rng.Range(0.064f, 0.082f),
                        0.026f,
                        rng.Range(0f, Mathf.PI * 2f),
                        rng.Next01(),
                        Hex(0x366b2f),
                        Hex(0xeaf2e3, 1f),
                        Hex(0xd6e4c8, 1f),
                        includeStem: true);
                }
            }

            return b.Build("lawn-grass-" + variant + (highDetail ? "-close" : "-mid"));
        }
    }
}

using System;
using System.Collections.Generic;
using Metro.Build;
using UnityEngine;

namespace Metro.View {
    public enum StaffUniformCut {
        Shirt = 0,
        Vest = 1,
        Blazer = 2,
        DoubleBreasted = 3,
        Apron = 4,
        StripedApron = 5,
        HighVisibility = 6,
        TwoTone = 7,
    }

    public enum StaffUniformMark {
        None = 0,
        Tie = 1,
        Scarf = 2,
        Epaulettes = 3,
        Badge = 4,
        Armband = 5,
        CuffBands = 6,
        Harness = 7,
        Reflective = 8,
        CollarAndCuffs = 9,
        ChestStripe = 10,
        Piping = 11,
        Lanyard = 12,
        Gloves = 13,
        StripedTie = 14,
        SleeveBadge = 15,
    }

    public enum StaffUniformHat {
        None = 0,
        Peaked = 1,
        Cap = 2,
        HardHat = 3,
        Visor = 4,
    }

    public readonly struct StaffUniformSpec {
        public readonly int Shirt;
        public readonly int Trousers;
        public readonly int Accent;
        public readonly int Trim;
        public readonly StaffUniformCut Cut;
        public readonly StaffUniformMark Mark;
        public readonly StaffUniformMark Extra;
        public readonly StaffUniformHat Hat;
        public readonly int HatColor;

        public StaffUniformSpec(
            int shirt,
            int trousers,
            int accent,
            int? trim = null,
            StaffUniformCut cut = StaffUniformCut.Shirt,
            StaffUniformMark mark = StaffUniformMark.None,
            StaffUniformMark extra = StaffUniformMark.None,
            StaffUniformHat hat = StaffUniformHat.None,
            int hatColor = 0x2d2c2b) {
            Shirt = shirt;
            Trousers = trousers;
            Accent = accent;
            Trim = trim ?? accent;
            Cut = cut;
            Mark = mark;
            Extra = extra;
            Hat = hat;
            HatColor = hatColor;
        }
    }

    /// <summary>
    /// Port of <c>game/src/render/staffUniformCatalogue.ts</c> + <c>staffUniforms.ts</c>:
    /// twelve-city staff uniform colour/style catalogue, material binder, and bind-attribute
    /// mesh builder for the shared <c>soft-male-commuter-none</c> uniform rig.
    /// </summary>
    public static class StationStaffUniforms {
        public const string ShaderName = "Metro/Station Staff Uniform";
        public const string BaseRecipeId = "soft-male-commuter-none";

        static readonly int ShirtProp = Shader.PropertyToID("_StaffShirt");
        static readonly int TrousersProp = Shader.PropertyToID("_StaffTrousers");
        static readonly int AccentProp = Shader.PropertyToID("_StaffAccent");
        static readonly int TrimProp = Shader.PropertyToID("_StaffTrim");
        static readonly int HatProp = Shader.PropertyToID("_StaffHat");
        static readonly int StyleProp = Shader.PropertyToID("_StaffStyle");

        static readonly Dictionary<string, StaffUniformSpec[]> Table = BuildTable();

        public static string NormalizeCity(string city) {
            if (string.IsNullOrEmpty(city)) return "guangzhou";
            string lower = city.Trim().ToLowerInvariant();
            return Table.ContainsKey(lower) ? lower : "guangzhou";
        }

        public static StaffUniformSpec For(string city, StaffRole role) {
            var row = Table[NormalizeCity(city)];
            int idx = (int)role;
            if (idx < 0 || idx >= row.Length) idx = 0;
            return row[idx];
        }

        public static Color HexColor(int rgb) {
            float r = ((rgb >> 16) & 0xFF) / 255f;
            float g = ((rgb >> 8) & 0xFF) / 255f;
            float b = (rgb & 0xFF) / 255f;
            return new Color(r, g, b, 1f);
        }

        public static void ApplyToMaterial(Material material, string city, StaffRole role) {
            if (material == null) return;
            var spec = For(city, role);
            if (material.HasProperty(ShirtProp)) material.SetColor(ShirtProp, HexColor(spec.Shirt));
            if (material.HasProperty(TrousersProp)) material.SetColor(TrousersProp, HexColor(spec.Trousers));
            if (material.HasProperty(AccentProp)) material.SetColor(AccentProp, HexColor(spec.Accent));
            if (material.HasProperty(TrimProp)) material.SetColor(TrimProp, HexColor(spec.Trim));
            if (material.HasProperty(HatProp)) material.SetColor(HatProp, HexColor(spec.HatColor));
            if (material.HasProperty(StyleProp)) {
                material.SetVector(StyleProp, new Vector4((float)spec.Cut, (float)spec.Mark, (float)spec.Extra, (float)spec.Hat));
            }
        }

        public static Material CreateRoleMaterial(string city, StaffRole role) {
            var shader = Shader.Find(ShaderName) ?? Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Unlit/Color");
            var mat = new Material(shader) {
                name = "station-staff-" + StaffRoleNames.Key(role),
                enableInstancing = false,
            };
            ApplyToMaterial(mat, city, role);
            if (mat.HasProperty("_BaseColor")) mat.SetColor("_BaseColor", Color.white);
            return mat;
        }

        /// <summary>
        /// Clone a passenger skinned mesh into a single-submesh uniform mesh carrying exact
        /// bind-pose coordinates in <c>UV2</c> (Three.js staff shader space: <c>(v.z, -v.x, v.y)</c>),
        /// region index in <c>UV3.x</c> (0=skin, 1=top, 2=bottom, 3=trim, 4=zip), and base
        /// region colour in vertex <c>Color</c>.
        /// </summary>
        public static Mesh BuildUniformMesh(Mesh source, Material[] sourceMaterials, string label) {
            if (source == null) return null;
            var srcVerts = source.vertices;
            int srcCount = srcVerts != null ? srcVerts.Length : 0;
            if (srcCount == 0) return null;

            var srcNormals = source.normals;
            var srcWeights = source.boneWeights;
            var bindposes = source.bindposes;
            int subCount = Math.Max(1, source.subMeshCount);

            var outVerts = new List<Vector3>(srcCount);
            var outNormals = new List<Vector3>(srcCount);
            var outWeights = new List<BoneWeight>(srcCount);
            var outBindPos = new List<Vector3>(srcCount);
            var outRegions = new List<Vector2>(srcCount);
            var outColors = new List<Color>(srcCount);
            var outTris = new List<int>(srcCount * 3);

            var remap = new Dictionary<(int Vertex, int Sub), int>(srcCount);
            var skinDefault = HexColor(0xf2f1ed);

            for (int s = 0; s < subCount; s++) {
                var tris = source.GetTriangles(s);
                if (tris == null || tris.Length == 0) continue;
                int regionId = ResolveRegionId(sourceMaterials, s);
                Color baseCol = ResolveRegionColor(sourceMaterials, s, regionId, skinDefault);

                for (int t = 0; t < tris.Length; t++) {
                    int vi = tris[t];
                    var key = (vi, regionId);
                    if (!remap.TryGetValue(key, out int dst)) {
                        dst = outVerts.Count;
                        remap[key] = dst;
                        var v = srcVerts[vi];
                        outVerts.Add(v);
                        outNormals.Add(srcNormals != null && vi < srcNormals.Length ? srcNormals[vi] : Vector3.up);
                        if (srcWeights != null && vi < srcWeights.Length) outWeights.Add(srcWeights[vi]);
                        // Unity glTFast vertex (ux, uy, uz) -> Three.js bind (-ux, uy, uz) -> staff shader (z, x, y) = (uz, -ux, uy).
                        outBindPos.Add(new Vector3(v.z, -v.x, v.y));
                        outRegions.Add(new Vector2(regionId, 0f));
                        outColors.Add(baseCol);
                    }
                    outTris.Add(dst);
                }
            }

            var mesh = new Mesh { name = string.IsNullOrEmpty(label) ? source.name + " (staff)" : label };
            if (outVerts.Count > 65535) mesh.indexFormat = UnityEngine.Rendering.IndexFormat.UInt32;
            mesh.SetVertices(outVerts);
            mesh.SetNormals(outNormals);
            mesh.SetUVs(1, outBindPos);
            mesh.SetUVs(2, outRegions);
            mesh.SetColors(outColors);
            mesh.SetTriangles(outTris, 0, calculateBounds: true);
            if (outWeights.Count == outVerts.Count && bindposes != null && bindposes.Length > 0) {
                mesh.boneWeights = outWeights.ToArray();
                mesh.bindposes = bindposes;
            }
            return mesh;
        }

        static int ResolveRegionId(Material[] materials, int submeshIndex) {
            if (materials != null && submeshIndex >= 0 && submeshIndex < materials.Length && materials[submeshIndex] != null) {
                string name = materials[submeshIndex].name ?? "";
                const string prefix = "passenger-region-";
                int at = name.IndexOf(prefix, StringComparison.OrdinalIgnoreCase);
                if (at >= 0 && at + prefix.Length + 2 <= name.Length) {
                    if (int.TryParse(name.Substring(at + prefix.Length, 2), out int parsed)) {
                        return parsed;
                    }
                }
            }
            return submeshIndex;
        }

        static Color ResolveRegionColor(Material[] materials, int submeshIndex, int regionId, Color fallback) {
            if (materials != null && submeshIndex >= 0 && submeshIndex < materials.Length && materials[submeshIndex] != null) {
                var mat = materials[submeshIndex];
                if (mat.HasProperty("baseColorFactor")) return mat.GetColor("baseColorFactor");
                if (mat.HasProperty("_BaseColor")) return mat.GetColor("_BaseColor");
                if (mat.HasProperty("_Color")) return mat.GetColor("_Color");
            }
            if (regionId == 0) return fallback;
            return Color.white;
        }

        static Dictionary<string, StaffUniformSpec[]> BuildTable() {
            // Order per city matches StaffRole enum:
            // [0]=Security, [1]=Ticketing, [2]=Driver, [3]=Store, [4]=Office, [5]=Mechanic, [6]=Cleaner
            return new Dictionary<string, StaffUniformSpec[]>(StringComparer.Ordinal) {
                ["guangzhou"] = new[] {
                    new StaffUniformSpec(0xd5e1eb, 0x242e40, 0x233447, mark: StaffUniformMark.Epaulettes, extra: StaffUniformMark.Badge, hat: StaffUniformHat.Peaked, hatColor: 0x263145),
                    new StaffUniformSpec(0xe6c78d, 0x29344a, 0xa7263a, mark: StaffUniformMark.Scarf),
                    new StaffUniformSpec(0xcbb590, 0x222d45, 0x242634, mark: StaffUniformMark.Tie, extra: StaffUniformMark.Epaulettes, hat: StaffUniformHat.Peaked, hatColor: 0x25324a),
                    new StaffUniformSpec(0xe1e8df, 0x2c3440, 0x28644b, trim: 0xc63d37, cut: StaffUniformCut.Apron, extra: StaffUniformMark.ChestStripe),
                    new StaffUniformSpec(0xd7bf9d, 0x30374d, 0x9c2937, mark: StaffUniformMark.Tie, extra: StaffUniformMark.SleeveBadge, hat: StaffUniformHat.Peaked, hatColor: 0x242e43),
                    new StaffUniformSpec(0x4b4840, 0x343945, 0xd9ad47, mark: StaffUniformMark.Badge, hat: StaffUniformHat.HardHat, hatColor: 0xffc530),
                    new StaffUniformSpec(0x657584, 0x555d69, 0xec904e, mark: StaffUniformMark.Harness),
                },
                ["shenzhen"] = new[] {
                    new StaffUniformSpec(0x202d49, 0x202638, 0x3c9b60, trim: 0xd0d8e4, mark: StaffUniformMark.Armband, extra: StaffUniformMark.Badge, hat: StaffUniformHat.Cap, hatColor: 0x1e2a43),
                    new StaffUniformSpec(0xbbd6ec, 0x233650, 0x3267a4, trim: 0x2d4265, cut: StaffUniformCut.Vest, extra: StaffUniformMark.Tie),
                    new StaffUniformSpec(0x98c2e6, 0x293d59, 0x294873, mark: StaffUniformMark.Tie, extra: StaffUniformMark.Epaulettes, hat: StaffUniformHat.Peaked, hatColor: 0x243956),
                    new StaffUniformSpec(0xea592c, 0x323333, 0x473e39, trim: 0xf1e4b1, cut: StaffUniformCut.Apron, extra: StaffUniformMark.Badge, hat: StaffUniformHat.Visor, hatColor: 0x353335),
                    new StaffUniformSpec(0xf1f4fa, 0x293952, 0x263e64, trim: 0x5281ac, cut: StaffUniformCut.Vest, extra: StaffUniformMark.Tie),
                    new StaffUniformSpec(0x243e43, 0x26383d, 0x559b77, mark: StaffUniformMark.CollarAndCuffs, hat: StaffUniformHat.Cap, hatColor: 0x253741),
                    new StaffUniformSpec(0x2197b1, 0x293c51, 0x326c82, mark: StaffUniformMark.CollarAndCuffs, hat: StaffUniformHat.Visor, hatColor: 0xb92e42),
                },
                ["shanghai"] = new[] {
                    new StaffUniformSpec(0x232f45, 0x222b3d, 0x7c8a9f, trim: 0xd0d7de, cut: StaffUniformCut.Blazer, extra: StaffUniformMark.Badge, hat: StaffUniformHat.Peaked, hatColor: 0x202a3e),
                    new StaffUniformSpec(0xe9b6bc, 0x3c404d, 0xaa596c, trim: 0x713649, mark: StaffUniformMark.CollarAndCuffs, extra: StaffUniformMark.Scarf),
                    new StaffUniformSpec(0x762e43, 0x31273a, 0xc9d1ba, trim: 0xf0e5a3, mark: StaffUniformMark.Harness, extra: StaffUniformMark.Reflective),
                    new StaffUniformSpec(0x489abc, 0x29394c, 0x283f4b, trim: 0x68c885, cut: StaffUniformCut.Apron, extra: StaffUniformMark.CollarAndCuffs),
                    new StaffUniformSpec(0xf0efeb, 0x363b50, 0x384a6a, trim: 0x9c4050, mark: StaffUniformMark.Epaulettes, extra: StaffUniformMark.Badge),
                    new StaffUniformSpec(0x527ca4, 0x47688a, 0xb1c5d0, trim: 0x39668f, mark: StaffUniformMark.Reflective, extra: StaffUniformMark.Piping, hat: StaffUniformHat.HardHat, hatColor: 0xf1ca4f),
                    new StaffUniformSpec(0x2458ad, 0x284887, 0x9dafe0, trim: 0x2c363f, mark: StaffUniformMark.Badge, extra: StaffUniformMark.ChestStripe),
                },
                ["beijing"] = new[] {
                    new StaffUniformSpec(0x242a36, 0x232935, 0x4c586b, trim: 0xc6cbd1, cut: StaffUniformCut.Vest, extra: StaffUniformMark.Badge, hat: StaffUniformHat.Cap, hatColor: 0x232a37),
                    new StaffUniformSpec(0x303d70, 0x212e55, 0xbf9d59, trim: 0x26325d, cut: StaffUniformCut.Blazer, mark: StaffUniformMark.CuffBands, extra: StaffUniformMark.Badge, hat: StaffUniformHat.Peaked, hatColor: 0x29375c),
                    new StaffUniformSpec(0x202e55, 0x1c2749, 0xc9a25e, trim: 0x324469, cut: StaffUniformCut.DoubleBreasted, mark: StaffUniformMark.Epaulettes, hat: StaffUniformHat.Peaked, hatColor: 0x1d2a4b),
                    new StaffUniformSpec(0xe0ebf8, 0x29394c, 0x253757, trim: 0x4390bb, cut: StaffUniformCut.StripedApron),
                    new StaffUniformSpec(0xe6ecf6, 0x293451, 0x303c61, trim: 0xc7a873, cut: StaffUniformCut.Vest, extra: StaffUniformMark.Badge),
                    new StaffUniformSpec(0x233251, 0x22304d, 0xca3a44, trim: 0x42617c, mark: StaffUniformMark.Harness, extra: StaffUniformMark.Piping, hat: StaffUniformHat.Cap, hatColor: 0x263853),
                    new StaffUniformSpec(0x354157, 0x263648, 0xd4ad4a, trim: 0xe5c565, cut: StaffUniformCut.TwoTone, extra: StaffUniformMark.Reflective),
                },
                ["chengdu"] = new[] {
                    new StaffUniformSpec(0xe6e9e9, 0x272b36, 0x262e38, trim: 0x28446c, cut: StaffUniformCut.Vest, extra: StaffUniformMark.Badge, hat: StaffUniformHat.Cap, hatColor: 0x252d39),
                    new StaffUniformSpec(0xf0f2f0, 0x283a58, 0x2553a2, trim: 0x577da9, cut: StaffUniformCut.Vest, extra: StaffUniformMark.Scarf),
                    new StaffUniformSpec(0xe5eff3, 0x2b3651, 0x252e44, trim: 0x344e80, mark: StaffUniformMark.Tie, extra: StaffUniformMark.Epaulettes, hat: StaffUniformHat.Peaked, hatColor: 0x293654),
                    new StaffUniformSpec(0xbd252e, 0x2e2933, 0xe6343c, trim: 0xf6e4d8, cut: StaffUniformCut.Apron, extra: StaffUniformMark.Badge),
                    new StaffUniformSpec(0xf1f1ea, 0x263448, 0x334d70, mark: StaffUniformMark.Badge),
                    new StaffUniformSpec(0x2d50ab, 0x285197, 0xcdd9d4, trim: 0x4566a9, mark: StaffUniformMark.Reflective, extra: StaffUniformMark.Piping, hat: StaffUniformHat.HardHat, hatColor: 0x1663bd),
                    new StaffUniformSpec(0x228aba, 0x2976a3, 0xd74a4a, trim: 0xc23247, mark: StaffUniformMark.CollarAndCuffs, extra: StaffUniformMark.Armband),
                },
                ["chongqing"] = new[] {
                    new StaffUniformSpec(0x262e3a, 0x222833, 0xcf343c, trim: 0x506077, cut: StaffUniformCut.Blazer, mark: StaffUniformMark.Armband, hat: StaffUniformHat.Peaked, hatColor: 0x222a36),
                    new StaffUniformSpec(0x2b344e, 0x272e42, 0xb73843, trim: 0x9c3546, cut: StaffUniformCut.Blazer, mark: StaffUniformMark.Lanyard, extra: StaffUniformMark.Piping),
                    new StaffUniformSpec(0xf0efed, 0x2c3c4b, 0x27574f, trim: 0xab8f51, mark: StaffUniformMark.Epaulettes, extra: StaffUniformMark.Badge),
                    new StaffUniformSpec(0x383738, 0x303338, 0x2b4d82, trim: 0x89b2c9, cut: StaffUniformCut.Apron, extra: StaffUniformMark.Badge),
                    new StaffUniformSpec(0xf0f4f3, 0x2a3641, 0x335f50, trim: 0x687b80, mark: StaffUniformMark.Epaulettes, extra: StaffUniformMark.Badge),
                    new StaffUniformSpec(0x4b8190, 0x375962, 0xd6dfde, trim: 0xbed8ce, mark: StaffUniformMark.Piping, extra: StaffUniformMark.Badge, hat: StaffUniformHat.HardHat, hatColor: 0x2979b8),
                    new StaffUniformSpec(0x414842, 0x383e42, 0x8d9988, trim: 0x697468, cut: StaffUniformCut.TwoTone, extra: StaffUniformMark.CuffBands),
                },
                ["wuhan"] = new[] {
                    new StaffUniformSpec(0x222424, 0x232a2d, 0xcf3546, trim: 0xc2bca9, mark: StaffUniformMark.Armband, extra: StaffUniformMark.Badge, hat: StaffUniformHat.Cap, hatColor: 0x242728),
                    new StaffUniformSpec(0x176db8, 0x1c5e9d, 0xe7c459, trim: 0x4278a1, cut: StaffUniformCut.Blazer, mark: StaffUniformMark.Scarf),
                    new StaffUniformSpec(0x6e2946, 0x3c283b, 0xd5ab76, trim: 0x903758, cut: StaffUniformCut.DoubleBreasted, mark: StaffUniformMark.Tie, hat: StaffUniformHat.Peaked, hatColor: 0x502b46),
                    new StaffUniformSpec(0x575054, 0x292a31, 0x2c2b33, trim: 0xde7058, cut: StaffUniformCut.Apron, extra: StaffUniformMark.Badge, hat: StaffUniformHat.Cap, hatColor: 0x2a2b31),
                    new StaffUniformSpec(0x226fbb, 0x235892, 0xbbd7e8, trim: 0xddb84c, cut: StaffUniformCut.Blazer, mark: StaffUniformMark.Tie, extra: StaffUniformMark.Badge),
                    new StaffUniformSpec(0x245b88, 0x263d59, 0xea792e, trim: 0xf3cf7b, mark: StaffUniformMark.Harness, extra: StaffUniformMark.Reflective, hat: StaffUniformHat.HardHat, hatColor: 0xf0eee4),
                    new StaffUniformSpec(0x91b6d9, 0x354962, 0x597b9f, mark: StaffUniformMark.CollarAndCuffs),
                },
                ["nanjing"] = new[] {
                    new StaffUniformSpec(0xf0f2ed, 0x27334d, 0x2e4e7b, trim: 0x8faed0, mark: StaffUniformMark.StripedTie, extra: StaffUniformMark.Epaulettes),
                    new StaffUniformSpec(0x263452, 0x242d45, 0xc34557, trim: 0x66789a, cut: StaffUniformCut.Blazer, mark: StaffUniformMark.Scarf, hat: StaffUniformHat.Peaked, hatColor: 0x2a3856),
                    new StaffUniformSpec(0xeaeff6, 0x2e3b53, 0x3c5275, trim: 0x8293a6, mark: StaffUniformMark.Epaulettes, extra: StaffUniformMark.Piping),
                    new StaffUniformSpec(0xe3effb, 0x314357, 0x264363, trim: 0x4a97c4, cut: StaffUniformCut.StripedApron, hat: StaffUniformHat.Cap, hatColor: 0x263d55),
                    new StaffUniformSpec(0xf5f1eb, 0x283753, 0x3c4d6d, trim: 0xae467b, mark: StaffUniformMark.Epaulettes, extra: StaffUniformMark.Badge),
                    new StaffUniformSpec(0x2454a1, 0x214a8a, 0x647a9a, mark: StaffUniformMark.Piping, hat: StaffUniformHat.HardHat, hatColor: 0xeed262),
                    new StaffUniformSpec(0xc6c4b4, 0x5b605b, 0x929288, mark: StaffUniformMark.CollarAndCuffs, hat: StaffUniformHat.Cap, hatColor: 0xc5c4b6),
                },
                ["tianjin"] = new[] {
                    new StaffUniformSpec(0x273449, 0x25303e, 0xbfd94c, trim: 0xeafdad, cut: StaffUniformCut.HighVisibility, mark: StaffUniformMark.Reflective, hat: StaffUniformHat.Peaked, hatColor: 0x253249),
                    new StaffUniformSpec(0x25395f, 0x233351, 0xc3a064, trim: 0x425c86, cut: StaffUniformCut.DoubleBreasted, mark: StaffUniformMark.Scarf, hat: StaffUniformHat.Peaked, hatColor: 0x253656),
                    new StaffUniformSpec(0xa9c9df, 0x293e58, 0x3d587e, trim: 0xb38f53, mark: StaffUniformMark.Epaulettes, extra: StaffUniformMark.Armband),
                    new StaffUniformSpec(0xc73432, 0x2e2930, 0x313039, trim: 0xf2e7ca, cut: StaffUniformCut.Apron, extra: StaffUniformMark.Badge, hat: StaffUniformHat.Visor, hatColor: 0xc32d35),
                    new StaffUniformSpec(0x2870a1, 0x263b57, 0xc2a267, trim: 0x528fb7, cut: StaffUniformCut.Blazer, mark: StaffUniformMark.Scarf),
                    new StaffUniformSpec(0x40588c, 0x2d4474, 0x9aabc0, trim: 0x596d9d, cut: StaffUniformCut.TwoTone, extra: StaffUniformMark.Piping, hat: StaffUniformHat.Cap, hatColor: 0x283a69),
                    new StaffUniformSpec(0x3163aa, 0x2b477c, 0xe77f44, mark: StaffUniformMark.Armband, extra: StaffUniformMark.CuffBands),
                },
                ["hangzhou"] = new[] {
                    new StaffUniformSpec(0x222b31, 0x222a32, 0x68727a, trim: 0xcdd3c9, mark: StaffUniformMark.Epaulettes, extra: StaffUniformMark.Badge, hat: StaffUniformHat.Peaked, hatColor: 0x20292f),
                    new StaffUniformSpec(0xebf0f2, 0x254780, 0x29599b, trim: 0xd4555a, cut: StaffUniformCut.Vest, extra: StaffUniformMark.Scarf, hat: StaffUniformHat.Peaked, hatColor: 0x294d83),
                    new StaffUniformSpec(0x257784, 0x2b5e71, 0xca4544, trim: 0xd1bb8a, cut: StaffUniformCut.DoubleBreasted, mark: StaffUniformMark.Tie, hat: StaffUniformHat.Peaked, hatColor: 0x2d7180),
                    new StaffUniformSpec(0xe0eafb, 0x263249, 0x223251, trim: 0x367ea8, cut: StaffUniformCut.StripedApron, hat: StaffUniformHat.Cap, hatColor: 0x263554),
                    new StaffUniformSpec(0x305c92, 0x283d61, 0xac4657, trim: 0x5c82ae, cut: StaffUniformCut.Blazer, mark: StaffUniformMark.Tie),
                    new StaffUniformSpec(0xd63f2d, 0xc23b29, 0xe8dbb3, trim: 0x912e23, mark: StaffUniformMark.Reflective, extra: StaffUniformMark.Piping, hat: StaffUniformHat.Cap, hatColor: 0xcb3e2f),
                    new StaffUniformSpec(0x263952, 0x27394e, 0xd4dd4b, trim: 0xf3f1c0, cut: StaffUniformCut.HighVisibility, mark: StaffUniformMark.Reflective),
                },
                ["xian"] = new[] {
                    new StaffUniformSpec(0x1a8eb2, 0x2a475d, 0x204c70, trim: 0xd3dce2, cut: StaffUniformCut.Blazer, extra: StaffUniformMark.Badge, hat: StaffUniformHat.Peaked, hatColor: 0x223650),
                    new StaffUniformSpec(0xf0c6d2, 0x31374b, 0x695778, trim: 0x974b7d, mark: StaffUniformMark.Scarf, extra: StaffUniformMark.Badge),
                    new StaffUniformSpec(0x263250, 0x25324b, 0xc0a074, trim: 0x536383, cut: StaffUniformCut.DoubleBreasted, mark: StaffUniformMark.StripedTie, hat: StaffUniformHat.Peaked, hatColor: 0x212e4a),
                    new StaffUniformSpec(0xf2e3af, 0x33404d, 0x4b807c, trim: 0xdeb358, cut: StaffUniformCut.Apron, extra: StaffUniformMark.Badge),
                    new StaffUniformSpec(0xa0bed8, 0x394b66, 0x647e9a, mark: StaffUniformMark.CollarAndCuffs),
                    new StaffUniformSpec(0x243f9c, 0x263d87, 0x7295d1, trim: 0x182e64, mark: StaffUniformMark.Badge, extra: StaffUniformMark.Piping, hat: StaffUniformHat.Cap, hatColor: 0x223e94),
                    new StaffUniformSpec(0x27856d, 0x277761, 0x4fab8f, trim: 0x21705f, mark: StaffUniformMark.CollarAndCuffs, extra: StaffUniformMark.Badge),
                },
                ["zhengzhou"] = new[] {
                    new StaffUniformSpec(0x232831, 0x272d38, 0x9c413f, trim: 0x7e9bbe, cut: StaffUniformCut.Blazer, mark: StaffUniformMark.Armband, extra: StaffUniformMark.Lanyard, hat: StaffUniformHat.Peaked, hatColor: 0x232938),
                    new StaffUniformSpec(0x263859, 0x243450, 0x73b4dd, trim: 0xc5a86d, cut: StaffUniformCut.DoubleBreasted, mark: StaffUniformMark.Piping, extra: StaffUniformMark.Scarf, hat: StaffUniformHat.Peaked, hatColor: 0x283c63),
                    new StaffUniformSpec(0xe2edf2, 0x293a5d, 0x326ba7, trim: 0xe1b65e, mark: StaffUniformMark.Epaulettes, extra: StaffUniformMark.StripedTie),
                    new StaffUniformSpec(0xd3403d, 0x35364a, 0x395f9b, trim: 0xede4de, cut: StaffUniformCut.Apron, extra: StaffUniformMark.Badge),
                    new StaffUniformSpec(0x273852, 0x21324b, 0x74b5e1, trim: 0xd9ba70, cut: StaffUniformCut.Blazer, mark: StaffUniformMark.Epaulettes, extra: StaffUniformMark.CuffBands),
                    new StaffUniformSpec(0x526b90, 0x3e526d, 0xe77542, trim: 0xc0cad1, mark: StaffUniformMark.Harness, extra: StaffUniformMark.Reflective, hat: StaffUniformHat.Cap, hatColor: 0x2b3d5e),
                    new StaffUniformSpec(0x919d9f, 0x677980, 0xc63d43, trim: 0x657a87, mark: StaffUniformMark.Gloves, extra: StaffUniformMark.CollarAndCuffs),
                },
            };
        }
    }
}

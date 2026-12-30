using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using Metro.Build;
using UnityEngine;

namespace Metro.View {
    /// <summary>
    /// Lazy-loading binary mesh pack decoder for Unity anime human LOD tiers
    /// (<see cref="ModelDetailTier.Balanced"/> and <see cref="ModelDetailTier.Low"/>).
    /// Reads compact zlib-packed <c>ANMG</c> packs from <c>Resources/AnimePeople/Lods/</c>
    /// only when a tier is first requested, builds individual <see cref="Mesh"/> instances on
    /// demand, and destroys evicted tiers cleanly on quality switches so unused tiers stay out of RAM.
    /// </summary>
    public sealed class AnimeLodPackLoader {
        public const string ResourcePrefix = "AnimePeople/Lods/";
        const uint MagicMeshes = 0x474D4E41u; // "ANMG"
        const uint PackVersion = 1u;
        const float InvPosScale = 1f / 4096f;
        const float InvNormScale = 1f / 32767f;
        const float InvUvScale = 1f / 32767f;

        sealed class PoolData {
            public int PartCount;
            public uint[] PartVertexOffsets;
            public uint[] PartTriangleCounts;
            public int[] PartIndexOffsets;
            public short[] Vertices;
            public ushort[] Indices;
            public Mesh[] Meshes;
        }

        sealed class TierState {
            public PoolData[] CrowdPools;
            public bool CrowdAttempted;
            public PoolData[] HairsPools;
            public bool HairsAttempted;
            public PoolData StaffPool;
            public bool StaffAttempted;
        }

        bool indexLoaded;
        readonly Dictionary<(AnimePersonBody, string), int> outfitIndex = new Dictionary<(AnimePersonBody, string), int>();
        readonly Dictionary<(AnimePersonBody, int, bool), int> hairIndex = new Dictionary<(AnimePersonBody, int, bool), int>();
        readonly Dictionary<(AnimePersonBody, string), int> bagIndex = new Dictionary<(AnimePersonBody, string), int>();
        readonly Dictionary<(string, AnimePersonBody, StaffRole), int> staffIndex = new Dictionary<(string, AnimePersonBody, StaffRole), int>();
        readonly Dictionary<ModelDetailTier, TierState> tiers = new Dictionary<ModelDetailTier, TierState>();

        void EnsureIndex() {
            if (indexLoaded) return;
            indexLoaded = true;
            var textAsset = Resources.Load<TextAsset>(ResourcePrefix + "lod-index");
            if (textAsset == null || string.IsNullOrEmpty(textAsset.text)) return;

            using var reader = new StringReader(textAsset.text);
            string line;
            while ((line = reader.ReadLine()) != null) {
                if (line.Length == 0 || line[0] == '#') continue;
                var parts = line.Split('|');
                if (parts.Length < 4) continue;
                switch (parts[0]) {
                    case "O":
                        if (int.TryParse(parts[1], out int ob) && int.TryParse(parts[3], out int oi)) {
                            outfitIndex[((AnimePersonBody)ob, parts[2])] = oi;
                        }
                        break;
                    case "H":
                        if (parts.Length >= 5 &&
                            int.TryParse(parts[1], out int hb) &&
                            int.TryParse(parts[2], out int hc) &&
                            int.TryParse(parts[3], out int hh) &&
                            int.TryParse(parts[4], out int hi)) {
                            hairIndex[((AnimePersonBody)hb, hc, hh != 0)] = hi;
                        }
                        break;
                    case "B":
                        if (int.TryParse(parts[1], out int bb) && int.TryParse(parts[3], out int bi)) {
                            bagIndex[((AnimePersonBody)bb, parts[2])] = bi;
                        }
                        break;
                    case "S":
                        if (parts.Length >= 5 &&
                            int.TryParse(parts[2], out int sb) &&
                            int.TryParse(parts[4], out int si) &&
                            TryParseStaffRole(parts[3], out var role)) {
                            staffIndex[(parts[1], (AnimePersonBody)sb, role)] = si;
                        }
                        break;
                }
            }
            Resources.UnloadAsset(textAsset);
        }

        static bool TryParseStaffRole(string key, out StaffRole role) {
            switch (key) {
                case "security": role = StaffRole.Security; return true;
                case "ticketing": role = StaffRole.Ticketing; return true;
                case "driver": role = StaffRole.Driver; return true;
                case "store": role = StaffRole.Store; return true;
                case "office": role = StaffRole.Office; return true;
                case "mechanic": role = StaffRole.Mechanic; return true;
                case "cleaner": role = StaffRole.Cleaner; return true;
                default: role = default; return false;
            }
        }

        static string TierPrefix(ModelDetailTier tier) {
            return tier == ModelDetailTier.Low ? "low" : "balanced";
        }

        TierState GetTier(ModelDetailTier tier) {
            if (!tiers.TryGetValue(tier, out var state)) {
                state = new TierState();
                tiers[tier] = state;
            }
            return state;
        }

        PoolData[] EnsureCrowdPools(ModelDetailTier tier) {
            var state = GetTier(tier);
            if (!state.CrowdAttempted) {
                state.CrowdAttempted = true;
                state.CrowdPools = LoadPack(ResourcePrefix + TierPrefix(tier) + "-crowd");
            }
            return state.CrowdPools;
        }

        PoolData[] EnsureHairsPools(ModelDetailTier tier) {
            var state = GetTier(tier);
            if (!state.HairsAttempted) {
                state.HairsAttempted = true;
                state.HairsPools = LoadPack(ResourcePrefix + TierPrefix(tier) + "-hairs");
            }
            return state.HairsPools;
        }

        PoolData EnsureStaffPool(ModelDetailTier tier) {
            var state = GetTier(tier);
            if (!state.StaffAttempted) {
                state.StaffAttempted = true;
                var pools = LoadPack(ResourcePrefix + TierPrefix(tier) + "-staff");
                state.StaffPool = pools != null && pools.Length > 0 ? pools[0] : null;
            }
            return state.StaffPool;
        }

        public bool TryGetOutfitMesh(AnimePersonBody body, string outfitId, ModelDetailTier tier, Mesh highReference, out Mesh mesh) {
            mesh = null;
            if (ModelDetailTiers.IsHigh(tier) || highReference == null) return false;
            EnsureIndex();
            if (!outfitIndex.TryGetValue((body, outfitId), out int partIdx)) return false;
            var pools = EnsureCrowdPools(tier);
            if (pools == null || pools.Length < 1) return false;
            mesh = GetOrBuildPart(pools[0], partIdx, highReference, stripPaymentProps: true, label: $"outfit-{tier}-{body}-{outfitId}");
            return mesh != null;
        }

        public bool TryGetHairMesh(AnimePersonBody body, int cutIndex, bool hatCompressed, ModelDetailTier tier, Mesh highReference, out Mesh mesh) {
            mesh = null;
            if (ModelDetailTiers.IsHigh(tier) || highReference == null) return false;
            EnsureIndex();
            if (!hairIndex.TryGetValue((body, cutIndex, hatCompressed), out int partIdx) &&
                (!hatCompressed || !hairIndex.TryGetValue((body, cutIndex, false), out partIdx))) {
                return false;
            }
            var hairPools = EnsureHairsPools(tier);
            PoolData pool = hairPools != null && hairPools.Length >= 1 ? hairPools[0] : null;
            if (pool == null) {
                var crowdPools = EnsureCrowdPools(tier);
                if (crowdPools != null && crowdPools.Length >= 2) pool = crowdPools[1];
            }
            if (pool == null) return false;
            mesh = GetOrBuildPart(pool, partIdx, highReference, stripPaymentProps: false, label: $"hair-{tier}-{body}-{cutIndex}");
            return mesh != null;
        }

        public bool TryGetBagMesh(AnimePersonBody body, string bagId, ModelDetailTier tier, Mesh highReference, out Mesh mesh) {
            mesh = null;
            if (ModelDetailTiers.IsHigh(tier) || highReference == null) return false;
            EnsureIndex();
            if (!bagIndex.TryGetValue((body, bagId), out int partIdx)) return false;
            var hairPools = EnsureHairsPools(tier);
            PoolData pool = hairPools != null && hairPools.Length >= 2 ? hairPools[1] : null;
            if (pool == null) {
                var crowdPools = EnsureCrowdPools(tier);
                if (crowdPools != null && crowdPools.Length >= 3) pool = crowdPools[2];
            }
            if (pool == null) return false;
            mesh = GetOrBuildPart(pool, partIdx, highReference, stripPaymentProps: false, label: $"bag-{tier}-{body}-{bagId}");
            return mesh != null;
        }

        public bool TryGetStaffMesh(string city, AnimePersonBody body, StaffRole role, ModelDetailTier tier, Mesh highReference, out Mesh mesh) {
            mesh = null;
            if (ModelDetailTiers.IsHigh(tier) || highReference == null) return false;
            EnsureIndex();
            string normCity = StationStaffUniforms.NormalizeCity(city);
            if (!staffIndex.TryGetValue((normCity, body, role), out int partIdx)) return false;
            var pool = EnsureStaffPool(tier);
            if (pool == null) return false;
            mesh = GetOrBuildPart(pool, partIdx, highReference, stripPaymentProps: false, label: $"staff-{tier}-{normCity}-{body}-{role}");
            return mesh != null;
        }

        /// <summary>Destroy all cached runtime meshes and drop raw buffers for one LOD tier.</summary>
        public void ReleaseTier(ModelDetailTier tier) {
            if (!tiers.TryGetValue(tier, out var state)) return;
            DestroyPoolArray(state.CrowdPools);
            DestroyPoolArray(state.HairsPools);
            DestroyPool(state.StaffPool);
            tiers.Remove(tier);
        }

        /// <summary>Release every non-High LOD tier except the active tier and Low fallback.</summary>
        public void ReleaseUnusedTiers(ModelDetailTier activeTier) {
            if (activeTier != ModelDetailTier.Balanced) ReleaseTier(ModelDetailTier.Balanced);
        }

        /// <summary>Destroy all cached LOD meshes across all tiers.</summary>
        public void ReleaseAll() {
            foreach (var state in tiers.Values) {
                DestroyPoolArray(state.CrowdPools);
                DestroyPoolArray(state.HairsPools);
                DestroyPool(state.StaffPool);
            }
            tiers.Clear();
        }

        static void DestroyPoolArray(PoolData[] pools) {
            if (pools == null) return;
            for (int i = 0; i < pools.Length; i++) DestroyPool(pools[i]);
        }

        static void DestroyPool(PoolData pool) {
            if (pool?.Meshes == null) return;
            for (int i = 0; i < pool.Meshes.Length; i++) {
                var m = pool.Meshes[i];
                if (m == null) continue;
                if (Application.isPlaying) UnityEngine.Object.Destroy(m);
                else UnityEngine.Object.DestroyImmediate(m);
                pool.Meshes[i] = null;
            }
        }

        static PoolData[] LoadPack(string resourcePath) {
            var asset = Resources.Load<TextAsset>(resourcePath);
            if (asset == null) return null;
            var compressed = asset.bytes;
            Resources.UnloadAsset(asset);
            if (compressed == null || compressed.Length < 10) return null;

            byte[] raw;
            try {
                using var input = new MemoryStream(compressed, 2, compressed.Length - 6);
                using var deflate = new DeflateStream(input, CompressionMode.Decompress);
                using var output = new MemoryStream(compressed.Length * 3);
                deflate.CopyTo(output);
                raw = output.ToArray();
            } catch {
                return null;
            }

            if (raw.Length < 12) return null;
            int cursor = 0;
            uint magic = BitConverter.ToUInt32(raw, cursor); cursor += 4;
            uint version = BitConverter.ToUInt32(raw, cursor); cursor += 4;
            int poolCount = (int)BitConverter.ToUInt32(raw, cursor); cursor += 4;
            if (magic != MagicMeshes || version != PackVersion || poolCount <= 0 || poolCount > 8) return null;

            var pools = new PoolData[poolCount];
            for (int p = 0; p < poolCount; p++) {
                if (cursor + 16 > raw.Length) return null;
                int partCount = (int)BitConverter.ToUInt32(raw, cursor); cursor += 4;
                int totalVertices = (int)BitConverter.ToUInt32(raw, cursor); cursor += 4;
                cursor += 4; // maxCorners
                int totalIndexCount = (int)BitConverter.ToUInt32(raw, cursor); cursor += 4;

                var vOffsets = new uint[partCount];
                Buffer.BlockCopy(raw, cursor, vOffsets, 0, partCount * 4);
                cursor += partCount * 4;

                var triCounts = new uint[partCount];
                Buffer.BlockCopy(raw, cursor, triCounts, 0, partCount * 4);
                cursor += partCount * 4;

                var verts = new short[totalVertices * 16];
                Buffer.BlockCopy(raw, cursor, verts, 0, totalVertices * 16 * 2);
                cursor += totalVertices * 16 * 2;

                var indices = new ushort[totalIndexCount];
                Buffer.BlockCopy(raw, cursor, indices, 0, totalIndexCount * 2);
                cursor += totalIndexCount * 2;

                var indexOffsets = new int[partCount];
                int idxCursor = 0;
                for (int i = 0; i < partCount; i++) {
                    indexOffsets[i] = idxCursor;
                    idxCursor += (int)triCounts[i] * 3;
                }

                pools[p] = new PoolData {
                    PartCount = partCount,
                    PartVertexOffsets = vOffsets,
                    PartTriangleCounts = triCounts,
                    PartIndexOffsets = indexOffsets,
                    Vertices = verts,
                    Indices = indices,
                    Meshes = new Mesh[partCount],
                };
            }
            return pools;
        }

        static Mesh GetOrBuildPart(PoolData pool, int partIdx, Mesh highReference, bool stripPaymentProps, string label) {
            if (partIdx < 0 || partIdx >= pool.PartCount) return null;
            var cached = pool.Meshes[partIdx];
            if (cached != null) return cached;

            int vStart = (int)pool.PartVertexOffsets[partIdx];
            int vEnd = partIdx + 1 < pool.PartCount
                ? (int)pool.PartVertexOffsets[partIdx + 1]
                : pool.Vertices.Length / 16;
            int vCount = vEnd - vStart;
            if (vCount <= 0) return null;

            int iStart = pool.PartIndexOffsets[partIdx];
            int iCount = (int)pool.PartTriangleCounts[partIdx] * 3;
            if (iCount <= 0) return null;

            var srcVerts = pool.Vertices;
            var srcIdx = pool.Indices;

            // Trim Web-only rigid payment prop vertices (encoded with negative taper in texel 3.w).
            int usableVCount = vCount;
            if (stripPaymentProps) {
                while (usableVCount > 0 && srcVerts[(vStart + usableVCount - 1) * 16 + 15] < 0) {
                    usableVCount--;
                }
            }
            if (usableVCount <= 0) return null;

            var positions = new Vector3[usableVCount];
            var normals = new Vector3[usableVCount];
            var uv0 = new Vector2[usableVCount];
            var uv2 = new Vector2[usableVCount];
            var weights = new BoneWeight[usableVCount];
            Vector3[] drapeDeltas = null;
            bool hasDrape = false;

            for (int v = 0; v < usableVCount; v++) {
                int o = (vStart + v) * 16;
                // Reverse Web RH (-x, y, z) back to Unity LH (x, y, z).
                positions[v] = new Vector3(
                    -srcVerts[o + 0] * InvPosScale,
                     srcVerts[o + 1] * InvPosScale,
                     srcVerts[o + 2] * InvPosScale);
                normals[v] = new Vector3(
                    -srcVerts[o + 4] * InvNormScale,
                     srcVerts[o + 5] * InvNormScale,
                     srcVerts[o + 6] * InvNormScale);
                uv0[v] = new Vector2(
                    srcVerts[o + 8] * InvUvScale,
                    1f - srcVerts[o + 9] * InvUvScale);
                float taper = srcVerts[o + 15] >= 0 ? srcVerts[o + 15] * InvUvScale : 0f;
                uv2[v] = new Vector2(1f, taper);

                int b01 = srcVerts[o + 11] & 0xFFFF;
                int b23 = srcVerts[o + 12] & 0xFFFF;
                int w01 = srcVerts[o + 13] & 0xFFFF;
                int w23 = srcVerts[o + 14] & 0xFFFF;
                float fw0 = (w01 & 127) / 127f;
                float fw1 = ((w01 >> 7) & 127) / 127f;
                float fw2 = (w23 & 127) / 127f;
                float fw3 = ((w23 >> 7) & 127) / 127f;
                weights[v] = new BoneWeight {
                    boneIndex0 = b01 & 63,
                    boneIndex1 = (b01 >> 6) & 63,
                    boneIndex2 = b23 & 63,
                    boneIndex3 = (b23 >> 6) & 63,
                    weight0 = fw0,
                    weight1 = fw1,
                    weight2 = fw2,
                    weight3 = fw3,
                };

                short dx = srcVerts[o + 3];
                short dy = srcVerts[o + 7];
                short dz = srcVerts[o + 10];
                if (dx != 0 || dy != 0 || dz != 0) {
                    if (!hasDrape) {
                        hasDrape = true;
                        drapeDeltas = new Vector3[usableVCount];
                    }
                    drapeDeltas[v] = new Vector3(
                        -dx * InvPosScale,
                         dy * InvPosScale,
                         dz * InvPosScale);
                }
            }

            // Flip triangle winding (i0, i2, i1) back to Unity LH and skip stripped payment prop tris.
            var tris = new List<int>(iCount);
            for (int i = 0; i + 2 < iCount; i += 3) {
                int a = srcIdx[iStart + i];
                int b = srcIdx[iStart + i + 1];
                int c = srcIdx[iStart + i + 2];
                if (a >= usableVCount || b >= usableVCount || c >= usableVCount) continue;
                tris.Add(a);
                tris.Add(c);
                tris.Add(b);
            }

            var mesh = new Mesh { name = label };
            mesh.vertices = positions;
            mesh.normals = normals;
            mesh.uv = uv0;
            mesh.uv2 = uv2;
            mesh.boneWeights = weights;
            mesh.bindposes = highReference.bindposes;
            mesh.SetTriangles(tris, 0, calculateBounds: false);
            mesh.bounds = highReference.bounds;
            if (hasDrape && highReference.blendShapeCount > 0) {
                mesh.AddBlendShapeFrame(highReference.GetBlendShapeName(0), 100f, drapeDeltas, null, null);
            }
            mesh.UploadMeshData(markNoLongerReadable: true);
            pool.Meshes[partIdx] = mesh;
            return mesh;
        }
    }
}

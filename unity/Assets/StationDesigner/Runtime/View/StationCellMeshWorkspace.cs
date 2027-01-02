using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using Metro.Build;
using Metro.Sim;
using UnityEngine;

namespace Metro.View {
    /// <summary>
    /// Retained incremental cell-mesh workspace (Plan 32 Work D).
    /// Keeps spatial cell/column/chunk state in O(1)-queryable structures so local edits
    /// remesh only dirty 16x16 storey/ground chunks with an exact +-2 XY and adjacent-storey
    /// halo, matching <see cref="StationCellMesher.Mesh"/> while supporting O(|delta|) rollback.
    /// </summary>
    public sealed class StationCellMeshWorkspace : IMeshCellSource {
        public readonly struct ChunkBandKey : IEquatable<ChunkBandKey> {
            public readonly int ChunkX, ChunkY, Storey;
            public readonly bool IsGround;

            public ChunkBandKey(int chunkX, int chunkY, int storey, bool isGround) {
                ChunkX = chunkX;
                ChunkY = chunkY;
                Storey = storey;
                IsGround = isGround;
            }

            public bool Equals(ChunkBandKey other) =>
                ChunkX == other.ChunkX && ChunkY == other.ChunkY && Storey == other.Storey && IsGround == other.IsGround;

            public override bool Equals(object obj) => obj is ChunkBandKey other && Equals(other);

            public override int GetHashCode() {
                unchecked {
                    int h = ChunkX * 73856093 ^ ChunkY * 19349663 ^ Storey * 83492791;
                    return IsGround ? ~h : h;
                }
            }

            public override string ToString() => IsGround
                ? $"{ChunkX},{ChunkY}|ground({Storey})"
                : $"{ChunkX},{ChunkY}|{Storey}";
        }

        public sealed class StagedChunkMesh {
            readonly Action rollback;
            bool settled;

            public readonly List<ChunkBandKey> DirtyKeys;
            public readonly Dictionary<ChunkBandKey, List<StationCellMeshGroup>> GroupsByChunk;
            public readonly HashSet<StationCellKey> GroundHolesSnapshot;
            public readonly bool HasGroundWindow;
            public readonly int GroundX0, GroundX1, GroundY0, GroundY1;
            public readonly int RebuiltChunkCount;

            internal StagedChunkMesh(
                List<ChunkBandKey> dirtyKeys,
                Dictionary<ChunkBandKey, List<StationCellMeshGroup>> groupsByChunk,
                HashSet<StationCellKey> groundHolesSnapshot,
                bool hasGroundWindow, int gx0, int gx1, int gy0, int gy1,
                int rebuiltChunkCount,
                Action rollback) {
                DirtyKeys = dirtyKeys;
                GroupsByChunk = groupsByChunk;
                GroundHolesSnapshot = groundHolesSnapshot;
                HasGroundWindow = hasGroundWindow;
                GroundX0 = gx0; GroundX1 = gx1; GroundY0 = gy0; GroundY1 = gy1;
                RebuiltChunkCount = rebuiltChunkCount;
                this.rollback = rollback;
            }

            public void Commit() => settled = true;

            public void Rollback() {
                if (settled) return;
                settled = true;
                rollback?.Invoke();
            }
        }

        sealed class AxisSpanCounter {
            readonly SortedDictionary<int, int> counts = new SortedDictionary<int, int>();
            int minValue;
            int maxValue;
            int total;

            public int Count => total;
            public int Min => minValue;
            public int Max => maxValue;

            public void Add(int v) {
                if (counts.TryGetValue(v, out int c)) {
                    counts[v] = c + 1;
                } else {
                    counts[v] = 1;
                    if (total == 0) {
                        minValue = maxValue = v;
                    } else {
                        if (v < minValue) minValue = v;
                        if (v > maxValue) maxValue = v;
                    }
                }
                total++;
            }

            public void Remove(int v) {
                if (!counts.TryGetValue(v, out int c)) return;
                total--;
                if (c > 1) {
                    counts[v] = c - 1;
                    return;
                }
                counts.Remove(v);
                if (total <= 0) {
                    total = 0;
                    minValue = maxValue = 0;
                    return;
                }
                if (v == minValue) {
                    foreach (var kv in counts) { minValue = kv.Key; break; }
                }
                if (v == maxValue) {
                    int last = minValue;
                    foreach (var kv in counts) last = kv.Key;
                    maxValue = last;
                }
            }
        }

        readonly Dictionary<StationCellKey, StationMeshCell> authoredCells = new Dictionary<StationCellKey, StationMeshCell>();
        readonly Dictionary<StationCellKey, StationCellShape> rawShapes = new Dictionary<StationCellKey, StationCellShape>();
        readonly HashSet<StationCellKey> voids = new HashSet<StationCellKey>();
        readonly HashSet<StationCellKey> groundHoles = new HashSet<StationCellKey>();
        readonly Dictionary<StationCellKey, StationSlopeCut> slopeCuts = new Dictionary<StationCellKey, StationSlopeCut>();
        readonly HashSet<StationCellKey> slopeFills = new HashSet<StationCellKey>();
        readonly Dictionary<StationCellKey, StationCellInset> insets = new Dictionary<StationCellKey, StationCellInset>();
        readonly HashSet<StationCellKey> hiddenCells = new HashSet<StationCellKey>();
        readonly Dictionary<StationCellKey, StationMeshCell> clippedGroundFillers = new Dictionary<StationCellKey, StationMeshCell>();
        readonly HashSet<StationCellKey> fullyClippedGround = new HashSet<StationCellKey>();
        List<PlanPoint[]> trackGroundCuts;
        readonly HashSet<StationCellKey> groundPlanKeys = new HashSet<StationCellKey>();
        MeshPlanIndex stationPlanIndex;
        MeshPlanIndex fillerPlanIndex;
        MeshPlanIndex groundPlanIndex;
        int planCellCount;
        StationGroundFaceField groundFaceField;
        IReadOnlyDictionary<StationGroundFaceKey, StationGroundFaceRecord> groundFaceFinishes;

        readonly Dictionary<long, List<int>> columnZs = new Dictionary<long, List<int>>();
        readonly Dictionary<(int cx, int cy), HashSet<StationCellKey>> chunkCells = new Dictionary<(int cx, int cy), HashSet<StationCellKey>>();
        readonly AxisSpanCounter xSpan = new AxisSpanCounter();
        readonly AxisSpanCounter ySpan = new AxisSpanCounter();
        readonly AxisSpanCounter paintedXSpan = new AxisSpanCounter();
        readonly AxisSpanCounter paintedYSpan = new AxisSpanCounter();

        StationRampOpenings.PreparedRampOpenings preparedRamps;
        int levelBase;
        int storeyHeight;
        IReadOnlyList<StationFloorDef> floors;
        bool virtualGround;
        int groundZ;
        int groundMargin;
        bool explicitGroundWindow;
        int explicitGx0, explicitGx1, explicitGy0, explicitGy1;
        bool buildCeilings;
        bool buildPlates;
        bool buildGround;
        bool omitSuspendedCeilings;
        bool isolateBandOcclusion;
        string defaultFinish;
        string rampSoffitFinish;
        Func<string, bool> usesContinuousUv;

        // Per-batch scratch caches (reset before each MeshDirtyChunks / MeshAll pass).
        readonly List<MeshSession.Profile> sections = new List<MeshSession.Profile>(2);
        readonly MeshSession.Profile[] blockProfiles = new MeshSession.Profile[16];
        readonly List<string> finishIds = new List<string>();
        readonly Dictionary<string, int> finishIndex = new Dictionary<string, int>(StringComparer.Ordinal);
        readonly List<StationCellFaceRecord> batchFaces = new List<StationCellFaceRecord>();
        readonly Dictionary<MeshSession.FaceRecordKey, int> faceRecordIndex = new Dictionary<MeshSession.FaceRecordKey, int>();
        readonly Dictionary<StationCellKey, byte> suspendedCache = new Dictionary<StationCellKey, byte>();
        readonly Dictionary<StationCellKey, byte> masonryRoofCache = new Dictionary<StationCellKey, byte>();
        readonly Stack<MeshSession.VecBuilder> builderPool = new Stack<MeshSession.VecBuilder>(16);
        List<StationCellMeshGroup> activeGroupSink;
        Action<ChunkBandKey, StationCellMeshGroup> activeChunkCallback;
        Action<ChunkBandKey, StationCellMeshGroup, StationCellMeshBuffers> activeDirectCallback;
        ChunkBandKey activeChunkKey;

        List<MeshSession.Profile> IMeshCellSource.Sections => sections;
        MeshSession.Profile[] IMeshCellSource.BlockProfiles => blockProfiles;
        public HashSet<StationCellKey> GroundHoles => groundHoles;
        public StationRampOpenings.PreparedRampOpenings PreparedRamps => preparedRamps;
        public void SyncFloorsMetadata(IReadOnlyList<StationFloorDef> nextFloors) { floors = nextFloors; }

        /// <summary>Look up a solid cell's effective meshed shape (including ramp-thinned half walls).</summary>
        public bool TryGetCellShape(StationCellKey key, out StationCellShape shape) {
            if (authoredCells.TryGetValue(key, out var cell) && cell.Solid) {
                shape = cell.Shape;
                return true;
            }
            shape = StationCellShape.Full;
            return false;
        }

        readonly StationCellSurfacePolicy.CellLookup lookup;

        StationCellMeshWorkspace() {
            lookup = TryGetRawCell;
        }

        public static StationCellMeshWorkspace Create(
            StationCellMeshInput input,
            StationRampOpenings.PreparedRampOpenings ramps = null,
            Dictionary<StationCellKey, StationCellShape> unthinnedShapes = null) {
            if (input == null) throw new ArgumentNullException(nameof(input));
            var ws = new StationCellMeshWorkspace {
                preparedRamps = ramps,
                levelBase = input.LevelBase,
                storeyHeight = input.StoreyHeight,
                floors = input.Floors,
                virtualGround = input.VirtualGround,
                groundZ = input.GroundZ,
                groundMargin = input.GroundMargin,
                explicitGroundWindow = input.HasGroundWindow,
                explicitGx0 = input.GroundX0,
                explicitGx1 = input.GroundX1,
                explicitGy0 = input.GroundY0,
                explicitGy1 = input.GroundY1,
                buildCeilings = input.BuildCeilings,
                buildPlates = input.BuildPlates,
                buildGround = input.BuildGround,
                omitSuspendedCeilings = input.OmitSuspendedCeilings,
                isolateBandOcclusion = input.IsolateBandOcclusion,
                defaultFinish = string.IsNullOrEmpty(input.DefaultFinish) ? StationFinishIds.DefaultMaterial : input.DefaultFinish,
                rampSoffitFinish = string.IsNullOrEmpty(input.RampSoffitFinish) ? "ceil.steel" : input.RampSoffitFinish,
                usesContinuousUv = input.UsesContinuousUv,
            };
            ws.FinishIndex(ws.defaultFinish);

            if (input.Voids != null) {
                foreach (var v in input.Voids) ws.AddVoidInternal(v);
            }
            if (input.Cells != null) {
                for (int i = 0; i < input.Cells.Count; i++) {
                    var c = input.Cells[i];
                    if (!c.Solid) continue;
                    var rawShape = unthinnedShapes != null && unthinnedShapes.TryGetValue(c.Key, out var rs) ? rs : c.Shape;
                    ws.SetAuthoredCellInternal(c, rawShape);
                }
            }
            if (input.GroundHoles != null) foreach (var h in input.GroundHoles) ws.groundHoles.Add(h);
            if (input.SlopeCuts != null) foreach (var kv in input.SlopeCuts) ws.slopeCuts[kv.Key] = kv.Value;
            if (input.SlopeFills != null) foreach (var f in input.SlopeFills) ws.slopeFills.Add(f);
            if (input.Insets != null) foreach (var kv in input.Insets) ws.insets[kv.Key] = kv.Value;
            if (input.HiddenCells != null) foreach (var h in input.HiddenCells) ws.hiddenCells.Add(h);
            if (input.GroundCuts != null && input.GroundCuts.Count > 0) {
                ws.trackGroundCuts = new List<PlanPoint[]>(input.GroundCuts);
            }
            ws.groundFaceField = ws.virtualGround && ws.buildGround ? input.GroundFaceField : null;
            ws.groundFaceFinishes = input.GroundFaceFinishes;
            ws.RebuildGroundClippedIndices();
            return ws;
        }

        void RefreshGroundPlanIndex() {
            groundPlanIndex = MeshPlanIndex.WithOverlay(
                stationPlanIndex != null && stationPlanIndex.HasPlans ? stationPlanIndex : null,
                fillerPlanIndex);
        }

        void RebuildGroundClippedIndices() {
            clippedGroundFillers.Clear();
            fullyClippedGround.Clear();
            fillerPlanIndex = null;
            bool hasGroundPlanOrCuts = groundPlanKeys.Count > 0 || (trackGroundCuts != null && trackGroundCuts.Count > 0);
            if (virtualGround && hasGroundPlanOrCuts) {
                GetGroundWindow(out bool hasWin, out int gx0, out int gx1, out int gy0, out int gy1);
                MeshPlanIndex.BuildClippedGroundFromPlanKeys(
                    groundPlanKeys, authoredCells, voids, trackGroundCuts, groundZ,
                    hasWin, gx0, gx1, gy0, gy1,
                    clippedGroundFillers, fullyClippedGround);
                if (clippedGroundFillers.Count > 0) {
                    fillerPlanIndex = MeshPlanIndex.Build(clippedGroundFillers.Values);
                }
            }
            RefreshGroundPlanIndex();
        }

        public void GetGroundWindow(out bool hasWindow, out int x0, out int x1, out int y0, out int y1) {
            if (!virtualGround) {
                hasWindow = false;
                x0 = x1 = y0 = y1 = 0;
                return;
            }
            hasWindow = true;
            if (explicitGroundWindow) {
                x0 = explicitGx0; x1 = explicitGx1;
                y0 = explicitGy0; y1 = explicitGy1;
                return;
            }
            int cx0 = xSpan.Count == 0 ? 0 : xSpan.Min;
            int cx1 = xSpan.Count == 0 ? 0 : xSpan.Max;
            int cy0 = ySpan.Count == 0 ? 0 : ySpan.Min;
            int cy1 = ySpan.Count == 0 ? 0 : ySpan.Max;
            x0 = cx0 - groundMargin;
            x1 = cx1 + groundMargin;
            y0 = cy0 - groundMargin;
            y1 = cy1 + groundMargin;
            if (paintedXSpan.Count > 0 && paintedYSpan.Count > 0) {
                if (paintedXSpan.Min < x0) x0 = paintedXSpan.Min;
                if (paintedXSpan.Max > x1) x1 = paintedXSpan.Max;
                if (paintedYSpan.Min < y0) y0 = paintedYSpan.Min;
                if (paintedYSpan.Max > y1) y1 = paintedYSpan.Max;
            }
        }

        /* ----------------------------------------------------- full & chunk meshing */

        public Dictionary<ChunkBandKey, List<StationCellMeshGroup>> MeshAll() {
            var allKeys = CollectAllChunkKeys();
            return MeshChunkList(allKeys);
        }

        /// <summary>
        /// Stream every chunk's meshed groups in deterministic order so a caller can upload each
        /// Unity mesh and drop its CPU staging arrays before the next chunk is meshed.
        /// </summary>
        public void ForEachChunkMesh(Action<ChunkBandKey, StationCellMeshGroup> onGroup) {
            if (onGroup == null) throw new ArgumentNullException(nameof(onGroup));
            var allKeys = CollectAllChunkKeys();
            suspendedCache.Clear();
            masonryRoofCache.Clear();
            activeGroupSink = null;
            activeChunkCallback = onGroup;
            try {
                for (int i = 0; i < allKeys.Count; i++) {
                    var ck = allKeys[i];
                    activeChunkKey = ck;
                    batchFaces.Clear();
                    faceRecordIndex.Clear();
                    if (ck.IsGround) {
                        if (buildGround && virtualGround) MeshSingleGroundChunk(ck.ChunkX, ck.ChunkY, ck.Storey);
                    } else {
                        MeshSingleBandChunk(ck.ChunkX, ck.ChunkY, ck.Storey);
                    }
                }
            } finally {
                activeChunkCallback = null;
                activeDirectCallback = null;
                activeGroupSink = null;
                batchFaces.Clear();
                faceRecordIndex.Clear();
                suspendedCache.Clear();
                masonryRoofCache.Clear();
                builderPool.Clear();
            }
        }

        /// <summary>
        /// Stream every chunk's meshed groups in deterministic order directly from the pooled vertex
        /// staging lists, skipping intermediate per-group <see cref="Vector3"/>/<see cref="Color"/>/<see cref="Vector2"/>
        /// upload arrays when the caller immediately uploads each Unity <see cref="Mesh"/>.
        /// </summary>
        public void ForEachChunkMeshDirect(Action<ChunkBandKey, StationCellMeshGroup, StationCellMeshBuffers> onGroup) {
            if (onGroup == null) throw new ArgumentNullException(nameof(onGroup));
            var allKeys = CollectAllChunkKeys();
            suspendedCache.Clear();
            masonryRoofCache.Clear();
            activeGroupSink = null;
            activeChunkCallback = null;
            activeDirectCallback = onGroup;
            try {
                for (int i = 0; i < allKeys.Count; i++) {
                    var ck = allKeys[i];
                    activeChunkKey = ck;
                    batchFaces.Clear();
                    faceRecordIndex.Clear();
                    if (ck.IsGround) {
                        if (buildGround && virtualGround) MeshSingleGroundChunk(ck.ChunkX, ck.ChunkY, ck.Storey);
                    } else {
                        MeshSingleBandChunk(ck.ChunkX, ck.ChunkY, ck.Storey);
                    }
                }
            } finally {
                activeDirectCallback = null;
                activeChunkCallback = null;
                activeGroupSink = null;
                batchFaces.Clear();
                faceRecordIndex.Clear();
                suspendedCache.Clear();
                masonryRoofCache.Clear();
                builderPool.Clear();
            }
        }

        /// <summary>
        /// Time-sliced variant of <see cref="ForEachChunkMeshDirect"/>: yields one frame
        /// whenever chunk meshing + upload exceeds <paramref name="frameBudgetMs"/> so the
        /// loading screen stays responsive while large stations build.
        /// </summary>
        public IEnumerator EnumerateChunkMeshesDirect(
            Action<ChunkBandKey, StationCellMeshGroup, StationCellMeshBuffers> onGroup,
            double frameBudgetMs = 10.0) {
            if (onGroup == null) throw new ArgumentNullException(nameof(onGroup));
            var allKeys = CollectAllChunkKeys();
            suspendedCache.Clear();
            masonryRoofCache.Clear();
            activeGroupSink = null;
            activeChunkCallback = null;
            activeDirectCallback = onGroup;
            var sw = Stopwatch.StartNew();
            try {
                for (int i = 0; i < allKeys.Count; i++) {
                    var ck = allKeys[i];
                    activeChunkKey = ck;
                    batchFaces.Clear();
                    faceRecordIndex.Clear();
                    if (ck.IsGround) {
                        if (buildGround && virtualGround) MeshSingleGroundChunk(ck.ChunkX, ck.ChunkY, ck.Storey);
                    } else {
                        MeshSingleBandChunk(ck.ChunkX, ck.ChunkY, ck.Storey);
                    }
                    if (frameBudgetMs > 0.0 && i + 1 < allKeys.Count && sw.Elapsed.TotalMilliseconds >= frameBudgetMs) {
                        yield return null;
                        sw.Restart();
                    }
                }
            } finally {
                activeDirectCallback = null;
                activeChunkCallback = null;
                activeGroupSink = null;
                batchFaces.Clear();
                faceRecordIndex.Clear();
                suspendedCache.Clear();
                masonryRoofCache.Clear();
                builderPool.Clear();
            }
        }

        /// <summary>
        /// Mesh a single 16x16 chunk band directly on demand (used by lazy cell picking so
        /// large stations avoid retaining ~250 MiB of CPU triangle arrays across all chunks).
        /// </summary>
        public void MeshSingleChunkDirect(ChunkBandKey ck, Action<StationCellMeshGroup, StationCellMeshBuffers> onGroup) {
            if (onGroup == null) throw new ArgumentNullException(nameof(onGroup));
            suspendedCache.Clear();
            masonryRoofCache.Clear();
            activeGroupSink = null;
            activeChunkCallback = null;
            activeDirectCallback = (_, group, buffers) => onGroup(group, buffers);
            activeChunkKey = ck;
            try {
                batchFaces.Clear();
                faceRecordIndex.Clear();
                if (ck.IsGround) {
                    if (buildGround && virtualGround) MeshSingleGroundChunk(ck.ChunkX, ck.ChunkY, ck.Storey);
                } else {
                    MeshSingleBandChunk(ck.ChunkX, ck.ChunkY, ck.Storey);
                }
            } finally {
                activeDirectCallback = null;
                activeChunkCallback = null;
                activeGroupSink = null;
                batchFaces.Clear();
                faceRecordIndex.Clear();
                suspendedCache.Clear();
                masonryRoofCache.Clear();
                builderPool.Clear();
            }
        }

        List<ChunkBandKey> CollectAllChunkKeys() {
            var set = new HashSet<ChunkBandKey>();
            foreach (var pair in chunkCells) {
                var cx = pair.Key.cx;
                var cy = pair.Key.cy;
                foreach (var key in pair.Value) {
                    if (hiddenCells.Contains(key) || IsGroundPassKey(key)) continue;
                    set.Add(new ChunkBandKey(cx, cy, DisplayBand(key), false));
                }
            }
            if (buildGround && virtualGround) {
                int gBand = GroundDisplayBand();
                GetGroundWindow(out bool hasWin, out int gx0, out int gx1, out int gy0, out int gy1);
                if (hasWin) {
                    int cx0 = FloorChunk(gx0), cx1 = FloorChunk(gx1);
                    int cy0 = FloorChunk(gy0), cy1 = FloorChunk(gy1);
                    for (int cx = cx0; cx <= cx1; cx += StationCellMesher.ChunkSize) {
                        for (int cy = cy0; cy <= cy1; cy += StationCellMesher.ChunkSize) {
                            set.Add(new ChunkBandKey(cx, cy, gBand, true));
                        }
                    }
                }
                foreach (var kv in authoredCells) {
                    if (kv.Key.Z == groundZ && kv.Value.Solid && !hiddenCells.Contains(kv.Key)) {
                        set.Add(new ChunkBandKey(FloorChunk(kv.Key.X), FloorChunk(kv.Key.Y), gBand, true));
                    }
                }
                if (groundFaceField != null && groundFaceField.HasAny) {
                    if (groundFaceField.Bottom != null) {
                        foreach (var ck in groundFaceField.Bottom.TilesByChunk.Keys) {
                            set.Add(new ChunkBandKey(ck.Cx, ck.Cy, gBand, true));
                        }
                    }
                    if (groundFaceField.Top != null) {
                        foreach (var ck in groundFaceField.Top.TilesByChunk.Keys) {
                            set.Add(new ChunkBandKey(ck.Cx, ck.Cy, gBand, true));
                        }
                    }
                }
            }
            var list = new List<ChunkBandKey>(set);
            list.Sort(CompareChunkKeys);
            return list;
        }

        static int CompareChunkKeys(ChunkBandKey a, ChunkBandKey b) {
            if (a.IsGround != b.IsGround) return a.IsGround ? 1 : -1;
            if (a.Storey != b.Storey) return a.Storey.CompareTo(b.Storey);
            if (a.ChunkX != b.ChunkX) return a.ChunkX.CompareTo(b.ChunkX);
            return a.ChunkY.CompareTo(b.ChunkY);
        }

        Dictionary<ChunkBandKey, List<StationCellMeshGroup>> MeshChunkList(IReadOnlyList<ChunkBandKey> keys) {
            suspendedCache.Clear();
            masonryRoofCache.Clear();
            var output = new Dictionary<ChunkBandKey, List<StationCellMeshGroup>>(keys.Count);
            var groupBuffer = new List<StationCellMeshGroup>(8);

            for (int i = 0; i < keys.Count; i++) {
                var ck = keys[i];
                batchFaces.Clear();
                faceRecordIndex.Clear();
                groupBuffer.Clear();
                activeGroupSink = groupBuffer;

                if (ck.IsGround) {
                    if (buildGround && virtualGround) MeshSingleGroundChunk(ck.ChunkX, ck.ChunkY, ck.Storey);
                } else {
                    MeshSingleBandChunk(ck.ChunkX, ck.ChunkY, ck.Storey);
                }

                output[ck] = groupBuffer.Count > 0
                    ? new List<StationCellMeshGroup>(groupBuffer)
                    : new List<StationCellMeshGroup>(0);
            }
            activeGroupSink = null;
            return output;
        }

        readonly List<StationCellKey> scratchAuthoredInBand = new List<StationCellKey>(256);
        readonly List<StationCellKey> scratchStoreyCells = new List<StationCellKey>(256);
        readonly List<StationCellKey> scratchCeilingCells = new List<StationCellKey>(64);
        readonly List<StationCellKey> scratchPlateCells = new List<StationCellKey>(64);
        readonly List<StationCellKey> scratchPlates = new List<StationCellKey>(64);

        static bool SameDoubleArray(double[] a, double[] b) {
            if (ReferenceEquals(a, b)) return true;
            if (a == null || b == null || a.Length != b.Length) return false;
            for (int i = 0; i < a.Length; i++) if (Math.Abs(a[i] - b[i]) > 1e-9) return false;
            return true;
        }

        static bool SamePatches(double[][] a, double[][] b) {
            if (ReferenceEquals(a, b)) return true;
            if (a == null || b == null || a.Length != b.Length) return false;
            for (int i = 0; i < a.Length; i++) if (!SameDoubleArray(a[i], b[i])) return false;
            return true;
        }

        static bool SameMeshCell(in StationMeshCell a, in StationMeshCell b) =>
            a.Solid == b.Solid &&
            a.Shape.Equals(b.Shape) &&
            a.Flags == b.Flags &&
            a.Finish.Equals(b.Finish) &&
            a.Axis == b.Axis &&
            a.DefaultFinish == b.DefaultFinish &&
            SameDoubleArray(a.Plan, b.Plan) &&
            SameDoubleArray(a.PlanUv, b.PlanUv) &&
            SamePatches(a.Patches, b.Patches);

        void MeshSingleBandChunk(int cx, int cy, int band) {
            if (!chunkCells.TryGetValue((cx, cy), out var set) || set.Count == 0) return;
            var authoredInBand = scratchAuthoredInBand;
            authoredInBand.Clear();
            foreach (var key in set) {
                if (hiddenCells.Contains(key)) continue;
                if (IsGroundPassKey(key)) continue;
                if (DisplayBand(key) != band) continue;
                authoredInBand.Add(key);
            }
            if (authoredInBand.Count == 0) return;
            authoredInBand.Sort(CompareCellKeys);

            var storeyCells = scratchStoreyCells;
            var ceilingCells = scratchCeilingCells;
            var plateCells = buildPlates ? scratchPlateCells : null;
            storeyCells.Clear();
            ceilingCells.Clear();
            plateCells?.Clear();

            for (int i = 0; i < authoredInBand.Count; i++) {
                var key = authoredInBand[i];
                if (IsSuspended(key)) ceilingCells.Add(key);
                else storeyCells.Add(key);
                if (buildPlates && IsFloating(key)) plateCells.Add(key);

                var fill = new StationCellKey(key.X, key.Y, key.Z + 1);
                if (slopeFills.Contains(fill)) {
                    if (IsSuspended(fill)) ceilingCells.Add(fill);
                    else storeyCells.Add(fill);
                    if (buildPlates && IsFloating(fill)) plateCells.Add(fill);
                }
            }

            RunChunkPass(cx, cy, band, storeyCells, StationSurfaceRole.Cell);
            if (ceilingCells.Count > 0 && !omitSuspendedCeilings)
                RunChunkPass(cx, cy, band, ceilingCells, StationSurfaceRole.Ceiling);
            if (buildPlates && plateCells.Count > 0) {
                var plates = scratchPlates;
                plates.Clear();
                for (int i = 0; i < plateCells.Count; i++) {
                    var key = plateCells[i];
                    plates.Add(key);
                    if (!TryGetRawCell(key, out _)) continue;
                    var fill = new StationCellKey(key.X, key.Y, key.Z + 1);
                    if (slopeFills.Contains(fill)) plates.Add(fill);
                }
                RunChunkPass(cx, cy, band, plates, StationSurfaceRole.Plate);
            }
        }

        void MeshSingleGroundChunk(int cx, int cy, int band) {
            GetGroundWindow(out bool hasWin, out int gx0, out int gx1, out int gy0, out int gy1);
            var visits = new List<StationCellKey>(256);
            if (hasWin) {
                int xStart = Math.Max(cx, gx0), xEnd = Math.Min(cx + StationCellMesher.ChunkSize - 1, gx1);
                int yStart = Math.Max(cy, gy0), yEnd = Math.Min(cy + StationCellMesher.ChunkSize - 1, gy1);
                for (int x = xStart; x <= xEnd; x++) {
                    for (int y = yStart; y <= yEnd; y++) {
                        if (IsGeneratedGround(x, y)) visits.Add(new StationCellKey(x, y, groundZ));
                    }
                }
            }
            if (chunkCells.TryGetValue((cx, cy), out var set)) {
                foreach (var key in set) {
                    if (key.Z == groundZ && authoredCells.TryGetValue(key, out var c) &&
                        c.Solid && !hiddenCells.Contains(key)) {
                        visits.Add(key);
                    }
                }
            }
            int baseCount = visits.Count;
            for (int i = 0; i < baseCount; i++) {
                var k = visits[i];
                var fill = new StationCellKey(k.X, k.Y, k.Z + 1);
                if (slopeFills.Contains(fill)) visits.Add(fill);
            }
            List<StationMeshCell> chunkFillers = null;
            if (clippedGroundFillers.Count > 0) {
                int xEnd = cx + StationCellMesher.ChunkSize - 1;
                int yEnd = cy + StationCellMesher.ChunkSize - 1;
                foreach (var filler in clippedGroundFillers.Values) {
                    if (filler.X >= cx && filler.X <= xEnd && filler.Y >= cy && filler.Y <= yEnd) {
                        (chunkFillers ??= new List<StationMeshCell>(8)).Add(filler);
                    }
                }
            }
            bool hasGroundFaceTiles = groundFaceField != null && (
                (groundFaceField.Bottom != null && groundFaceField.Bottom.TilesByChunk.ContainsKey((cx, cy))) ||
                (groundFaceField.Top != null && groundFaceField.Top.TilesByChunk.ContainsKey((cx, cy))));
            if (visits.Count == 0 && chunkFillers == null && !hasGroundFaceTiles) return;
            visits.Sort(CompareCellKeys);
            var builder = new MeshSession.ChunkBuilder(this, cx, cy, band, StationSurfaceRole.Ground);
            for (int i = 0; i < visits.Count; i++) builder.Cell(visits[i]);
            if (chunkFillers != null) {
                for (int i = 0; i < chunkFillers.Count; i++) builder.PlanFillerCell(chunkFillers[i]);
            }
            if (hasGroundFaceTiles) builder.EmitGroundFaceTiles(cx, cy);
            builder.Flush();
        }

        void RunChunkPass(int cx, int cy, int band, List<StationCellKey> visits, StationSurfaceRole role) {
            if (visits.Count == 0) return;
            var builder = new MeshSession.ChunkBuilder(this, cx, cy, band, role);
            for (int i = 0; i < visits.Count; i++) builder.Cell(visits[i]);
            builder.Flush();
        }

        static int CompareCellKeys(StationCellKey a, StationCellKey b) =>
            a.X != b.X ? a.X.CompareTo(b.X) : a.Y != b.Y ? a.Y.CompareTo(b.Y) : a.Z.CompareTo(b.Z);

        static int FloorChunk(int value) =>
            MeshSession.FloorDiv(value, StationCellMesher.ChunkSize) * StationCellMesher.ChunkSize;

        /* ------------------------------------------------ delta staging & rollback */

        public StagedChunkMesh StageDocumentDelta(
            StationDocument nextDoc,
            StationIndex nextIndex,
            StationIndexDelta delta,
            StationIndex prevIndex = null) {
            if (nextDoc == null) throw new ArgumentNullException(nameof(nextDoc));
            if (nextIndex == null) throw new ArgumentNullException(nameof(nextIndex));
            if (delta == null) throw new ArgumentNullException(nameof(delta));

            int prevLevelBase = levelBase;
            int prevStoreyHeight = storeyHeight;
            var prevFloors = floors;
            var prevRamps = preparedRamps;
            bool prevHadPlanCells = planCellCount > 0 || (trackGroundCuts != null && trackGroundCuts.Count > 0);
            var prevTrackGroundCuts = trackGroundCuts;
            var prevGroundFaceField = groundFaceField;
            var prevGroundFaceFinishes = groundFaceFinishes;
            bool prevExplicitGroundWindow = explicitGroundWindow;
            int prevExplicitGx0 = explicitGx0, prevExplicitGx1 = explicitGx1;
            int prevExplicitGy0 = explicitGy0, prevExplicitGy1 = explicitGy1;
            GetGroundWindow(out bool oldHasWin, out int oldGx0, out int oldGx1, out int oldGy0, out int oldGy1);

            var prevAuthored = new Dictionary<StationCellKey, (bool Existed, StationMeshCell Cell, StationCellShape RawShape)>();
            var prevVoids = new Dictionary<StationCellKey, bool>();
            Dictionary<StationCellKey, StationSlopeCut> prevSlopeCuts = null;
            HashSet<StationCellKey> prevSlopeFills = null;
            HashSet<StationCellKey> prevGroundHoles = null;
            Dictionary<StationCellKey, StationCellInset> prevInsets = null;
            bool groundClipRebuilt = false;

            void RecordCellUndo(StationCellKey key) {
                if (!prevAuthored.ContainsKey(key)) {
                    if (authoredCells.TryGetValue(key, out var existing)) {
                        rawShapes.TryGetValue(key, out var rs);
                        prevAuthored[key] = (true, existing, rs);
                    } else {
                        prevAuthored[key] = (false, default, default);
                    }
                }
                if (!prevVoids.ContainsKey(key)) prevVoids[key] = voids.Contains(key);
            }

            void RollbackImpl() {
                levelBase = prevLevelBase;
                storeyHeight = prevStoreyHeight;
                floors = prevFloors;
                preparedRamps = prevRamps;
                explicitGroundWindow = prevExplicitGroundWindow;
                explicitGx0 = prevExplicitGx0; explicitGx1 = prevExplicitGx1;
                explicitGy0 = prevExplicitGy0; explicitGy1 = prevExplicitGy1;
                foreach (var kv in prevAuthored) {
                    if (kv.Value.Existed) SetAuthoredCellInternal(kv.Value.Cell, kv.Value.RawShape);
                    else RemoveAuthoredCellInternal(kv.Key);
                }
                foreach (var kv in prevVoids) {
                    if (kv.Value) AddVoidInternal(kv.Key);
                    else RemoveVoidInternal(kv.Key);
                }
                if (prevSlopeCuts != null) {
                    slopeCuts.Clear();
                    foreach (var kv in prevSlopeCuts) slopeCuts[kv.Key] = kv.Value;
                }
                if (prevSlopeFills != null) {
                    slopeFills.Clear();
                    foreach (var k in prevSlopeFills) slopeFills.Add(k);
                }
                if (prevGroundHoles != null) {
                    groundHoles.Clear();
                    foreach (var k in prevGroundHoles) groundHoles.Add(k);
                }
                if (prevInsets != null) {
                    insets.Clear();
                    foreach (var kv in prevInsets) insets[kv.Key] = kv.Value;
                }
                trackGroundCuts = prevTrackGroundCuts;
                groundFaceField = prevGroundFaceField;
                groundFaceFinishes = prevGroundFaceFinishes;
                if (groundClipRebuilt) RebuildGroundClippedIndices();
                else RefreshGroundPlanIndex();
            }

            try {
                bool gridShifted = nextDoc.LevelBase != levelBase || nextDoc.StoreyHeight != storeyHeight ||
                    !StationFloors.SequenceEqual(nextDoc.Floors, floors);
                levelBase = nextDoc.LevelBase;
                storeyHeight = nextDoc.StoreyHeight;
                floors = nextDoc.Floors;

                var dirtyCoords = new HashSet<StationCellKey>();
                var dirtyPlateColumns = buildPlates ? new HashSet<(int X, int Y)>() : null;
                var prevPlateMinBand = buildPlates ? new Dictionary<(int X, int Y), int>() : null;

                void NoteDirtyCoord(StationCellKey key) {
                    dirtyCoords.Add(key);
                    if (buildPlates && prevPlateMinBand.TryAdd((key.X, key.Y), MinBandInColumn(key.X, key.Y))) {
                        dirtyPlateColumns.Add((key.X, key.Y));
                    }
                }

                // Check whether any module change affects ground holes, slope cuts, ramp thinning, or PSD insets.
                bool rampOrExitChanged = false;
                bool trackOrWalkwayChanged = false;
                bool exitChanged = false;
                bool psdModuleChanged = false;
                List<ModuleFacts> touchedRamps = null;
                List<StationModuleRecord> touchedExits = null;
                static bool IsHeadhouseExit(StationModuleRecord m) {
                    if (m == null) return false;
                    var style = m.Config.Text("style");
                    return !string.Equals(style, "virtual", StringComparison.Ordinal) &&
                           !string.Equals(style, "doorway", StringComparison.Ordinal);
                }
                for (int i = 0; i < delta.RemovedModules.Count; i++) {
                    if (prevIndex != null) {
                        var oldMod = prevIndex.GetModule(delta.RemovedModules[i]);
                        string t = oldMod?.Type;
                        if (t == "stair" || t == "escalator" || t == "lift") {
                            rampOrExitChanged = true;
                            if (oldMod.Facts != null) (touchedRamps ??= new List<ModuleFacts>(2)).Add(oldMod.Facts);
                        } else if (t == "exit") {
                            if (IsHeadhouseExit(oldMod)) {
                                rampOrExitChanged = true;
                                exitChanged = true;
                                (touchedExits ??= new List<StationModuleRecord>(2)).Add(oldMod);
                            }
                        } else if (t == "track" || t == "walkway") {
                            trackOrWalkwayChanged = true;
                        }
                        if (t == "platform-edge")
                            psdModuleChanged = true;
                    } else {
                        rampOrExitChanged = true;
                        trackOrWalkwayChanged = true;
                        exitChanged = true;
                        psdModuleChanged = true;
                    }
                }
                for (int i = 0; i < delta.ChangedModules.Count; i++) {
                    var mod = delta.ChangedModules[i];
                    string t = mod.Type;
                    if (t == "stair" || t == "escalator" || t == "lift") {
                        rampOrExitChanged = true;
                        if (mod.Facts != null) (touchedRamps ??= new List<ModuleFacts>(2)).Add(mod.Facts);
                        if (prevIndex != null && prevIndex.TryGetModule(mod.Id, out var prevMod) && prevMod?.Facts != null) {
                            (touchedRamps ??= new List<ModuleFacts>(2)).Add(prevMod.Facts);
                        }
                    } else if (t == "exit") {
                        StationModuleRecord prevMod = null;
                        if (prevIndex != null) prevIndex.TryGetModule(mod.Id, out prevMod);
                        if (IsHeadhouseExit(mod) || IsHeadhouseExit(prevMod)) {
                            rampOrExitChanged = true;
                            exitChanged = true;
                            if (IsHeadhouseExit(mod)) (touchedExits ??= new List<StationModuleRecord>(2)).Add(mod);
                            if (IsHeadhouseExit(prevMod)) (touchedExits ??= new List<StationModuleRecord>(2)).Add(prevMod);
                        }
                    } else if (t == "track" || t == "walkway") {
                        trackOrWalkwayChanged = true;
                    }
                    if (t == "platform-edge")
                        psdModuleChanged = true;
                }

                if (rampOrExitChanged) {
                    preparedRamps = StationRampOpenings.PrepareOpenings(nextIndex);
                }

                // 1. Apply cell removals and writes.
                for (int i = 0; i < delta.RemovedCells.Count; i++) {
                    var key = delta.RemovedCells[i];
                    NoteDirtyCoord(key);
                    RecordCellUndo(key);
                    RemoveAuthoredCellInternal(key);
                    RemoveVoidInternal(key);
                }

                for (int i = 0; i < delta.ChangedCells.Count; i++) {
                    var record = delta.ChangedCells[i];
                    var key = record.Key;
                    if (!record.IsSolid) {
                        if (!authoredCells.ContainsKey(key) && voids.Contains(key)) continue;
                        NoteDirtyCoord(key);
                        RecordCellUndo(key);
                        RemoveAuthoredCellInternal(key);
                        AddVoidInternal(key);
                    } else {
                        var rawShape = StationCellRules.ShapeOf(record.Tags);
                        var meshCell = BuildMeshCell(record, rawShape, preparedRamps);
                        if (!voids.Contains(key) &&
                            authoredCells.TryGetValue(key, out var prevCell) &&
                            rawShapes.TryGetValue(key, out var prevRaw) &&
                            prevRaw.Equals(rawShape) &&
                            SameMeshCell(prevCell, meshCell)) {
                            continue;
                        }
                        NoteDirtyCoord(key);
                        RecordCellUndo(key);
                        RemoveVoidInternal(key);
                        SetAuthoredCellInternal(meshCell, rawShape);
                    }
                }

                // 2. Update module-derived SlopeCuts, ThinCells, GroundHoles, Insets, or local SlopeFills.
                if (rampOrExitChanged) {
                    prevSlopeCuts = new Dictionary<StationCellKey, StationSlopeCut>(slopeCuts);
                    prevSlopeFills = new HashSet<StationCellKey>(slopeFills);
                    prevGroundHoles = new HashSet<StationCellKey>(groundHoles);

                    var nextCuts = preparedRamps.SlopeCuts;
                    var dirtySlopeKeys = new HashSet<StationCellKey>();
                    foreach (var kv in slopeCuts) {
                        if (!nextCuts.TryGetValue(kv.Key, out var nxt) || !SameSlopeCut(kv.Value, nxt)) {
                            NoteDirtyCoord(kv.Key);
                            dirtySlopeKeys.Add(kv.Key);
                        }
                    }
                    foreach (var kv in nextCuts) {
                        if (!slopeCuts.TryGetValue(kv.Key, out var cur) || !SameSlopeCut(cur, kv.Value)) {
                            NoteDirtyCoord(kv.Key);
                            dirtySlopeKeys.Add(kv.Key);
                        }
                    }
                    slopeCuts.Clear();
                    foreach (var kv in nextCuts) slopeCuts[kv.Key] = kv.Value;

                    // Recompute SlopeFills across nextCuts (bounded by number of slope cuts, ~50-300).
                    var nextFills = new HashSet<StationCellKey>();
                    foreach (var pair in slopeCuts) {
                        var cut = pair.Value;
                        if (cut == null || cut.OwnBody || cut.NoFill) continue;
                        var k = pair.Key;
                        if (authoredCells.ContainsKey(k)) continue;
                        if (!authoredCells.ContainsKey(new StationCellKey(k.X, k.Y, k.Z - 1))) continue;
                        nextFills.Add(k);
                    }
                    foreach (var oldFill in slopeFills) if (!nextFills.Contains(oldFill)) NoteDirtyCoord(oldFill);
                    foreach (var newFill in nextFills) if (!slopeFills.Contains(newFill)) NoteDirtyCoord(newFill);
                    slopeFills.Clear();
                    foreach (var f in nextFills) slopeFills.Add(f);

                    // Re-evaluate RampThinCells only inside the tight AABBs of delta-touched ramps/exits
                    // (plus any cells whose slope cut changed) instead of scanning all authored cells.
                    var toUpdateThin = new List<(StationMeshCell Cell, StationCellShape RawShape)>();
                    if (prevIndex != null && (!exitChanged || touchedExits != null)) {
                        var thinCandidates = new HashSet<StationCellKey>(dirtySlopeKeys);
                        if (touchedRamps != null) {
                            for (int i = 0; i < touchedRamps.Count; i++) {
                                StationRampOpenings.CollectThinCandidateCells(touchedRamps[i], thinCandidates);
                            }
                        }
                        if (touchedExits != null) {
                            for (int i = 0; i < touchedExits.Count; i++) {
                                var ex = touchedExits[i];
                                int span = Math.Max(4, Math.Max(ex.Width, ex.Depth) + 4);
                                int x0 = ex.X - span, x1 = ex.X + span;
                                int y0 = ex.Y - span, y1 = ex.Y + span;
                                int z0 = ex.Z - 6, z1 = ex.Z + 6;
                                for (int z = z0; z <= z1; z++) {
                                    for (int y = y0; y <= y1; y++) {
                                        for (int x = x0; x <= x1; x++) {
                                            thinCandidates.Add(new StationCellKey(x, y, z));
                                        }
                                    }
                                }
                            }
                        }
                        foreach (var k in thinCandidates) {
                            if (!rawShapes.TryGetValue(k, out var raw) || raw.Kind != StationShapeKind.Full) continue;
                            if (!authoredCells.TryGetValue(k, out var cur)) continue;
                            var probe = cur;
                            probe.Shape = StationCellShape.Full;
                            var nextShape = preparedRamps != null && preparedRamps.TryComputeThinSide(probe, out var side)
                                ? StationCellShape.Half(side)
                                : StationCellShape.Full;
                            if (!cur.Shape.Equals(nextShape)) {
                                probe.Shape = nextShape;
                                toUpdateThin.Add((probe, raw));
                            }
                        }
                    } else {
                        foreach (var kv in rawShapes) {
                            if (kv.Value.Kind != StationShapeKind.Full) continue;
                            if (!authoredCells.TryGetValue(kv.Key, out var cur)) continue;
                            var probe = cur;
                            probe.Shape = StationCellShape.Full;
                            var nextShape = preparedRamps != null && preparedRamps.TryComputeThinSide(probe, out var side)
                                ? StationCellShape.Half(side)
                                : StationCellShape.Full;
                            if (!cur.Shape.Equals(nextShape)) {
                                probe.Shape = nextShape;
                                toUpdateThin.Add((probe, kv.Value));
                            }
                        }
                    }
                    for (int i = 0; i < toUpdateThin.Count; i++) {
                        var item = toUpdateThin[i];
                        NoteDirtyCoord(item.Cell.Key);
                        RecordCellUndo(item.Cell.Key);
                        SetAuthoredCellInternal(item.Cell, item.RawShape);
                    }

                    // Recompute GroundHoles from tracks, exits, and ramps.
                    var nextHoles = ComputeGroundHoles(nextIndex, preparedRamps, groundZ);
                    foreach (var oldHole in groundHoles) if (!nextHoles.Contains(oldHole)) NoteDirtyCoord(oldHole);
                    foreach (var newHole in nextHoles) if (!groundHoles.Contains(newHole)) NoteDirtyCoord(newHole);
                    groundHoles.Clear();
                    foreach (var h in nextHoles) groundHoles.Add(h);
                } else {
                    if (trackOrWalkwayChanged) {
                        prevGroundHoles = new HashSet<StationCellKey>(groundHoles);
                        var nextHoles = ComputeGroundHoles(nextIndex, preparedRamps, groundZ);
                        foreach (var oldHole in groundHoles) if (!nextHoles.Contains(oldHole)) NoteDirtyCoord(oldHole);
                        foreach (var newHole in nextHoles) if (!groundHoles.Contains(newHole)) NoteDirtyCoord(newHole);
                        groundHoles.Clear();
                        foreach (var h in nextHoles) groundHoles.Add(h);
                    }
                    // Pure cell delta: SlopeFills can only change at dirty cell `k` or `k + (0,0,1)`.
                    var fillCandidates = new List<StationCellKey>((delta.RemovedCells.Count + delta.ChangedCells.Count) * 2);
                    for (int i = 0; i < delta.RemovedCells.Count; i++) {
                        var k = delta.RemovedCells[i];
                        fillCandidates.Add(k);
                        fillCandidates.Add(new StationCellKey(k.X, k.Y, k.Z + 1));
                    }
                    for (int i = 0; i < delta.ChangedCells.Count; i++) {
                        var k = delta.ChangedCells[i].Key;
                        fillCandidates.Add(k);
                        fillCandidates.Add(new StationCellKey(k.X, k.Y, k.Z + 1));
                    }
                    for (int i = 0; i < fillCandidates.Count; i++) {
                        var fk = fillCandidates[i];
                        bool shouldFill = slopeCuts.TryGetValue(fk, out var cut) &&
                                          cut != null && !cut.OwnBody && !cut.NoFill &&
                                          !authoredCells.ContainsKey(fk) &&
                                          authoredCells.ContainsKey(new StationCellKey(fk.X, fk.Y, fk.Z - 1));
                        bool wasFilled = slopeFills.Contains(fk);
                        if (shouldFill != wasFilled) {
                            prevSlopeFills ??= new HashSet<StationCellKey>(slopeFills);
                            if (shouldFill) slopeFills.Add(fk);
                            else slopeFills.Remove(fk);
                            NoteDirtyCoord(fk);
                        }
                    }
                }

                if (psdModuleChanged) {
                    var nextInsets = StationPlatformInsets.For(nextIndex.ModulesOfType("platform-edge"));
                    bool anyDiff = nextInsets.Count != insets.Count;
                    if (!anyDiff) {
                        foreach (var kv in nextInsets) {
                            if (!insets.TryGetValue(kv.Key, out var cur) || !SameInset(cur, kv.Value)) { anyDiff = true; break; }
                        }
                    }
                    if (anyDiff) {
                        prevInsets = new Dictionary<StationCellKey, StationCellInset>(insets);
                        foreach (var kv in insets) if (!nextInsets.TryGetValue(kv.Key, out var nxt) || !SameInset(kv.Value, nxt)) NoteDirtyCoord(kv.Key);
                        foreach (var kv in nextInsets) if (!insets.TryGetValue(kv.Key, out var cur) || !SameInset(kv.Value, cur)) NoteDirtyCoord(kv.Key);
                        insets.Clear();
                        foreach (var kv in nextInsets) insets[kv.Key] = kv.Value;
                    }
                }

                if (virtualGround) {
                    nextIndex.GetPaddedGroundWindow(groundMargin, out int nextGx0, out int nextGy0, out int nextGx1, out int nextGy1);
                    explicitGroundWindow = true;
                    explicitGx0 = nextGx0;
                    explicitGx1 = nextGx1;
                    explicitGy0 = nextGy0;
                    explicitGy1 = nextGy1;
                }
                GetGroundWindow(out bool newHasWin, out int newGx0, out int newGx1, out int newGy0, out int newGy1);

                bool trackCutsChanged = false;
                if (trackOrWalkwayChanged) {
                    trackGroundCuts = StationCellMesher.ComputeTrackGroundCuts(nextIndex.ModulesOfType("track"), groundZ);
                    trackCutsChanged = (prevTrackGroundCuts != null && prevTrackGroundCuts.Count > 0) ||
                                       (trackGroundCuts != null && trackGroundCuts.Count > 0);
                }
                bool anyPlanCellsNow = planCellCount > 0 || (trackGroundCuts != null && trackGroundCuts.Count > 0);
                bool groundWindowChanged = virtualGround &&
                    (oldHasWin != newHasWin || oldGx0 != newGx0 || oldGx1 != newGx1 || oldGy0 != newGy0 || oldGy1 != newGy1);
                bool groundCellTouched = false;
                if (prevAuthored.Count > 0) {
                    foreach (var kv in prevAuthored) {
                        if (kv.Key.Z == groundZ) { groundCellTouched = true; break; }
                    }
                }
                if (!groundCellTouched && prevVoids.Count > 0) {
                    foreach (var kv in prevVoids) {
                        if (kv.Key.Z == groundZ) { groundCellTouched = true; break; }
                    }
                }
                bool hadGroundClip = clippedGroundFillers.Count > 0 || fullyClippedGround.Count > 0;
                bool hasGroundClipInput = groundPlanKeys.Count > 0 || (trackGroundCuts != null && trackGroundCuts.Count > 0);
                if ((groundCellTouched || trackCutsChanged || groundWindowChanged) && (hadGroundClip || hasGroundClipInput)) {
                    var oldFillerKeys = clippedGroundFillers.Count > 0 ? new HashSet<StationCellKey>(clippedGroundFillers.Keys) : null;
                    var oldClippedKeys = fullyClippedGround.Count > 0 ? new HashSet<StationCellKey>(fullyClippedGround) : null;
                    groundClipRebuilt = true;
                    RebuildGroundClippedIndices();
                    if (oldFillerKeys != null) {
                        foreach (var k in oldFillerKeys) if (!clippedGroundFillers.ContainsKey(k)) NoteDirtyCoord(k);
                    }
                    foreach (var k in clippedGroundFillers.Keys) {
                        if (oldFillerKeys == null || !oldFillerKeys.Contains(k)) NoteDirtyCoord(k);
                    }
                    if (oldClippedKeys != null) {
                        foreach (var k in oldClippedKeys) if (!fullyClippedGround.Contains(k)) NoteDirtyCoord(k);
                    }
                    foreach (var k in fullyClippedGround) {
                        if (oldClippedKeys == null || !oldClippedKeys.Contains(k)) NoteDirtyCoord(k);
                    }
                } else {
                    RefreshGroundPlanIndex();
                }

                groundFaceField = virtualGround && buildGround ? nextIndex.GroundFaceField : null;
                groundFaceFinishes = nextIndex.GroundFaceMap;
                bool gfFieldChanged = !ReferenceEquals(prevGroundFaceField, groundFaceField);

                // 3. Expand dirty coordinates into dirty ChunkBandKeys.
                List<ChunkBandKey> dirtyChunkKeys;
                if (gridShifted) {
                    dirtyChunkKeys = CollectAllChunkKeys();
                } else {
                    var dirtySet = new HashSet<ChunkBandKey>();
                    int step = Math.Max(1, storeyHeight);
                    foreach (var p in dirtyCoords) {
                        int b1 = StoreyBand(p.Z);
                        int bandH = BandHeight(b1);
                        int rise = p.Z - b1;
                        // A boundary course can change a ceiling or a roof cap one band below,
                        // even when that upper course is hidden in the view.
                        bool affectsBelow = rise <= 1;
                        // Edits lower in a column can also change whether its top course
                        // occludes the next storey's bottom face.
                        bool affectsAbove = rise >= bandH - 2 ||
                                            (buildCeilings && HasAnyCell(p.X, p.Y, b1 + bandH - 1));
                        int b0 = affectsBelow ? StoreyBand(b1 - 1) : b1;
                        int b2 = affectsAbove ? StoreyBand(b1 + bandH) : b1;
                        // Ground AO reads one course below grade and two above. A cell
                        // in that range can change ceiling class after a floor/clearance
                        // edit in its band or an edit one course above it.
                        int groundReadMin = buildCeilings ? StoreyBand(groundZ - 1) : groundZ - 1;
                        int groundReadMax = buildCeilings ? groundZ + 3 : groundZ + 2;
                        bool touchesGround = virtualGround && buildGround && p.Z >= groundReadMin && p.Z <= groundReadMax;
                        int gBand = GroundDisplayBand();

                        // Ceiling classification reads one horizontal neighbour, then that
                        // cell's visibility can expose faces one more cell out. A roof
                        // cap reads a one-cell halo and never changes neighbour occlusion.
                        bool nearPlan = (prevHadPlanCells || anyPlanCellsNow) &&
                            ((prevAuthored.TryGetValue(p, out var prevInfo) && prevInfo.Existed && prevInfo.Cell.HasPlan) ||
                             (stationPlanIndex != null && (stationPlanIndex.HasPlanNear(p.X, p.Y, p.Z) ||
                                 stationPlanIndex.HasPlanNear(p.X, p.Y, p.Z + 1) ||
                                 stationPlanIndex.HasPlanNear(p.X, p.Y, p.Z - 1))) ||
                             (p.Z == groundZ && fillerPlanIndex != null && fillerPlanIndex.HasPlanNear(p.X, p.Y, p.Z)));
                        int xyRadius = nearPlan
                            ? 3
                            : ((buildCeilings && (rise >= 3 || rise == 0)) ? 2 : 1);
                        int cxMin = FloorChunk(p.X - xyRadius), cxMax = FloorChunk(p.X + xyRadius);
                        int cyMin = FloorChunk(p.Y - xyRadius), cyMax = FloorChunk(p.Y + xyRadius);
                        for (int cx = cxMin; cx <= cxMax; cx += StationCellMesher.ChunkSize) {
                            for (int cy = cyMin; cy <= cyMax; cy += StationCellMesher.ChunkSize) {
                                dirtySet.Add(new ChunkBandKey(cx, cy, b1, false));
                                if (b0 != b1) dirtySet.Add(new ChunkBandKey(cx, cy, b0, false));
                                if (b2 != b1 && b2 != b0) dirtySet.Add(new ChunkBandKey(cx, cy, b2, false));
                                if (touchesGround) dirtySet.Add(new ChunkBandKey(cx, cy, gBand, true));
                            }
                        }
                    }

                    if (buildPlates && dirtyPlateColumns != null) {
                        foreach (var col in dirtyPlateColumns) {
                            int oldMin = prevPlateMinBand[col];
                            int newMin = MinBandInColumn(col.X, col.Y);
                            if (oldMin == newMin) continue;
                            int cxMin = FloorChunk(col.X - 1), cxMax = FloorChunk(col.X + 1);
                            int cyMin = FloorChunk(col.Y - 1), cyMax = FloorChunk(col.Y + 1);
                            for (int cx = cxMin; cx <= cxMax; cx += StationCellMesher.ChunkSize) {
                                for (int cy = cyMin; cy <= cyMax; cy += StationCellMesher.ChunkSize) {
                                    if (oldMin != int.MaxValue) dirtySet.Add(new ChunkBandKey(cx, cy, oldMin, false));
                                    if (newMin != int.MaxValue) dirtySet.Add(new ChunkBandKey(cx, cy, newMin, false));
                                }
                            }
                        }
                    }

                    // Ground window perimeter diff when station XY bounds changed:
                    // only dirty the strip(s) along edges that actually moved (with 2-cell AO halo).
                    if (virtualGround && (oldHasWin != newHasWin || oldGx0 != newGx0 || oldGx1 != newGx1 || oldGy0 != newGy0 || oldGy1 != newGy1)) {
                        int gBand = GroundDisplayBand();
                        int rawGroundBand = StoreyBand(groundZ);
                        int gBelow = StoreyBand(rawGroundBand - 1);
                        int gAbove = StoreyBand(rawGroundBand + BandHeight(rawGroundBand));
                        if (oldHasWin && newHasWin) {
                            int uX0 = Math.Min(oldGx0, newGx0) - 2, uX1 = Math.Max(oldGx1, newGx1) + 2;
                            int uY0 = Math.Min(oldGy0, newGy0) - 2, uY1 = Math.Max(oldGy1, newGy1) + 2;
                            void DirtyGroundStrip(int sx0, int sx1, int sy0, int sy1) {
                                int cx0 = FloorChunk(sx0), cx1 = FloorChunk(sx1);
                                int cy0 = FloorChunk(sy0), cy1 = FloorChunk(sy1);
                                for (int cx = cx0; cx <= cx1; cx += StationCellMesher.ChunkSize) {
                                    for (int cy = cy0; cy <= cy1; cy += StationCellMesher.ChunkSize) {
                                        if (buildGround) dirtySet.Add(new ChunkBandKey(cx, cy, gBand, true));
                                        if (chunkCells.ContainsKey((cx, cy))) {
                                            dirtySet.Add(new ChunkBandKey(cx, cy, gBand, false));
                                            if (gBelow != gBand) dirtySet.Add(new ChunkBandKey(cx, cy, gBelow, false));
                                            if (gAbove != gBand) dirtySet.Add(new ChunkBandKey(cx, cy, gAbove, false));
                                        }
                                    }
                                }
                            }
                            if (oldGx0 != newGx0) DirtyGroundStrip(Math.Min(oldGx0, newGx0) - 2, Math.Max(oldGx0, newGx0) + 2, uY0, uY1);
                            if (oldGx1 != newGx1) DirtyGroundStrip(Math.Min(oldGx1, newGx1) - 2, Math.Max(oldGx1, newGx1) + 2, uY0, uY1);
                            if (oldGy0 != newGy0) DirtyGroundStrip(uX0, uX1, Math.Min(oldGy0, newGy0) - 2, Math.Max(oldGy0, newGy0) + 2);
                            if (oldGy1 != newGy1) DirtyGroundStrip(uX0, uX1, Math.Min(oldGy1, newGy1) - 2, Math.Max(oldGy1, newGy1) + 2);
                        } else {
                            foreach (var ck in CollectAllChunkKeys()) dirtySet.Add(ck);
                        }
                    }

                    // Derived oriented z = 0 ground-face finish edits and field changes.
                    if (virtualGround && buildGround) {
                        int gBandGf = GroundDisplayBand();
                        void DirtyGroundWorldHalo(double wx, double wy, int radius) {
                            int ix = (int)Math.Floor(wx);
                            int iy = (int)Math.Floor(wy);
                            int cx0 = FloorChunk(ix - radius), cx1 = FloorChunk(ix + radius);
                            int cy0 = FloorChunk(iy - radius), cy1 = FloorChunk(iy + radius);
                            for (int cx = cx0; cx <= cx1; cx += StationCellMesher.ChunkSize) {
                                for (int cy = cy0; cy <= cy1; cy += StationCellMesher.ChunkSize) {
                                    dirtySet.Add(new ChunkBandKey(cx, cy, gBandGf, true));
                                }
                            }
                        }
                        for (int i = 0; i < delta.RemovedGroundFaces.Count; i++) {
                            var gk = delta.RemovedGroundFaces[i];
                            StationBlockAxis.OrientedCellCenter(gk.X, gk.Y, gk.Axis, out double wx, out double wy);
                            DirtyGroundWorldHalo(wx, wy, 2);
                        }
                        for (int i = 0; i < delta.ChangedGroundFaces.Count; i++) {
                            var gr = delta.ChangedGroundFaces[i];
                            StationBlockAxis.OrientedCellCenter(gr.X, gr.Y, gr.Axis, out double wx, out double wy);
                            DirtyGroundWorldHalo(wx, wy, 2);
                        }
                        if (gfFieldChanged) {
                            DirtyChangedGroundFaceLayerChunks(prevGroundFaceField?.Bottom, groundFaceField?.Bottom, gBandGf, dirtySet);
                            DirtyChangedGroundFaceLayerChunks(prevGroundFaceField?.Top, groundFaceField?.Top, gBandGf, dirtySet);
                        }
                    }

                    dirtyChunkKeys = new List<ChunkBandKey>(dirtySet);
                    dirtyChunkKeys.Sort(CompareChunkKeys);
                }

                var groupsByChunk = MeshChunkList(dirtyChunkKeys);
                var holesCopy = prevGroundHoles != null ? new HashSet<StationCellKey>(groundHoles) : null;
                return new StagedChunkMesh(
                    dirtyChunkKeys,
                    groupsByChunk,
                    holesCopy,
                    newHasWin, newGx0, newGx1, newGy0, newGy1,
                    dirtyChunkKeys.Count,
                    RollbackImpl);
            } catch {
                RollbackImpl();
                throw;
            }
        }

        public static StationMeshCell BuildMeshCell(
            StationCellRecord cell,
            StationCellShape rawShape,
            StationRampOpenings.PreparedRampOpenings ramps) {
            var tags = cell.Tags;
            var flags = StationMeshCellFlags.None;
            if (StationCellRules.IsWallBlock(tags)) flags |= StationMeshCellFlags.Wall;
            if (cell.HasTag("suspended-ceiling")) flags |= StationMeshCellFlags.SuspendedCeiling;
            if (cell.HasTag("opening-ceiling")) flags |= StationMeshCellFlags.OpeningCeiling;
            if (cell.HasTag("painted-ground")) flags |= StationMeshCellFlags.PaintedGround;
            var meshCell = new StationMeshCell {
                X = cell.X, Y = cell.Y, Z = cell.Z, Solid = true,
                Shape = rawShape,
                Flags = flags,
                Finish = StationFinishSet.FromRecord(cell),
                Axis = cell.Axis,
                Plan = cell.Plan,
                PlanUv = cell.PlanUv,
                Patches = cell.Patches,
            };
            if (rawShape.Kind == StationShapeKind.Full && ramps != null && ramps.TryComputeThinSide(meshCell, out var thinSide)) {
                meshCell.Shape = StationCellShape.Half(thinSide);
            }
            return meshCell;
        }

        static List<ModuleFacts> CollectStructuralFacts(StationIndex index) {
            var list = new List<ModuleFacts>();
            void AddType(string type) {
                var mods = index.ModulesOfType(type);
                for (int i = 0; i < mods.Count; i++) {
                    if (mods[i]?.Facts != null) list.Add(mods[i].Facts);
                }
            }
            AddType("exit");
            AddType("stair");
            AddType("escalator");
            AddType("walkway");
            AddType("lift");
            return list;
        }

        public static HashSet<StationCellKey> ComputeGroundHoles(
            StationIndex index,
            StationRampOpenings.PreparedRampOpenings ramps,
            int groundLevel) {
            var holes = new HashSet<StationCellKey>();
            var tracks = index.ModulesOfType("track");
            for (int i = 0; i < tracks.Count; i++) {
                var module = tracks[i];
                if (StationFootprints.TrackCutsGround(module, groundLevel)) {
                    foreach (var pt in StationTunnelRules.Footprint(module)) {
                        holes.Add(new StationCellKey(
                            (int)Math.Round(pt.X, MidpointRounding.AwayFromZero),
                            (int)Math.Round(pt.Y, MidpointRounding.AwayFromZero),
                            groundLevel));
                    }
                }
            }
            var exits = index.ModulesOfType("exit");
            for (int i = 0; i < exits.Count; i++) {
                var module = exits[i];
                var style = module.Config.Text("style");
                if (module.Z == groundLevel &&
                    !string.Equals(style, "doorway", StringComparison.Ordinal) &&
                    !string.Equals(style, "virtual", StringComparison.Ordinal)) {
                    foreach (var cell in StationFootprints.ExitOpeningCells(index.Document.Modules, module, groundLevel))
                        holes.Add(new StationCellKey((int)cell.X, (int)cell.Y, groundLevel));
                }
            }
            if (ramps != null) {
                foreach (var hole in ramps.AtLevel(groundLevel)) holes.Add(hole);
            }
            return holes;
        }

        static bool SameGroundFaceTileList(List<StationGroundFaceTile> a, List<StationGroundFaceTile> b) {
            if (ReferenceEquals(a, b)) return true;
            if (a == null || b == null || a.Count != b.Count) return false;
            for (int i = 0; i < a.Count; i++) {
                var ta = a[i];
                var tb = b[i];
                if (ta.Key != tb.Key || !SamePatches(ta.Patches, tb.Patches)) return false;
            }
            return true;
        }

        static void DirtyChangedGroundFaceLayerChunks(
            StationGroundFaceLayer prevLayer,
            StationGroundFaceLayer nextLayer,
            int gBand,
            HashSet<ChunkBandKey> dirtySet) {
            if (ReferenceEquals(prevLayer, nextLayer)) return;
            void AddChunkWithHalo(int cx, int cy) {
                dirtySet.Add(new ChunkBandKey(cx, cy, gBand, true));
                // Include immediate neighbor chunks because a derived tile whose centroid sits
                // inside (cx, cy) can clip 0° cells across the chunk border.
                dirtySet.Add(new ChunkBandKey(cx - StationCellMesher.ChunkSize, cy, gBand, true));
                dirtySet.Add(new ChunkBandKey(cx + StationCellMesher.ChunkSize, cy, gBand, true));
                dirtySet.Add(new ChunkBandKey(cx, cy - StationCellMesher.ChunkSize, gBand, true));
                dirtySet.Add(new ChunkBandKey(cx, cy + StationCellMesher.ChunkSize, gBand, true));
            }
            if (prevLayer != null) {
                foreach (var kv in prevLayer.TilesByChunk) {
                    if (nextLayer == null || !nextLayer.TilesByChunk.TryGetValue(kv.Key, out var nextTiles) ||
                        !SameGroundFaceTileList(kv.Value, nextTiles)) {
                        AddChunkWithHalo(kv.Key.Cx, kv.Key.Cy);
                    }
                }
            }
            if (nextLayer != null) {
                foreach (var kv in nextLayer.TilesByChunk) {
                    if (prevLayer == null || !prevLayer.TilesByChunk.ContainsKey(kv.Key)) {
                        AddChunkWithHalo(kv.Key.Cx, kv.Key.Cy);
                    }
                }
            }
        }

        static bool SameInset(StationCellInset a, StationCellInset b) =>
            a.X0 == b.X0 && a.X1 == b.X1 && a.Y0 == b.Y0 && a.Y1 == b.Y1;

        static bool SameSlopeCut(StationSlopeCut a, StationSlopeCut b) {
            if (ReferenceEquals(a, b)) return true;
            if (a == null || b == null) return false;
            if (a.Axis != b.Axis || a.Lo != b.Lo || a.Hi != b.Hi ||
                a.HasBase != b.HasBase || a.Base != b.Base ||
                a.HasHalf != b.HasHalf || a.Half != b.Half ||
                a.NoFill != b.NoFill || a.OwnBody != b.OwnBody ||
                !string.Equals(a.Finish, b.Finish, StringComparison.Ordinal)) return false;
            var pa = a.PatchList;
            var pb = b.PatchList;
            if (pa.Count != pb.Count) return false;
            for (int i = 0; i < pa.Count; i++) {
                var x = pa[i];
                var y = pb[i];
                if (x.Axis != y.Axis || x.Lo != y.Lo || x.Hi != y.Hi ||
                    x.HasBase != y.HasBase || x.Base != y.Base ||
                    x.X0 != y.X0 || x.X1 != y.X1 || x.Y0 != y.Y0 || x.Y1 != y.Y1) return false;
            }
            return true;
        }

        /* ------------------------------------------------- internal state mutation */

        bool IsPaintedGroundCell(StationMeshCell cell) =>
            cell.Solid && cell.Z == groundZ && (cell.Flags & StationMeshCellFlags.PaintedGround) != 0;

        void SetAuthoredCellInternal(StationMeshCell cell, StationCellShape rawShape) {
            var key = cell.Key;
            bool nowPainted = IsPaintedGroundCell(cell);
            bool existed = authoredCells.TryGetValue(key, out var previous);
            authoredCells[key] = cell;
            rawShapes[key] = rawShape;
            if (!existed) {
                if (cell.HasPlan) {
                    planCellCount++;
                    if (key.Z == groundZ) groundPlanKeys.Add(key);
                    stationPlanIndex ??= new MeshPlanIndex();
                    stationPlanIndex.Upsert(cell);
                }
                if (nowPainted) {
                    paintedXSpan.Add(key.X);
                    paintedYSpan.Add(key.Y);
                } else {
                    xSpan.Add(key.X);
                    ySpan.Add(key.Y);
                }
                long col = PackColumn(key.X, key.Y);
                if (!columnZs.TryGetValue(col, out var zs)) {
                    columnZs[col] = zs = new List<int>(4) { key.Z };
                } else {
                    int idx = zs.BinarySearch(key.Z);
                    if (idx < 0) zs.Insert(~idx, key.Z);
                }
                var ck = (FloorChunk(key.X), FloorChunk(key.Y));
                if (!chunkCells.TryGetValue(ck, out var set)) chunkCells[ck] = set = new HashSet<StationCellKey>();
                set.Add(key);
            } else {
                if (previous.HasPlan != cell.HasPlan) planCellCount += cell.HasPlan ? 1 : -1;
                if (key.Z == groundZ) {
                    if (cell.HasPlan) groundPlanKeys.Add(key);
                    else groundPlanKeys.Remove(key);
                }
                if (cell.HasPlan) {
                    stationPlanIndex ??= new MeshPlanIndex();
                    stationPlanIndex.Upsert(cell);
                } else if (previous.HasPlan) {
                    stationPlanIndex?.Remove(key);
                }
                bool wasPainted = IsPaintedGroundCell(previous);
                if (wasPainted != nowPainted) {
                    if (wasPainted) {
                        paintedXSpan.Remove(key.X);
                        paintedYSpan.Remove(key.Y);
                        xSpan.Add(key.X);
                        ySpan.Add(key.Y);
                    } else {
                        xSpan.Remove(key.X);
                        ySpan.Remove(key.Y);
                        paintedXSpan.Add(key.X);
                        paintedYSpan.Add(key.Y);
                    }
                }
            }
        }

        void RemoveAuthoredCellInternal(StationCellKey key) {
            if (!authoredCells.TryGetValue(key, out var existing)) return;
            if (existing.HasPlan) {
                planCellCount--;
                if (key.Z == groundZ) groundPlanKeys.Remove(key);
                stationPlanIndex?.Remove(key);
            }
            authoredCells.Remove(key);
            rawShapes.Remove(key);
            if (IsPaintedGroundCell(existing)) {
                paintedXSpan.Remove(key.X);
                paintedYSpan.Remove(key.Y);
            } else {
                xSpan.Remove(key.X);
                ySpan.Remove(key.Y);
            }
            long col = PackColumn(key.X, key.Y);
            if (columnZs.TryGetValue(col, out var zs)) {
                int idx = zs.BinarySearch(key.Z);
                if (idx >= 0) zs.RemoveAt(idx);
                if (zs.Count == 0) columnZs.Remove(col);
            }
            var ck = (FloorChunk(key.X), FloorChunk(key.Y));
            if (chunkCells.TryGetValue(ck, out var set)) {
                set.Remove(key);
                if (set.Count == 0) chunkCells.Remove(ck);
            }
        }

        void AddVoidInternal(StationCellKey key) {
            if (!voids.Add(key)) return;
            xSpan.Add(key.X);
            ySpan.Add(key.Y);
        }

        void RemoveVoidInternal(StationCellKey key) {
            if (!voids.Remove(key)) return;
            xSpan.Remove(key.X);
            ySpan.Remove(key.Y);
        }

        static long PackColumn(int x, int y) => ((long)x << 32) | (uint)y;

        /* ----------------------------------------------- IMeshCellSource queries */

        int StoreyBand(int z) => StationFloors.Band(z, floors, levelBase, storeyHeight);
        public int GroundDisplayBand() => StoreyBand(groundZ);
        int BandHeight(int bandZ) => StationFloors.BandHeight(bandZ, floors, levelBase, storeyHeight);
        public bool IsSplitGroundCap(int x, int y, int z, int band) => false;

        int DisplayBand(StationCellKey key) => StoreyBand(key.Z);

        bool IsGeneratedGround(int x, int y) {
            if (!virtualGround) return false;
            GetGroundWindow(out bool hasWin, out int gx0, out int gx1, out int gy0, out int gy1);
            if (!hasWin || x < gx0 || x > gx1 || y < gy0 || y > gy1) return false;
            var key = new StationCellKey(x, y, groundZ);
            return !authoredCells.ContainsKey(key) && !voids.Contains(key) && !groundHoles.Contains(key) &&
                   !fullyClippedGround.Contains(key) && !clippedGroundFillers.ContainsKey(key);
        }

        bool IsGroundPassKey(StationCellKey key) {
            if (!virtualGround || key.Z != groundZ) return false;
            if (IsGeneratedGround(key.X, key.Y)) return true;
            return authoredCells.TryGetValue(key, out var c) && c.Solid && !hiddenCells.Contains(key);
        }

        bool HasAnyCell(int x, int y, int z) =>
            authoredCells.ContainsKey(new StationCellKey(x, y, z)) || (z == groundZ && IsGeneratedGround(x, y));

        bool TryGetRawCell(StationCellKey key, out StationMeshCell cell) {
            if (authoredCells.TryGetValue(key, out cell)) return true;
            if (key.Z == groundZ && IsGeneratedGround(key.X, key.Y)) {
                cell = new StationMeshCell {
                    X = key.X, Y = key.Y, Z = groundZ, Solid = true,
                    Shape = StationCellShape.Full, Flags = StationMeshCellFlags.None,
                };
                return true;
            }
            cell = default;
            return false;
        }

        int MinBandInColumn(int x, int y) {
            int best = int.MaxValue;
            if (columnZs.TryGetValue(PackColumn(x, y), out var zs) && zs.Count > 0) {
                int b = DisplayBand(new StationCellKey(x, y, zs[0]));
                if (b < best) best = b;
            }
            if (IsGeneratedGround(x, y)) {
                int gb = GroundDisplayBand();
                if (gb < best) best = gb;
            }
            return best;
        }

        bool IsFloating(StationCellKey key) {
            if (!HasAnyCell(key.X, key.Y, key.Z)) return false;
            if (IsSuspended(key)) return false;
            if (authoredCells.TryGetValue(key, out var c) && (c.Flags & StationMeshCellFlags.OpeningCeiling) != 0) return false;
            return DisplayBand(key) == MinBandInColumn(key.X, key.Y);
        }

        public bool IsSuspended(StationCellKey key) {
            if (suspendedCache.TryGetValue(key, out byte cached)) return cached != 0;
            bool ans = ComputeIsSuspended(key);
            suspendedCache[key] = ans ? (byte)1 : (byte)0;
            return ans;
        }

        bool ComputeIsSuspended(StationCellKey key) {
            if (IsGroundPassKey(key)) return false;
            if (!TryGetRawCell(key, out var cell)) return false;
            int b = StoreyBand(key.Z);
            return StationCellSurfacePolicy.IsCeiling(cell, b, BandHeight(b), buildCeilings, lookup, groundZ);
        }

        public bool IsMasonryRoof(StationCellKey key) {
            if (masonryRoofCache.TryGetValue(key, out byte cached)) return cached != 0;
            int b = StoreyBand(key.Z);
            bool roof = !IsGroundPassKey(key) && authoredCells.TryGetValue(key, out var cell) &&
                StationCellSurfacePolicy.IsMasonryRoof(cell, b, BandHeight(b), groundZ, lookup);
            masonryRoofCache[key] = roof ? (byte)1 : (byte)0;
            return roof;
        }

        public bool IsWallCell(StationCellKey key) {
            if (!authoredCells.TryGetValue(key, out var c)) return false;
            if ((c.Flags & StationMeshCellFlags.Wall) != 0) return true;
            // 隐藏墙壁: a full-height vertical slice is a wall however it was built (street pass excluded).
            int b = StoreyBand(key.Z);
            return !IsGroundPassKey(key) &&
                StationWallRules.IsFullStoreyColumn(authoredCells, key.X, key.Y, b, BandHeight(b));
        }

        public bool IsHidden(StationCellKey key) => hiddenCells.Count > 0 && hiddenCells.Contains(key);
        public bool IsFilled(StationCellKey key) => slopeFills.Count > 0 && slopeFills.Contains(key);
        public bool HasSlope(StationCellKey key) => slopeCuts.Count > 0 && slopeCuts.ContainsKey(key);
        public StationSlopeCut CutAt(StationCellKey key) => slopeCuts.Count > 0 && slopeCuts.TryGetValue(key, out var cut) ? cut : null;

        public StationCellShape ShapeAt(StationCellKey key) =>
            authoredCells.TryGetValue(key, out var c) ? c.Shape : StationCellShape.Full;

        public StationCellInset InsetAt(StationCellKey key) =>
            insets.TryGetValue(key, out var inset) ? inset : StationCellInset.Full;

        public bool IsBandSolid(StationCellKey key, int band) {
            if (isolateBandOcclusion) return IsBandEmitted(key, band);
            return !IsGroundPassKey(key) && HasAnyCell(key.X, key.Y, key.Z);
        }

        public bool IsPassSolid(StationCellKey key, int band, StationSurfaceRole passRole) {
            if (passRole == StationSurfaceRole.Ground) return HasAnyCell(key.X, key.Y, key.Z) || clippedGroundFillers.ContainsKey(key);
            if (passRole == StationSurfaceRole.Plate) return !IsGroundPassKey(key) && IsFloating(key);
            return IsBandSolid(key, band);
        }

        public bool IsEmitted(StationCellKey key, int band, StationSurfaceRole passRole) {
            if (passRole == StationSurfaceRole.Ground) {
                if (IsGroundPassKey(key) || clippedGroundFillers.ContainsKey(key)) return true;
                return slopeFills.Contains(key) && IsGroundPassKey(new StationCellKey(key.X, key.Y, key.Z - 1));
            }
            return IsBandEmitted(key, band);
        }

        public bool TryGetMeshCell(StationCellKey key, out StationMeshCell cell) => authoredCells.TryGetValue(key, out cell);
        MeshPlanIndex IMeshCellSource.ActivePlanIndex(StationSurfaceRole passRole) =>
            passRole == StationSurfaceRole.Ground
                ? groundPlanIndex
                : (stationPlanIndex != null && stationPlanIndex.HasPlans ? stationPlanIndex : null);
        public int DefaultFinishIndex() => FinishIndex(defaultFinish);

        bool IsBandEmitted(StationCellKey key, int band) {
            if (authoredCells.TryGetValue(key, out var c) && c.Solid && !hiddenCells.Contains(key) &&
                !IsGroundPassKey(key) && DisplayBand(key) == band) return true;
            if (slopeFills.Contains(key)) {
                var below = new StationCellKey(key.X, key.Y, key.Z - 1);
                if (authoredCells.TryGetValue(below, out var bc) && bc.Solid && !hiddenCells.Contains(below) &&
                    !IsGroundPassKey(below) && DisplayBand(below) == band) return true;
            }
            return false;
        }

        int FinishIndex(string id) {
            if (string.IsNullOrEmpty(id)) id = defaultFinish;
            if (finishIndex.TryGetValue(id, out int idx)) return idx;
            idx = finishIds.Count;
            finishIds.Add(id);
            finishIndex[id] = idx;
            return idx;
        }

        public string FinishId(int index) => index >= 0 && index < finishIds.Count ? finishIds[index] : defaultFinish;
        bool IMeshCellSource.UsesContinuousUv(string finishId) => usesContinuousUv?.Invoke(finishId) == true;

        public int FaceRecord(int x, int y, int z, StationFace face, int finishIdx, StationSurfaceRole role, bool slope,
            int gfAxis = 0, int gfX = 0, int gfY = 0) {
            var key = new MeshSession.FaceRecordKey(x, y, z, face, finishIdx, role, slope, gfAxis, gfX, gfY);
            if (faceRecordIndex.TryGetValue(key, out int idx)) return idx;
            idx = batchFaces.Count;
            batchFaces.Add(new StationCellFaceRecord(x, y, z, face, FinishId(finishIdx), role, slope, gfAxis, gfX, gfY));
            faceRecordIndex[key] = idx;
            return idx;
        }

        int IMeshCellSource.GroundZ => groundZ;
        StationGroundFaceField IMeshCellSource.GroundFaceField => groundFaceField;
        public int ResolveGroundFaceFinishIndex(StationGroundFaceTile tile) {
            if (tile == null) return FinishIndex(defaultFinish);
            if (groundFaceFinishes != null &&
                groundFaceFinishes.TryGetValue(tile.Key, out var rec) &&
                !string.IsNullOrEmpty(rec.Finish)) {
                return FinishIndex(rec.Finish);
            }
            var legacyKey = new StationCellKey((int)Math.Floor(tile.Cx), (int)Math.Floor(tile.Cy), groundZ);
            if (authoredCells.TryGetValue(legacyKey, out var legacyCell)) {
                string legacyFin = tile.IsTop ? legacyCell.Finish.Top : legacyCell.Finish.Bottom;
                if (!string.IsNullOrEmpty(legacyFin)) return FinishIndex(legacyFin);
            }
            return FinishIndex(StationGroundFaces.DefaultFinishFor(tile.Face));
        }

        public StationCellFaceRecord GetFaceRecord(int index) =>
            index >= 0 && index < batchFaces.Count ? batchFaces[index] : default;

        public void FinishIndexes(StationCellKey key, StationSlopeCut cut, out int top, out int bottom,
            out int e, out int w, out int n, out int s, out bool filled) {
            filled = slopeFills.Contains(key);
            StationFinishSet fin = authoredCells.TryGetValue(key, out var own) ? own.Finish : default;
            if (!fin.Any && filled) {
                var below = new StationCellKey(key.X, key.Y, key.Z - 1);
                if (authoredCells.TryGetValue(below, out var belowCell)) fin = belowCell.Finish;
            }
            bool truss = filled && cut != null && cut.HasHalf;
            int soffit = truss ? FinishIndex(rampSoffitFinish) : -1;
            top = soffit >= 0 ? soffit : FinishIndex(fin.Top ?? (cut?.Finish ?? defaultFinish));
            bottom = soffit >= 0 ? soffit : FinishIndex(fin.Bottom ?? defaultFinish);
            e = truss ? soffit : FinishIndex(fin.E ?? defaultFinish);
            w = truss ? soffit : FinishIndex(fin.W ?? defaultFinish);
            n = truss ? soffit : FinishIndex(fin.N ?? defaultFinish);
            s = truss ? soffit : FinishIndex(fin.S ?? defaultFinish);
        }

        public void NoteCellDrawn() { }

        public void EmitGroup(StationCellMeshGroup group) {
            activeGroupSink?.Add(group);
            activeChunkCallback?.Invoke(activeChunkKey, group);
        }

        public bool StreamDirect => activeDirectCallback != null;

        public void EmitStreamedGroup(StationCellMeshGroup group, StationCellMeshBuffers buffers) {
            activeDirectCallback?.Invoke(activeChunkKey, group, buffers);
        }

        MeshSession.VecBuilder IMeshCellSource.RentBuilder() {
            if (builderPool.Count > 0) {
                var b = builderPool.Pop();
                b.Clear();
                return b;
            }
            return new MeshSession.VecBuilder();
        }

        void IMeshCellSource.ReturnBuilder(MeshSession.VecBuilder builder) {
            if (builder == null) return;
            builder.Clear();
            if (builderPool.Count < 64) builderPool.Push(builder);
        }
    }
}

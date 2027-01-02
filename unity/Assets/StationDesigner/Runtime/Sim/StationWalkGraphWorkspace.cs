using System;
using System.Collections.Generic;

namespace Metro.Sim {
    /// <summary>
    /// Bounded simulation delta projected from a committed <c>StationIndexDelta</c> so
    /// <see cref="StationSimulationSession"/> updates cells, modules, walk graph and
    /// service facts without scanning the complete station.
    /// </summary>
    public sealed class StationSessionDelta {
        public readonly List<(int X, int Y, int Z)> RemovedCells = new List<(int X, int Y, int Z)>();
        public readonly List<StationCellFact> ChangedCells = new List<StationCellFact>();
        public readonly List<string> RemovedModules = new List<string>();
        public readonly List<StationModuleFact> ChangedModules = new List<StationModuleFact>();
        /// <summary>Optional canonical module list when <see cref="HasModuleChanges"/> is true (preserves exact index order across undo/redo).</summary>
        public List<StationModuleFact> OrderedModules;
        /// <summary>Optional canonical module ID order when <see cref="ChangedModules"/> is non-empty without an exit change, avoiding full ModuleFact re-projection.</summary>
        public string[] OrderedModuleIds;
        /// <summary>True when <see cref="RemovedModules"/> is empty and every entry in <see cref="ChangedModules"/> is a brand-new module appended in order at the tail of the document.</summary>
        public bool AppendOnlyModules;
        /// <summary>True when <see cref="RemovedModules"/> is empty and every entry in <see cref="ChangedModules"/> replaces an existing module in place without changing module order.</summary>
        public bool InPlaceUpdateOnly;
        /// <summary>True when every module in <see cref="RemovedModules"/> is known to be sim-inert (e.g. lawn, sidewalk, tree, sign, light).</summary>
        public bool RemovedModulesSimInert;
        /// <summary>Optional projected line list when <c>static.lines</c> changed (headwayProfile, alightPerTrain, direction, add/remove).</summary>
        public List<StationLineFact> Lines;

        public bool HasModuleChanges => RemovedModules.Count > 0 || ChangedModules.Count > 0;
    }

    /// <summary>
    /// Reusable dense array buffer for <see cref="StationWalkGraphWorkspace.StageCellDelta"/>.
    /// Paired in a 2-slot ping-pong pool on <see cref="StationSimulationSession"/> so staging never
    /// mutates the active committed graph while reducing per-edit GC allocations from O(|V|) to O(|delta|).
    /// </summary>
    public sealed class StationWalkGraphScratchSlot {
        internal int Capacity;
        internal long[] NodeCoord = Array.Empty<long>();
        internal string[] NodeKey = Array.Empty<string>();
        internal double[] NodeX = Array.Empty<double>(), NodeY = Array.Empty<double>(), NodeZ = Array.Empty<double>(), NodeSpeed = Array.Empty<double>();
        internal int[] NodeZone = Array.Empty<int>();
        internal byte[] PlanarDegree = Array.Empty<byte>();
        internal int[][] AdjTo = Array.Empty<int[]>();
        internal double[][] AdjCost = Array.Empty<double[]>();
        internal int[][] AdjKind = Array.Empty<int[]>();
        internal int[][] AdjServer = Array.Empty<int[]>();
        internal int[] WalkComponent = Array.Empty<int>();
        internal int[] OldToNew = Array.Empty<int>();
        internal bool[] OldNodeTouched = Array.Empty<bool>();
        internal int[] NewToOld = Array.Empty<int>();

        internal void EnsureCapacity(int needed) {
            if (needed <= Capacity) return;
            const int headroom = 4096;
            int cap = Math.Max(needed + headroom, Capacity + (Capacity >> 2) + headroom);
            NodeCoord = new long[cap];
            NodeKey = new string[cap];
            NodeX = new double[cap];
            NodeY = new double[cap];
            NodeZ = new double[cap];
            NodeSpeed = new double[cap];
            NodeZone = new int[cap];
            PlanarDegree = new byte[cap];
            AdjTo = new int[cap][];
            AdjCost = new double[cap][];
            AdjKind = new int[cap][];
            AdjServer = new int[cap][];
            WalkComponent = new int[cap];
            OldToNew = new int[cap];
            OldNodeTouched = new bool[cap];
            NewToOld = new int[cap];
            Capacity = cap;
        }
    }

    internal sealed class StationWalkGraphScratchPool {
        readonly StationWalkGraphScratchSlot slot0 = new StationWalkGraphScratchSlot();
        readonly StationWalkGraphScratchSlot slot1 = new StationWalkGraphScratchSlot();
        int activeIndex;

        public void Preallocate(int nodeCount) {
            if (nodeCount <= 0) return;
            const int headroom = 4096;
            slot0.EnsureCapacity(nodeCount + headroom);
            slot1.EnsureCapacity(nodeCount + headroom);
        }

        public StationWalkGraphScratchSlot StagingSlot => activeIndex == 0 ? slot1 : slot0;

        public void CommitSwap() => activeIndex ^= 1;
    }

    /// <summary>
    /// Exact node/edge mapping between the previous <see cref="StationWalkGraph"/> and
    /// the staged next <see cref="StationWalkGraph"/> for selective passenger and queue
    /// reconciliation.
    /// </summary>
    public sealed class StationWalkGraphDelta {
        /// <summary>Maps old node id <c>[0..OldNodeCount-1]</c> to new node id, or <c>-1</c> if removed.</summary>
        public int[] OldToNewNode = Array.Empty<int>();
        /// <summary>True when old node id was removed or had its speed, zone, server or outgoing edges modified.</summary>
        public bool[] OldNodeTouched = Array.Empty<bool>();
        public int OldNodeCount;
        public int NewNodeCount;
        public int RebuiltNodeCount;
        public int RebuiltEdgeNodeCount;
        public bool AnyRoadAdded;
        public bool ConnectivityIncreased;
        public bool ModulesChanged;

        /// <summary>Compact incremental node-change lists populated by <see cref="StationWalkGraphWorkspace.StageCellDelta"/>.</summary>
        public bool HasIncrementalLists;
        public int AddedNewNodeStart;
        public int AddedNewNodeCount;
        public int[] RemovedOldNodes = Array.Empty<int>();
        public (int OldId, int NewId)[] MovedNodes = Array.Empty<(int, int)>();
        public int[] RebuiltNewNodes = Array.Empty<int>();
        public int[] VerticalChangedNewNodes = Array.Empty<int>();
        public int[] VerticalRemovedOldNodes = Array.Empty<int>();
    }

    /// <summary>
    /// Immutable sorted coordinate multiplicity table for O(1) min/max/level queries and
    /// O(|delta|) copy-on-write updates inside <c>Metro.Sim</c>.
    /// </summary>
    internal sealed class SimAxisCounter {
        public static readonly SimAxisCounter Empty = new SimAxisCounter(Array.Empty<int>(), Array.Empty<int>());

        readonly int[] values;
        readonly int[] counts;

        SimAxisCounter(int[] values, int[] counts) {
            this.values = values;
            this.counts = counts;
        }

        public bool IsEmpty => values.Length == 0;
        public int Min => values.Length > 0 ? values[0] : int.MaxValue;
        public int Max => values.Length > 0 ? values[values.Length - 1] : int.MinValue;
        public int[] ValuesArray => values;

        public static SimAxisCounter Build(Dictionary<int, int> acc) {
            if (acc == null || acc.Count == 0) return Empty;
            var keys = new int[acc.Count];
            int n = 0;
            foreach (var kv in acc) {
                if (kv.Value > 0) keys[n++] = kv.Key;
            }
            if (n == 0) return Empty;
            if (n < keys.Length) Array.Resize(ref keys, n);
            Array.Sort(keys);
            var vals = new int[n];
            for (int i = 0; i < n; i++) vals[i] = acc[keys[i]];
            return new SimAxisCounter(keys, vals);
        }

        public SimAxisCounter Apply(Dictionary<int, int> delta) {
            if (delta == null || delta.Count == 0) return this;
            var dKeys = new int[delta.Count];
            int dCount = 0;
            foreach (var kv in delta) {
                if (kv.Value != 0) dKeys[dCount++] = kv.Key;
            }
            if (dCount == 0) return this;
            if (dCount < dKeys.Length) Array.Resize(ref dKeys, dCount);
            Array.Sort(dKeys);

            var outKeys = new List<int>(values.Length + dCount);
            var outCounts = new List<int>(values.Length + dCount);
            int i = 0, j = 0;
            while (i < values.Length && j < dCount) {
                int a = values[i], b = dKeys[j];
                if (a < b) {
                    outKeys.Add(a);
                    outCounts.Add(counts[i]);
                    i++;
                } else if (b < a) {
                    int c = delta[b];
                    if (c > 0) { outKeys.Add(b); outCounts.Add(c); }
                    j++;
                } else {
                    int c = counts[i] + delta[b];
                    if (c > 0) { outKeys.Add(a); outCounts.Add(c); }
                    i++; j++;
                }
            }
            while (i < values.Length) {
                outKeys.Add(values[i]);
                outCounts.Add(counts[i]);
                i++;
            }
            while (j < dCount) {
                int b = dKeys[j++];
                int c = delta[b];
                if (c > 0) { outKeys.Add(b); outCounts.Add(c); }
            }
            return outKeys.Count == 0 ? Empty : new SimAxisCounter(outKeys.ToArray(), outCounts.ToArray());
        }
    }

    /// <summary>
    /// Retained copy-on-write walk-graph state enabling <c>StageCellDelta</c> to produce an
    /// exact <see cref="StationWalkGraph"/> in O(|delta|) without mutating the committed
    /// graph or scanning untouched station regions.
    /// </summary>
    public sealed class StationWalkGraphWorkspace {
        public const int ShardCount = 256;
        public const int ShardMask = ShardCount - 1;
        const int RampBucketShift = 3; // 8m x 8m spatial buckets for escalator/walkway balustrades

        internal struct StoredCell {
            public int X, Y, Z;
            public bool Solid;
            public int Zone;
            public double Speed;
            public bool PaintedGround;
            public int Axis;
            public double[] Plan;
            public double[][] Patches;
        }

        internal struct RampWall {
            public double Ax, Ay, Bx, By, Z0, Z1;
        }

        internal sealed class ModuleContribution {
            public string Id;
            public StationModuleFact Fact;
            public long[] ObstacleCoords;
            public bool HasPassageLane;
            public long PassageCoord;
            public int PassageRotation;
            public double PassageExactRotation;
            public int? PassageFareMode;
            public (long CellCoord, long FrontCoord)[] FixtureAccess;
            public long[] ExitFloorCoords;
            public long[] PsdEdgeCoords;
            public long[] VirtualLandingCoords;
            public bool HasStairLandings;
            public RampWall[] RampWalls;
            public string[] Unported;
            public bool IsServerOrPlatformOrExit;
            public int[] ContentXs;
            public int[] ContentYs;
        }

        public sealed class StagedResult {
            public StationWalkGraphWorkspace Workspace { get; }
            public StationWalkGraph Graph { get; }
            public StationWalkGraphDelta Delta { get; }

            internal StagedResult(StationWalkGraphWorkspace workspace, StationWalkGraph graph, StationWalkGraphDelta delta) {
                Workspace = workspace;
                Graph = graph;
                Delta = delta;
            }
        }

        // Immutable / copy-on-write state per committed workspace snapshot:
        StationWalkGraphOptions options;
        Dictionary<long, StoredCell>[] authoredShards;
        SimAxisCounter contentX;
        SimAxisCounter contentY;
        SimAxisCounter paintedX;
        SimAxisCounter paintedY;
        bool hasGroundWindow;
        int gx0, gx1, gy0, gy1;

        const int ModShardCount = 64;
        const int ModShardMask = ModShardCount - 1;
        [ThreadStatic]
        static int[] threadScratchNewToOld;

        // Module-derived state (shared by reference when delta has zero module changes, sharded when modules change):
        Dictionary<string, ModuleContribution>[] moduleShards;
        Dictionary<long, int>[] obstacleShards;
        Dictionary<long, List<(string Id, int Rotation, double ExactRotation, int? FareMode)>> passageEntriesByCoord;
        Dictionary<long, (int Rotation, double ExactRotation, int? FareMode)> passageLanes;
        Dictionary<long, List<(string Id, long FrontCoord)>> fixtureEntriesByCoord;
        Dictionary<long, long> fixtureAccess;
        Dictionary<long, int> exitFloorCounts;
        Dictionary<long, int> psdEdgeCounts;
        Dictionary<long, int> virtualLandingCounts;
        HashSet<(long A, long B)> blockedLandingSeams;
        Dictionary<(long A, long B), string> staffDoorThresholds;
        HashSet<(long A, long B)> glassCurtainSeams;
        SimPlanIndex planIndex;
        RampWall[] glassRampWalls;
        Dictionary<long, List<RampWall>> rampWallGrid;
        bool hasAnyRampWalls;
        List<ModuleContribution> rampWallContribs;
        List<StationModuleFact> serverModules;
        List<(string Id, string[] Unported)> unportedEntries;
        string[] cachedUnported;

        public bool HasPlanCells => planIndex != null;

        static int ModuleShardOf(string id) =>
            (StringComparer.Ordinal.GetHashCode(id ?? "") & 0x7FFFFFFF) & ModShardMask;

        static int ObstacleShardOf(long packed) => ShardOf(packed) & ModShardMask;

        bool TryGetModuleContrib(string id, out ModuleContribution contrib) {
            if (!string.IsNullOrEmpty(id)) {
                return moduleShards[ModuleShardOf(id)].TryGetValue(id, out contrib);
            }
            contrib = null;
            return false;
        }

        bool HasObstacleAt(long pk) =>
            obstacleShards[ObstacleShardOf(pk)].TryGetValue(pk, out int obs) && obs > 0;

        // Dense node state (shared per-shard / per-node-edge-array where untouched):
        Dictionary<long, int>[] nodeShards;
        int nodeCount;
        long[] nodeCoord;
        string[] nodeKey;
        double[] nodeX, nodeY, nodeZ, nodeSpeed;
        int[] nodeZone;
        byte[] planarDegree;
        int[][] adjTo;
        double[][] adjCost;
        int[][] adjKind;
        int[][] adjServer;
        HashSet<int> nodesWithVerticalOut;

        SimAxisCounter nodeXCounter;
        SimAxisCounter nodeYCounter;
        SimAxisCounter levelZCounter;
        double stationArea;

        // Exact undirected Walk connected components:
        int[] walkComponent;
        Dictionary<int, int> walkCompSizes;
        int nextCompId;

        public StationWalkGraph Graph { get; private set; }

        StationWalkGraphWorkspace() { }

        public static long Pack3Half(int x, int y, int z2) {
            long ux = (long)(x + 1048576) & 0x1FFFFFL;
            long uy = (long)(y + 1048576) & 0x1FFFFFL;
            long uz = (long)(z2 + 1048576) & 0x1FFFFFL;
            return (ux << 42) | (uy << 21) | uz;
        }

        public static void Unpack3Half(long packed, out int x, out int y, out int z2) {
            x = (int)((packed >> 42) & 0x1FFFFFL) - 1048576;
            y = (int)((packed >> 21) & 0x1FFFFFL) - 1048576;
            z2 = (int)(packed & 0x1FFFFFL) - 1048576;
        }

        public static long Pack3(int x, int y, int z) => Pack3Half(x, y, z * 2);

        public static void Unpack3(long packed, out int x, out int y, out int z) {
            Unpack3Half(packed, out x, out y, out int z2);
            z = z2 >> 1;
        }

        public static int ShardOf(long packed) {
            ulong h = (ulong)packed;
            h ^= h >> 33;
            h *= 0xff51afd7ed558ccdUL;
            h ^= h >> 33;
            return (int)(h & ShardMask);
        }

        static long PackBucket2(int bx, int by) => ((long)bx << 32) ^ (uint)by;

        static readonly (int dx, int dy)[] Cardinal = { (1, 0), (-1, 0), (0, 1), (0, -1) };
        static readonly (int dx, int dy)[] Diagonal = { (1, 1), (1, -1), (-1, 1), (-1, -1) };

        public List<StationCellFact> ExportAuthoredCells() {
            int total = 0;
            for (int s = 0; s < ShardCount; s++) total += authoredShards[s].Count;
            var list = new List<StationCellFact>(total);
            for (int s = 0; s < ShardCount; s++) {
                foreach (var kv in authoredShards[s]) {
                    var c = kv.Value;
                    list.Add(new StationCellFact {
                        X = c.X, Y = c.Y, Z = c.Z, Solid = c.Solid, Zone = c.Zone, Speed = c.Speed,
                        PaintedGround = c.PaintedGround, Axis = c.Axis, Plan = c.Plan, Patches = c.Patches,
                    });
                }
            }
            return list;
        }

        // --------------------------------------------------------------- full build

        public static StationWalkGraphWorkspace Build(StationSessionDocument document, StationWalkGraphOptions opts = null) {
            if (document == null) throw new ArgumentNullException(nameof(document));
            opts = CloneOptions(opts);
            var ws = new StationWalkGraphWorkspace { options = opts };

            ws.authoredShards = new Dictionary<long, StoredCell>[ShardCount];
            for (int s = 0; s < ShardCount; s++) ws.authoredShards[s] = new Dictionary<long, StoredCell>();

            var cxAcc = new Dictionary<int, int>();
            var cyAcc = new Dictionary<int, int>();
            var pxAcc = new Dictionary<int, int>();
            var pyAcc = new Dictionary<int, int>();
            void AddContentXY(int x, int y) {
                cxAcc[x] = cxAcc.TryGetValue(x, out int cx) ? cx + 1 : 1;
                cyAcc[y] = cyAcc.TryGetValue(y, out int cy) ? cy + 1 : 1;
            }
            void AddPaintedXY(int x, int y) {
                pxAcc[x] = pxAcc.TryGetValue(x, out int px) ? px + 1 : 1;
                pyAcc[y] = pyAcc.TryGetValue(y, out int py) ? py + 1 : 1;
            }

            var cells = document.EnsureCells();
            var authoredOrder = new List<StoredCell>(cells.Count);
            var authoredGrade2D = new HashSet<long>();
            ws.planIndex = SimPlanIndex.Build(cells);
            for (int i = 0; i < cells.Count; i++) {
                var cell = cells[i];
                double spd = double.IsNaN(cell.Speed) ? opts.UnknownFloorSpeed : cell.Speed;
                bool isPainted = cell.Z == StationWalkGraphBuilder.GroundZ && cell.Solid && cell.PaintedGround;
                var sc = new StoredCell {
                    X = cell.X, Y = cell.Y, Z = cell.Z, Solid = cell.Solid, Zone = cell.Zone, Speed = spd,
                    PaintedGround = isPainted, Axis = cell.Axis, Plan = cell.Plan, Patches = cell.Patches,
                };
                authoredOrder.Add(sc);
                if (cell.Z == StationWalkGraphBuilder.GroundZ) {
                    authoredGrade2D.Add(PackBucket2(cell.X, cell.Y));
                }
                long pk = Pack3(cell.X, cell.Y, cell.Z);
                int sh = ShardOf(pk);
                if (!ws.authoredShards[sh].TryGetValue(pk, out var prev)) {
                    ws.authoredShards[sh][pk] = sc;
                    if (isPainted) AddPaintedXY(cell.X, cell.Y);
                    else AddContentXY(cell.X, cell.Y);
                } else {
                    bool mergedSolid = prev.Solid || sc.Solid;
                    bool keepPrev = prev.Solid && prev.Speed > 0;
                    bool mergedPainted = prev.PaintedGround && isPainted;
                    if (prev.PaintedGround && !mergedPainted) {
                        pxAcc[cell.X] = pxAcc[cell.X] - 1;
                        pyAcc[cell.Y] = pyAcc[cell.Y] - 1;
                        AddContentXY(cell.X, cell.Y);
                    }
                    ws.authoredShards[sh][pk] = new StoredCell {
                        X = sc.X, Y = sc.Y, Z = sc.Z,
                        Solid = mergedSolid,
                        Zone = keepPrev ? prev.Zone : sc.Zone,
                        Speed = keepPrev ? prev.Speed : sc.Speed,
                        PaintedGround = mergedPainted,
                        Axis = keepPrev ? prev.Axis : sc.Axis,
                        Plan = keepPrev ? prev.Plan : sc.Plan,
                        Patches = keepPrev ? prev.Patches : sc.Patches,
                    };
                }
            }

            // Build module contributions in exact document order:
            ws.moduleShards = new Dictionary<string, ModuleContribution>[ModShardCount];
            ws.obstacleShards = new Dictionary<long, int>[ModShardCount];
            for (int s = 0; s < ModShardCount; s++) {
                ws.moduleShards[s] = new Dictionary<string, ModuleContribution>(StringComparer.Ordinal);
                ws.obstacleShards[s] = new Dictionary<long, int>();
            }
            ws.passageEntriesByCoord = new Dictionary<long, List<(string Id, int Rotation, double ExactRotation, int? FareMode)>>();
            ws.passageLanes = new Dictionary<long, (int Rotation, double ExactRotation, int? FareMode)>();
            ws.fixtureEntriesByCoord = new Dictionary<long, List<(string Id, long FrontCoord)>>();
            ws.fixtureAccess = new Dictionary<long, long>();
            ws.exitFloorCounts = new Dictionary<long, int>();
            ws.psdEdgeCounts = new Dictionary<long, int>();
            ws.virtualLandingCounts = new Dictionary<long, int>();
            ws.rampWallGrid = new Dictionary<long, List<RampWall>>();
            ws.rampWallContribs = new List<ModuleContribution>();
            ws.serverModules = new List<StationModuleFact>();
            ws.unportedEntries = new List<(string Id, string[] Unported)>();
            var unportedList = new List<string>();

            for (int i = 0; i < document.Modules.Count; i++) {
                var mod = document.Modules[i];
                var contrib = BuildModuleContribution(mod, i);
                string keyId = contrib.Id;
                ws.moduleShards[ModuleShardOf(keyId)][keyId] = contrib;
                for (int k = 0; k < contrib.ContentXs.Length; k++) {
                    AddContentXY(contrib.ContentXs[k], contrib.ContentYs[k]);
                }
                ApplyModuleContributionToShards(contrib, ws.obstacleShards, null, ws.passageEntriesByCoord, ws.passageLanes, ws.fixtureEntriesByCoord, ws.fixtureAccess, ws.exitFloorCounts, ws.psdEdgeCounts, ws.virtualLandingCounts, ws.rampWallGrid);
                if (contrib.RampWalls != null && contrib.RampWalls.Length > 0) {
                    ws.hasAnyRampWalls = true;
                    ws.rampWallContribs.Add(contrib);
                }
                if (contrib.IsServerOrPlatformOrExit) ws.serverModules.Add(mod);
                if (contrib.Unported != null && contrib.Unported.Length > 0) {
                    ws.unportedEntries.Add((keyId, contrib.Unported));
                    for (int u = 0; u < contrib.Unported.Length; u++) unportedList.Add(contrib.Unported[u]);
                }
            }
            ws.cachedUnported = unportedList.ToArray();

            ws.contentX = SimAxisCounter.Build(cxAcc);
            ws.contentY = SimAxisCounter.Build(cyAcc);
            ws.paintedX = SimAxisCounter.Build(pxAcc);
            ws.paintedY = SimAxisCounter.Build(pyAcc);
            ws.ComputeGroundWindow(out ws.hasGroundWindow, out ws.gx0, out ws.gx1, out ws.gy0, out ws.gy1);

            // Build nodes in exact reference order (authored cells first, then generated street x -> y):
            ws.nodeShards = new Dictionary<long, int>[ShardCount];
            for (int s = 0; s < ShardCount; s++) ws.nodeShards[s] = new Dictionary<long, int>();

            int estNodes = authoredOrder.Count + (ws.hasGroundWindow ? Math.Max(0, (ws.gx1 - ws.gx0 + 1) * (ws.gy1 - ws.gy0 + 1)) : 0);
            var coords = new List<long>(Math.Min(estNodes, 200000));
            var keys = new List<string>(coords.Capacity);
            var xs = new List<double>(coords.Capacity);
            var ys = new List<double>(coords.Capacity);
            var zs = new List<double>(coords.Capacity);
            var speeds = new List<double>(coords.Capacity);
            var zones = new List<int>(coords.Capacity);

            var nxAcc = new Dictionary<int, int>();
            var nyAcc = new Dictionary<int, int>();
            var lzAcc = new Dictionary<int, int>();
            double area = 0;

            void TryEmitNodeHalf(int x, int y, int z2, int zone, double speed, double[] plan = null, double[][] patches = null) {
                if (speed <= 0) return;
                if (patches != null && patches.Length == 0) return;
                bool cellHasPlan = plan != null && plan.Length >= 6;
                double cx = x + 0.5, cy = y + 0.5;
                if (cellHasPlan) {
                    var c = StationBlockPlans.CellWorldCentroid(x, y, plan, patches);
                    cx = c.X; cy = c.Y;
                }
                bool needPlanAbove = ws.planIndex != null && (z2 & 1) == 0 && (cellHasPlan || ws.planIndex.HasPlanNear(x, y, z2 / 2 + 1));
                if (!needPlanAbove) {
                    if (ws.IsEffectiveSolidHalf(x, y, z2 + 2)) return;
                } else {
                    int aboveZ = z2 / 2 + 1;
                    if (ws.planIndex.EntryAt(cx, cy, aboveZ, 1e-4) != null) return;
                    int ax = (int)Math.Floor(cx), ay = (int)Math.Floor(cy);
                    if (!ws.planIndex.HasPlanAt(ax, ay, aboveZ) && ws.IsEffectiveSolidHalf(ax, ay, aboveZ * 2)) return;
                }
                long pk = Pack3Half(x, y, z2);
                int sh = ShardOf(pk);
                if (ws.nodeShards[sh].ContainsKey(pk)) return;
                if (ws.HasObstacleAt(pk)) return;
                int id = coords.Count;
                ws.nodeShards[sh][pk] = id;
                coords.Add(pk);
                keys.Add(StationWalkGraph.CellKeyHalf(x, y, z2));
                xs.Add(cx);
                ys.Add(cy);
                zs.Add(z2 * 0.5 + 1.0);
                speeds.Add(speed);
                zones.Add(zone);
                if (zone != StationWalkGraphBuilder.ZoneOutside) area++;
                nxAcc[x] = nxAcc.TryGetValue(x, out int cnx) ? cnx + 1 : 1;
                nyAcc[y] = nyAcc.TryGetValue(y, out int cny) ? cny + 1 : 1;
                if ((z2 & 1) == 0) {
                    int wholeZ = z2 / 2;
                    lzAcc[wholeZ] = lzAcc.TryGetValue(wholeZ, out int clz) ? clz + 1 : 1;
                }
            }

            for (int i = 0; i < authoredOrder.Count; i++) {
                var c = authoredOrder[i];
                if (!c.Solid) continue;
                TryEmitNodeHalf(c.X, c.Y, c.Z * 2, c.Zone, c.Speed, c.Plan, c.Patches);
            }
            if (ws.hasGroundWindow) {
                for (int x = ws.gx0; x <= ws.gx1; x++) {
                    for (int y = ws.gy0; y <= ws.gy1; y++) {
                        if (authoredGrade2D.Contains(PackBucket2(x, y))) continue;
                        TryEmitNodeHalf(x, y, StationWalkGraphBuilder.GroundZ * 2, StationWalkGraphBuilder.ZoneOutside, opts.UnknownFloorSpeed);
                    }
                }
            }
            if (ws.virtualLandingCounts.Count > 0) {
                foreach (var pk in ws.virtualLandingCounts.Keys) {
                    Unpack3Half(pk, out int lx, out int ly, out int lz2);
                    TryEmitNodeHalf(lx, ly, lz2, 0, opts.UnknownFloorSpeed);
                }
            }
            if (ws.exitFloorCounts.Count > 0) {
                foreach (var pk in ws.exitFloorCounts.Keys) {
                    if (ws.authoredShards[ShardOf(pk)].ContainsKey(pk)) continue;
                    Unpack3Half(pk, out int ex, out int ey, out int ez2);
                    TryEmitNodeHalf(ex, ey, ez2, StationWalkGraphBuilder.ZoneOutside, opts.UnknownFloorSpeed);
                }
            }

            ws.blockedLandingSeams = StationWalkGraphBuilder.ComputeBlockedLandingSeams(
                ws.serverModules,
                (ax, ay, az) => ws.IsAuthoredSolid(ax, ay, az));
            ws.staffDoorThresholds = StationWalkGraphBuilder.ComputeStaffDoorThresholds(ws.serverModules);
            ws.glassCurtainSeams = StationWalkGraphBuilder.ComputeGlassCurtainBarriers(ws.serverModules, out _, out var rotGlassWalls);
            if (rotGlassWalls != null && rotGlassWalls.Count > 0) {
                var gw = new RampWall[rotGlassWalls.Count];
                for (int k = 0; k < rotGlassWalls.Count; k++) {
                    var r = rotGlassWalls[k];
                    gw[k] = new RampWall { Ax = r.Ax, Ay = r.Ay, Bx = r.Bx, By = r.By, Z0 = r.Z0, Z1 = r.Z1 };
                }
                ws.glassRampWalls = gw;
                AddRampWallsToGrid(gw, ws.rampWallGrid);
                ws.hasAnyRampWalls = true;
            }

            ws.nodeCount = coords.Count;
            ws.nodeCoord = coords.ToArray();
            ws.nodeKey = keys.ToArray();
            ws.nodeX = xs.ToArray();
            ws.nodeY = ys.ToArray();
            ws.nodeZ = zs.ToArray();
            ws.nodeSpeed = speeds.ToArray();
            ws.nodeZone = zones.ToArray();
            ws.stationArea = area;
            ws.nodeXCounter = SimAxisCounter.Build(nxAcc);
            ws.nodeYCounter = SimAxisCounter.Build(nyAcc);
            ws.levelZCounter = SimAxisCounter.Build(lzAcc);

            ws.planarDegree = new byte[ws.nodeCount];
            ws.adjTo = new int[ws.nodeCount][];
            ws.adjCost = new double[ws.nodeCount][];
            ws.adjKind = new int[ws.nodeCount][];
            ws.adjServer = new int[ws.nodeCount][];
            ws.nodesWithVerticalOut = new HashSet<int>();

            // Planar edges for all nodes:
            var scratchTo = new List<int>(12);
            var scratchCost = new List<double>(12);
            var scratchKind = new List<int>(12);
            var scratchSrv = new List<int>(12);
            for (int i = 0; i < ws.nodeCount; i++) {
                ws.BuildPlanarEdgesForNode(i, scratchTo, scratchCost, scratchKind, scratchSrv);
                ws.planarDegree[i] = (byte)scratchTo.Count;
                ws.adjTo[i] = scratchTo.Count == 0 ? Array.Empty<int>() : scratchTo.ToArray();
                ws.adjCost[i] = scratchCost.Count == 0 ? Array.Empty<double>() : scratchCost.ToArray();
                ws.adjKind[i] = scratchKind.Count == 0 ? Array.Empty<int>() : scratchKind.ToArray();
                ws.adjServer[i] = scratchSrv.Count == 0 ? Array.Empty<int>() : scratchSrv.ToArray();
            }

            // Build WalkGraph shell + vertical edges + servers + components + condensation:
            var graph = ws.CreateGraphInstance();
            ws.BuildInitialWalkComponents();
            ws.PopulateGraphReachability(graph);
            ws.Graph = graph;
            return ws;
        }

        // ------------------------------------------------------------- stage delta

        public StagedResult StageCellDelta(
            StationSessionDocument nextDocument,
            StationSessionDelta delta,
            StationWalkGraphScratchSlot scratchSlot = null) {
            if (nextDocument == null) throw new ArgumentNullException(nameof(nextDocument));
            if (delta == null) throw new ArgumentNullException(nameof(delta));

            var next = new StationWalkGraphWorkspace {
                options = options,
                stationArea = stationArea,
                nextCompId = nextCompId,
            };

            // 1. Copy-on-write authored cell shards & content X/Y counters:
            next.authoredShards = (Dictionary<long, StoredCell>[])authoredShards.Clone();
            var clonedAuthoredShard = new bool[ShardCount];
            Dictionary<long, StoredCell> WritableAuthoredShard(int sh) {
                if (!clonedAuthoredShard[sh]) {
                    next.authoredShards[sh] = new Dictionary<long, StoredCell>(authoredShards[sh]);
                    clonedAuthoredShard[sh] = true;
                }
                return next.authoredShards[sh];
            }

            var cxDelta = new Dictionary<int, int>();
            var cyDelta = new Dictionary<int, int>();
            var pxDelta = new Dictionary<int, int>();
            var pyDelta = new Dictionary<int, int>();
            void NoteContentDelta(int x, int y, int d) {
                if (d == 0) return;
                cxDelta[x] = (cxDelta.TryGetValue(x, out int vx) ? vx : 0) + d;
                cyDelta[y] = (cyDelta.TryGetValue(y, out int vy) ? vy : 0) + d;
            }
            void NotePaintedDelta(int x, int y, int d) {
                if (d == 0) return;
                pxDelta[x] = (pxDelta.TryGetValue(x, out int vx) ? vx : 0) + d;
                pyDelta[y] = (pyDelta.TryGetValue(y, out int vy) ? vy : 0) + d;
            }

            var dirtyCellCoords = new HashSet<long>();
            for (int i = 0; i < delta.RemovedCells.Count; i++) {
                var rc = delta.RemovedCells[i];
                long pk = Pack3(rc.X, rc.Y, rc.Z);
                int sh = ShardOf(pk);
                if (authoredShards[sh].ContainsKey(pk) || (clonedAuthoredShard[sh] && next.authoredShards[sh].ContainsKey(pk))) {
                    var shard = WritableAuthoredShard(sh);
                    if (shard.TryGetValue(pk, out var oldCell) && shard.Remove(pk)) {
                        if (oldCell.PaintedGround) NotePaintedDelta(rc.X, rc.Y, -1);
                        else NoteContentDelta(rc.X, rc.Y, -1);
                        dirtyCellCoords.Add(pk);
                    }
                }
            }
            for (int i = 0; i < delta.ChangedCells.Count; i++) {
                var cc = delta.ChangedCells[i];
                double spd = double.IsNaN(cc.Speed) ? options.UnknownFloorSpeed : cc.Speed;
                bool nowPainted = cc.Z == StationWalkGraphBuilder.GroundZ && cc.Solid && cc.PaintedGround;
                long pk = Pack3(cc.X, cc.Y, cc.Z);
                int sh = ShardOf(pk);
                var shard = WritableAuthoredShard(sh);
                bool existed = shard.TryGetValue(pk, out var oldCell);
                shard[pk] = new StoredCell {
                    X = cc.X, Y = cc.Y, Z = cc.Z, Solid = cc.Solid, Zone = cc.Zone, Speed = spd, PaintedGround = nowPainted,
                    Axis = cc.Axis, Plan = cc.Plan, Patches = cc.Patches,
                };
                if (!existed) {
                    if (nowPainted) NotePaintedDelta(cc.X, cc.Y, 1);
                    else NoteContentDelta(cc.X, cc.Y, 1);
                } else if (oldCell.PaintedGround != nowPainted) {
                    if (oldCell.PaintedGround) {
                        NotePaintedDelta(cc.X, cc.Y, -1);
                        NoteContentDelta(cc.X, cc.Y, 1);
                    } else {
                        NoteContentDelta(cc.X, cc.Y, -1);
                        NotePaintedDelta(cc.X, cc.Y, 1);
                    }
                }
                dirtyCellCoords.Add(pk);
            }

            next.planIndex = SimPlanIndex.ApplyDelta(planIndex, delta, options.UnknownFloorSpeed);
            next.glassRampWalls = glassRampWalls;

            // 2. Module contributions (zero copy when pure cell edit; sharded copy-on-write when modules change):
            bool anyRoadAdded = false;
            bool rampWallsChanged = false;
            bool serverModulesChanged = false;
            bool stairLandingsChanged = false;
            bool obstacleRemoved = false;
            bool unportedChanged = false;
            HashSet<string> removedUnportedStrings = null;
            var changedRampBuckets = new HashSet<long>();
            if (!delta.HasModuleChanges) {
                next.moduleShards = moduleShards;
                next.obstacleShards = obstacleShards;
                next.passageEntriesByCoord = passageEntriesByCoord;
                next.passageLanes = passageLanes;
                next.fixtureEntriesByCoord = fixtureEntriesByCoord;
                next.fixtureAccess = fixtureAccess;
                next.exitFloorCounts = exitFloorCounts;
                next.psdEdgeCounts = psdEdgeCounts;
                next.virtualLandingCounts = virtualLandingCounts;
                next.rampWallGrid = rampWallGrid;
                next.hasAnyRampWalls = hasAnyRampWalls;
                next.rampWallContribs = rampWallContribs;
                next.serverModules = serverModules;
                next.unportedEntries = unportedEntries;
                next.cachedUnported = cachedUnported;
            } else {
                next.moduleShards = (Dictionary<string, ModuleContribution>[])moduleShards.Clone();
                var clonedModShard = new bool[ModShardCount];
                Dictionary<string, ModuleContribution> WritableModShard(int sh) {
                    if (!clonedModShard[sh]) {
                        next.moduleShards[sh] = new Dictionary<string, ModuleContribution>(moduleShards[sh], StringComparer.Ordinal);
                        clonedModShard[sh] = true;
                    }
                    return next.moduleShards[sh];
                }

                next.obstacleShards = (Dictionary<long, int>[])obstacleShards.Clone();
                var clonedObsShard = new bool[ModShardCount];
                Func<int, Dictionary<long, int>> writableObsShard = sh => {
                    if (!clonedObsShard[sh]) {
                        next.obstacleShards[sh] = new Dictionary<long, int>(obstacleShards[sh]);
                        clonedObsShard[sh] = true;
                    }
                    return next.obstacleShards[sh];
                };

                bool passagesCloned = false;
                next.passageEntriesByCoord = passageEntriesByCoord;
                next.passageLanes = passageLanes;
                void EnsurePassagesWritable() {
                    if (passagesCloned) return;
                    passagesCloned = true;
                    next.passageEntriesByCoord = new Dictionary<long, List<(string Id, int Rotation, double ExactRotation, int? FareMode)>>(passageEntriesByCoord);
                    next.passageLanes = new Dictionary<long, (int Rotation, double ExactRotation, int? FareMode)>(passageLanes);
                }

                bool fixturesCloned = false;
                next.fixtureEntriesByCoord = fixtureEntriesByCoord;
                next.fixtureAccess = fixtureAccess;
                void EnsureFixturesWritable() {
                    if (fixturesCloned) return;
                    fixturesCloned = true;
                    next.fixtureEntriesByCoord = new Dictionary<long, List<(string Id, long FrontCoord)>>(fixtureEntriesByCoord);
                    next.fixtureAccess = new Dictionary<long, long>(fixtureAccess);
                }

                bool exitFloorsCloned = false;
                next.exitFloorCounts = exitFloorCounts;
                void EnsureExitFloorsWritable() {
                    if (exitFloorsCloned) return;
                    exitFloorsCloned = true;
                    next.exitFloorCounts = new Dictionary<long, int>(exitFloorCounts);
                }

                bool psdEdgesCloned = false;
                next.psdEdgeCounts = psdEdgeCounts;
                void EnsurePsdEdgesWritable() {
                    if (psdEdgesCloned) return;
                    psdEdgesCloned = true;
                    next.psdEdgeCounts = new Dictionary<long, int>(psdEdgeCounts);
                }

                bool virtualLandingsCloned = false;
                next.virtualLandingCounts = virtualLandingCounts;
                void EnsureVirtualLandingsWritable() {
                    if (virtualLandingsCloned) return;
                    virtualLandingsCloned = true;
                    next.virtualLandingCounts = new Dictionary<long, int>(virtualLandingCounts);
                }

                for (int i = 0; i < delta.RemovedModules.Count; i++) {
                    string rmId = delta.RemovedModules[i];
                    if (!string.IsNullOrEmpty(rmId) && next.TryGetModuleContrib(rmId, out var oldC)) {
                        WritableModShard(ModuleShardOf(rmId)).Remove(rmId);
                        if (oldC.IsServerOrPlatformOrExit) serverModulesChanged = true;
                        if (oldC.ObstacleCoords != null && oldC.ObstacleCoords.Length > 0) obstacleRemoved = true;
                        if (oldC.HasPassageLane) EnsurePassagesWritable();
                        if (oldC.FixtureAccess != null && oldC.FixtureAccess.Length > 0) { EnsureFixturesWritable(); obstacleRemoved = true; }
                        if (oldC.ExitFloorCoords != null && oldC.ExitFloorCoords.Length > 0) { EnsureExitFloorsWritable(); obstacleRemoved = true; }
                        if (oldC.PsdEdgeCoords != null && oldC.PsdEdgeCoords.Length > 0) EnsurePsdEdgesWritable();
                        if (oldC.HasStairLandings) { EnsureVirtualLandingsWritable(); stairLandingsChanged = true; obstacleRemoved = true; }
                        if (oldC.Unported != null && oldC.Unported.Length > 0) {
                            unportedChanged = true;
                            removedUnportedStrings ??= new HashSet<string>(StringComparer.Ordinal);
                            for (int u = 0; u < oldC.Unported.Length; u++) removedUnportedStrings.Add(oldC.Unported[u]);
                        }
                        RemoveModuleContributionFromShards(oldC, writableObsShard, next.passageEntriesByCoord, next.passageLanes, next.fixtureEntriesByCoord, next.fixtureAccess, next.exitFloorCounts, next.psdEdgeCounts, next.virtualLandingCounts, dirtyCellCoords);
                        for (int k = 0; k < oldC.ContentXs.Length; k++) NoteContentDelta(oldC.ContentXs[k], oldC.ContentYs[k], -1);
                        if (oldC.RampWalls != null && oldC.RampWalls.Length > 0) {
                            rampWallsChanged = true;
                            obstacleRemoved = true;
                            CollectRampWallBuckets(oldC.RampWalls, changedRampBuckets);
                        }
                    }
                }
                for (int i = 0; i < delta.ChangedModules.Count; i++) {
                    var mod = delta.ChangedModules[i];
                    string modId = mod.Id ?? "";
                    if (mod.Type == "road") anyRoadAdded = true;
                    if (next.TryGetModuleContrib(modId, out var oldC)) {
                        if (oldC.IsServerOrPlatformOrExit) serverModulesChanged = true;
                        if (oldC.ObstacleCoords != null && oldC.ObstacleCoords.Length > 0) obstacleRemoved = true;
                        if (oldC.HasPassageLane) EnsurePassagesWritable();
                        if (oldC.FixtureAccess != null && oldC.FixtureAccess.Length > 0) { EnsureFixturesWritable(); obstacleRemoved = true; }
                        if (oldC.ExitFloorCoords != null && oldC.ExitFloorCoords.Length > 0) { EnsureExitFloorsWritable(); obstacleRemoved = true; }
                        if (oldC.PsdEdgeCoords != null && oldC.PsdEdgeCoords.Length > 0) EnsurePsdEdgesWritable();
                        if (oldC.HasStairLandings) { EnsureVirtualLandingsWritable(); stairLandingsChanged = true; obstacleRemoved = true; }
                        if (oldC.Unported != null && oldC.Unported.Length > 0) unportedChanged = true;
                        RemoveModuleContributionFromShards(oldC, writableObsShard, next.passageEntriesByCoord, next.passageLanes, next.fixtureEntriesByCoord, next.fixtureAccess, next.exitFloorCounts, next.psdEdgeCounts, next.virtualLandingCounts, dirtyCellCoords);
                        for (int k = 0; k < oldC.ContentXs.Length; k++) NoteContentDelta(oldC.ContentXs[k], oldC.ContentYs[k], -1);
                        if (oldC.RampWalls != null && oldC.RampWalls.Length > 0) {
                            rampWallsChanged = true;
                            obstacleRemoved = true;
                            CollectRampWallBuckets(oldC.RampWalls, changedRampBuckets);
                        }
                    }
                    var newC = BuildModuleContribution(mod, i);
                    if (newC.IsServerOrPlatformOrExit) serverModulesChanged = true;
                    if (newC.HasPassageLane) EnsurePassagesWritable();
                    if (newC.FixtureAccess != null && newC.FixtureAccess.Length > 0) EnsureFixturesWritable();
                    if (newC.ExitFloorCoords != null && newC.ExitFloorCoords.Length > 0) EnsureExitFloorsWritable();
                    if (newC.PsdEdgeCoords != null && newC.PsdEdgeCoords.Length > 0) EnsurePsdEdgesWritable();
                    if (newC.HasStairLandings) { EnsureVirtualLandingsWritable(); stairLandingsChanged = true; }
                    if (newC.Unported != null && newC.Unported.Length > 0) unportedChanged = true;
                    WritableModShard(ModuleShardOf(modId))[modId] = newC;
                    ApplyModuleContributionToShards(newC, next.obstacleShards, writableObsShard, next.passageEntriesByCoord, next.passageLanes, next.fixtureEntriesByCoord, next.fixtureAccess, next.exitFloorCounts, next.psdEdgeCounts, next.virtualLandingCounts, null, dirtyCellCoords);
                    for (int k = 0; k < newC.ContentXs.Length; k++) NoteContentDelta(newC.ContentXs[k], newC.ContentYs[k], 1);
                    if (newC.RampWalls != null && newC.RampWalls.Length > 0) {
                        rampWallsChanged = true;
                        CollectRampWallBuckets(newC.RampWalls, changedRampBuckets);
                    }
                }

                if (!rampWallsChanged && !serverModulesChanged && !unportedChanged) {
                    next.rampWallGrid = rampWallGrid;
                    next.hasAnyRampWalls = hasAnyRampWalls;
                    next.rampWallContribs = rampWallContribs;
                    next.serverModules = serverModules;
                    next.unportedEntries = unportedEntries;
                    next.cachedUnported = cachedUnported;
                } else if (delta.OrderedModules == null && delta.OrderedModuleIds == null) {
                    // Incremental O(|serverModules| + |rampWallContribs| + |unportedEntries|) update:
                    // avoids scanning all 76k document modules on placements, in-place edits, and removals.
                    var removedIdSet = delta.RemovedModules.Count > 0
                        ? new HashSet<string>(delta.RemovedModules, StringComparer.Ordinal)
                        : null;
                    Dictionary<string, ModuleContribution> changedContribById = null;
                    var changedNewIds = delta.ChangedModules.Count > 0 ? new List<string>(delta.ChangedModules.Count) : null;
                    if (delta.ChangedModules.Count > 0) {
                        changedContribById = new Dictionary<string, ModuleContribution>(delta.ChangedModules.Count, StringComparer.Ordinal);
                        for (int i = 0; i < delta.ChangedModules.Count; i++) {
                            string id = delta.ChangedModules[i].Id ?? "";
                            if (next.TryGetModuleContrib(id, out var nc)) {
                                changedContribById[id] = nc;
                                changedNewIds.Add(id);
                            }
                        }
                    }

                    bool needsCanonicalServerScan = false;
                    if (serverModulesChanged && delta.InPlaceUpdateOnly && changedContribById != null) {
                        foreach (var kv in changedContribById) {
                            if (kv.Value.IsServerOrPlatformOrExit && TryGetModuleContrib(kv.Key, out var oldC) && !oldC.IsServerOrPlatformOrExit) {
                                needsCanonicalServerScan = true;
                                break;
                            }
                        }
                    }

                    if (!rampWallsChanged) {
                        next.rampWallGrid = rampWallGrid;
                        next.hasAnyRampWalls = hasAnyRampWalls;
                        next.rampWallContribs = rampWallContribs;
                    } else {
                        var nextRamps = new List<ModuleContribution>(rampWallContribs.Count + (changedNewIds?.Count ?? 0));
                        var placed = changedContribById != null ? new HashSet<string>(StringComparer.Ordinal) : null;
                        for (int i = 0; i < rampWallContribs.Count; i++) {
                            var rc = rampWallContribs[i];
                            if (removedIdSet != null && removedIdSet.Contains(rc.Id)) continue;
                            if (changedContribById != null && changedContribById.TryGetValue(rc.Id, out var rep)) {
                                placed.Add(rc.Id);
                                if (rep.RampWalls != null && rep.RampWalls.Length > 0) nextRamps.Add(rep);
                            } else {
                                nextRamps.Add(rc);
                            }
                        }
                        if (changedNewIds != null) {
                            for (int i = 0; i < changedNewIds.Count; i++) {
                                string id = changedNewIds[i];
                                if (placed.Add(id) && changedContribById.TryGetValue(id, out var nc) && nc.RampWalls != null && nc.RampWalls.Length > 0) {
                                    nextRamps.Add(nc);
                                }
                            }
                        }
                        var grid = new Dictionary<long, List<RampWall>>();
                        for (int i = 0; i < nextRamps.Count; i++) AddRampWallsToGrid(nextRamps[i].RampWalls, grid);
                        next.rampWallContribs = nextRamps;
                        next.rampWallGrid = grid;
                        next.hasAnyRampWalls = nextRamps.Count > 0;
                    }

                    if (!serverModulesChanged) {
                        next.serverModules = serverModules;
                    } else if (!needsCanonicalServerScan) {
                        var nextServers = new List<StationModuleFact>(serverModules.Count + (changedNewIds?.Count ?? 0));
                        var placed = changedContribById != null ? new HashSet<string>(StringComparer.Ordinal) : null;
                        for (int i = 0; i < serverModules.Count; i++) {
                            var sm = serverModules[i];
                            string id = sm.Id ?? "";
                            if (removedIdSet != null && removedIdSet.Contains(id)) continue;
                            if (changedContribById != null && changedContribById.TryGetValue(id, out var rep)) {
                                placed.Add(id);
                                if (rep.IsServerOrPlatformOrExit) nextServers.Add(rep.Fact);
                            } else {
                                nextServers.Add(sm);
                            }
                        }
                        if (changedNewIds != null) {
                            for (int i = 0; i < changedNewIds.Count; i++) {
                                string id = changedNewIds[i];
                                if (placed.Add(id) && changedContribById.TryGetValue(id, out var nc) && nc.IsServerOrPlatformOrExit) {
                                    nextServers.Add(nc.Fact);
                                }
                            }
                        }
                        next.serverModules = nextServers;
                    } else {
                        var nextServers = new List<StationModuleFact>(serverModules.Count + delta.ChangedModules.Count);
                        for (int i = 0; i < nextDocument.Modules.Count; i++) {
                            var mod = nextDocument.Modules[i];
                            if (!string.IsNullOrEmpty(mod.Id) && next.TryGetModuleContrib(mod.Id, out var c) && c.IsServerOrPlatformOrExit) {
                                nextServers.Add(mod);
                            }
                        }
                        next.serverModules = nextServers;
                    }

                    if (!unportedChanged) {
                        next.unportedEntries = unportedEntries;
                        next.cachedUnported = cachedUnported;
                    } else {
                        var nextUnpEntries = new List<(string Id, string[] Unported)>(unportedEntries.Count + (changedNewIds?.Count ?? 0));
                        var placed = changedContribById != null ? new HashSet<string>(StringComparer.Ordinal) : null;
                        var flat = new List<string>(cachedUnported.Length + 4);
                        for (int i = 0; i < unportedEntries.Count; i++) {
                            var entry = unportedEntries[i];
                            if (removedIdSet != null && removedIdSet.Contains(entry.Id)) continue;
                            if (changedContribById != null && changedContribById.TryGetValue(entry.Id, out var rep)) {
                                placed.Add(entry.Id);
                                if (rep.Unported != null && rep.Unported.Length > 0) {
                                    nextUnpEntries.Add((entry.Id, rep.Unported));
                                    for (int u = 0; u < rep.Unported.Length; u++) flat.Add(rep.Unported[u]);
                                }
                            } else {
                                nextUnpEntries.Add(entry);
                                for (int u = 0; u < entry.Unported.Length; u++) flat.Add(entry.Unported[u]);
                            }
                        }
                        if (changedNewIds != null) {
                            for (int i = 0; i < changedNewIds.Count; i++) {
                                string id = changedNewIds[i];
                                if (placed.Add(id) && changedContribById.TryGetValue(id, out var nc) && nc.Unported != null && nc.Unported.Length > 0) {
                                    nextUnpEntries.Add((id, nc.Unported));
                                    for (int u = 0; u < nc.Unported.Length; u++) flat.Add(nc.Unported[u]);
                                }
                            }
                        }
                        next.unportedEntries = nextUnpEntries;
                        next.cachedUnported = flat.ToArray();
                    }
                } else {
                    next.rampWallGrid = rampWallsChanged ? new Dictionary<long, List<RampWall>>() : rampWallGrid;
                    next.rampWallContribs = rampWallsChanged ? new List<ModuleContribution>(rampWallContribs.Count + 4) : rampWallContribs;
                    next.serverModules = serverModulesChanged
                        ? new List<StationModuleFact>(serverModules.Count + delta.ChangedModules.Count)
                        : serverModules;
                    next.unportedEntries = unportedChanged ? new List<(string Id, string[] Unported)>(unportedEntries.Count + 4) : unportedEntries;
                    var unportedList = unportedChanged ? new List<string>(cachedUnported.Length + 4) : null;
                    bool anyRamp = hasAnyRampWalls && !rampWallsChanged;
                    for (int i = 0; i < nextDocument.Modules.Count; i++) {
                        var mod = nextDocument.Modules[i];
                        ModuleContribution c;
                        if (string.IsNullOrEmpty(mod.Id) || !next.TryGetModuleContrib(mod.Id, out c)) {
                            c = BuildModuleContribution(mod, i);
                        }
                        if (rampWallsChanged && c.RampWalls != null && c.RampWalls.Length > 0) {
                            anyRamp = true;
                            next.rampWallContribs.Add(c);
                            AddRampWallsToGrid(c.RampWalls, next.rampWallGrid);
                        }
                        if (serverModulesChanged && c.IsServerOrPlatformOrExit) next.serverModules.Add(mod);
                        if (unportedChanged && c.Unported != null && c.Unported.Length > 0) {
                            next.unportedEntries.Add((c.Id, c.Unported));
                            for (int u = 0; u < c.Unported.Length; u++) unportedList.Add(c.Unported[u]);
                        }
                    }
                    next.hasAnyRampWalls = anyRamp;
                    next.cachedUnported = unportedChanged ? unportedList.ToArray() : cachedUnported;
                }
            }

            next.contentX = contentX.Apply(cxDelta);
            next.contentY = contentY.Apply(cyDelta);
            next.paintedX = paintedX.Apply(pxDelta);
            next.paintedY = paintedY.Apply(pyDelta);
            next.ComputeGroundWindow(out next.hasGroundWindow, out next.gx0, out next.gx1, out next.gy0, out next.gy1);

            // If virtual street window expanded/shrunk at the station perimeter, add symmetric difference:
            if (hasGroundWindow != next.hasGroundWindow ||
                gx0 != next.gx0 || gx1 != next.gx1 || gy0 != next.gy0 || gy1 != next.gy1) {
                CollectGroundWindowDiff(
                    hasGroundWindow, gx0, gx1, gy0, gy1,
                    next.hasGroundWindow, next.gx0, next.gx1, next.gy0, next.gy1,
                    dirtyCellCoords);
            }

            // Recompute blocked stair landing seams when any multi-run stair changed or authored cells edited near one:
            bool recomputeLandingSeams = stairLandingsChanged ||
                (blockedLandingSeams != null && (delta.ChangedCells.Count > 0 || delta.RemovedCells.Count > 0));
            next.blockedLandingSeams = recomputeLandingSeams
                ? StationWalkGraphBuilder.ComputeBlockedLandingSeams(
                    next.serverModules,
                    (ax, ay, az) => next.IsAuthoredSolid(ax, ay, az))
                : blockedLandingSeams;
            bool recomputeStaffDoors = serverModulesChanged;
            next.staffDoorThresholds = recomputeStaffDoors
                ? StationWalkGraphBuilder.ComputeStaffDoorThresholds(next.serverModules)
                : staffDoorThresholds;
            bool glassRampWallsChanged = false;
            if (recomputeStaffDoors) {
                next.glassCurtainSeams = StationWalkGraphBuilder.ComputeGlassCurtainBarriers(next.serverModules, out _, out var rotGlassWalls);
                RampWall[] nextGlassWalls = null;
                if (rotGlassWalls != null && rotGlassWalls.Count > 0) {
                    nextGlassWalls = new RampWall[rotGlassWalls.Count];
                    for (int k = 0; k < rotGlassWalls.Count; k++) {
                        var r = rotGlassWalls[k];
                        nextGlassWalls[k] = new RampWall { Ax = r.Ax, Ay = r.Ay, Bx = r.Bx, By = r.By, Z0 = r.Z0, Z1 = r.Z1 };
                    }
                }
                if (!SameRampWalls(glassRampWalls, nextGlassWalls)) {
                    glassRampWallsChanged = true;
                    if (glassRampWalls != null && glassRampWalls.Length > 0) CollectRampWallBuckets(glassRampWalls, changedRampBuckets);
                    if (nextGlassWalls != null && nextGlassWalls.Length > 0) CollectRampWallBuckets(nextGlassWalls, changedRampBuckets);
                    next.glassRampWalls = nextGlassWalls;
                }
            } else {
                next.glassCurtainSeams = glassCurtainSeams;
            }
            if (rampWallsChanged || glassRampWallsChanged) {
                rampWallsChanged = true;
                if (glassRampWallsChanged) {
                    var grid = new Dictionary<long, List<RampWall>>();
                    for (int i = 0; i < next.rampWallContribs.Count; i++) AddRampWallsToGrid(next.rampWallContribs[i].RampWalls, grid);
                    if (next.glassRampWalls != null && next.glassRampWalls.Length > 0) AddRampWallsToGrid(next.glassRampWalls, grid);
                    next.rampWallGrid = grid;
                    next.hasAnyRampWalls = next.rampWallContribs.Count > 0 || (next.glassRampWalls != null && next.glassRampWalls.Length > 0);
                } else if (next.glassRampWalls != null && next.glassRampWalls.Length > 0) {
                    AddRampWallsToGrid(next.glassRampWalls, next.rampWallGrid);
                    next.hasAnyRampWalls = true;
                }
            }

            // 3. Expand candidate node coordinates: every dirty cell (x,y,z2) and (x,y,z2-2) underneath it
            //    (plus local +/-2 below-halo when oriented plan geometry is present near the dirty cell):
            bool hasAnyPlanIndex = planIndex != null || next.planIndex != null;
            var planBoxScratch = hasAnyPlanIndex ? new List<SimPlanEntry>(16) : null;
            var candidateCoords = new List<long>(dirtyCellCoords.Count * 2);
            var candidateSet = new HashSet<long>();
            foreach (long pk in dirtyCellCoords) {
                if (candidateSet.Add(pk)) candidateCoords.Add(pk);
                Unpack3Half(pk, out int x, out int y, out int z2);
                long below = Pack3Half(x, y, z2 - 2);
                if (candidateSet.Add(below)) candidateCoords.Add(below);
                if (hasAnyPlanIndex && (z2 & 1) == 0) {
                    int zInt = z2 / 2;
                    bool nearPlan =
                        (planIndex != null && (planIndex.HasPlanAt(x, y, zInt) || planIndex.HasPlanNear(x, y, zInt) || planIndex.HasPlanNear(x, y, zInt - 1))) ||
                        (next.planIndex != null && (next.planIndex.HasPlanAt(x, y, zInt) || next.planIndex.HasPlanNear(x, y, zInt) || next.planIndex.HasPlanNear(x, y, zInt - 1)));
                    if (nearPlan) {
                        for (int dx = -2; dx <= 2; dx++) {
                            for (int dy = -2; dy <= 2; dy++) {
                                long nbBelow = Pack3Half(x + dx, y + dy, z2 - 2);
                                if (candidateSet.Add(nbBelow)) candidateCoords.Add(nbBelow);
                            }
                        }
                        if (next.planIndex != null) {
                            next.planIndex.EntriesInBox(x - 2.5, y - 2.5, x + 3.5, y + 3.5, zInt - 1, planBoxScratch);
                            for (int e = 0; e < planBoxScratch.Count; e++) {
                                if (candidateSet.Add(planBoxScratch[e].Key)) candidateCoords.Add(planBoxScratch[e].Key);
                            }
                        }
                    }
                }
            }
            candidateCoords.Sort();

            // 4. Copy-on-write node arrays and shards (using reusable ping-pong scratchSlot when supplied):
            int oldCount = nodeCount;

            next.nodeShards = (Dictionary<long, int>[])nodeShards.Clone();
            var clonedNodeShard = new bool[ShardCount];
            Dictionary<long, int> WritableNodeShard(int sh) {
                if (!clonedNodeShard[sh]) {
                    next.nodeShards[sh] = new Dictionary<long, int>(nodeShards[sh]);
                    clonedNodeShard[sh] = true;
                }
                return next.nodeShards[sh];
            }

            var toRemoveCoords = new List<long>();
            var toAddNodes = new List<(long Coord, int X, int Y, int Z2, int Zone, double Speed, double Cx, double Cy)>();
            var toUpdateAttrs = new List<(int CurrentSlot, long Coord, int Zone, double Speed, double Cx, double Cy)>();

            for (int i = 0; i < candidateCoords.Count; i++) {
                long pk = candidateCoords[i];
                Unpack3Half(pk, out int x, out int y, out int z2);
                bool wasNode = nodeShards[ShardOf(pk)].TryGetValue(pk, out int existingSlot);
                bool willBeNode = next.EvaluateWalkableHalf(x, y, z2, out int newZone, out double newSpeed, out double newCx, out double newCy);
                if (wasNode && !willBeNode) {
                    toRemoveCoords.Add(pk);
                } else if (!wasNode && willBeNode) {
                    toAddNodes.Add((pk, x, y, z2, newZone, newSpeed, newCx, newCy));
                } else if (wasNode && willBeNode) {
                    if (nodeZone[existingSlot] != newZone ||
                        Math.Abs(nodeSpeed[existingSlot] - newSpeed) > 1e-12 ||
                        Math.Abs(nodeX[existingSlot] - newCx) > 1e-9 ||
                        Math.Abs(nodeY[existingSlot] - newCy) > 1e-9 ||
                        (hasAnyPlanIndex && dirtyCellCoords.Contains(pk))) {
                        toUpdateAttrs.Add((existingSlot, pk, newZone, newSpeed, newCx, newCy));
                    }
                }
            }

            int maxCap = oldCount - toRemoveCoords.Count + toAddNodes.Count;
            if (maxCap < 0) maxCap = 0;
            int copyCap = Math.Max(oldCount, maxCap);

            int[] oldToNew;
            bool[] oldNodeTouched;
            int[] newToOld;
            if (scratchSlot != null) {
                scratchSlot.EnsureCapacity(copyCap);
                oldToNew = scratchSlot.OldToNew;
                oldNodeTouched = scratchSlot.OldNodeTouched;
                if (oldCount > 0) Array.Clear(oldNodeTouched, 0, oldCount);
                newToOld = scratchSlot.NewToOld;
                next.nodeCoord = scratchSlot.NodeCoord;
                next.nodeKey = scratchSlot.NodeKey;
                next.nodeX = scratchSlot.NodeX;
                next.nodeY = scratchSlot.NodeY;
                next.nodeZ = scratchSlot.NodeZ;
                next.nodeSpeed = scratchSlot.NodeSpeed;
                next.nodeZone = scratchSlot.NodeZone;
                next.planarDegree = scratchSlot.PlanarDegree;
                next.adjTo = scratchSlot.AdjTo;
                next.adjCost = scratchSlot.AdjCost;
                next.adjKind = scratchSlot.AdjKind;
                next.adjServer = scratchSlot.AdjServer;
                next.walkComponent = scratchSlot.WalkComponent;
            } else {
                oldToNew = new int[oldCount];
                oldNodeTouched = new bool[oldCount];
                if (threadScratchNewToOld == null || threadScratchNewToOld.Length < copyCap) {
                    threadScratchNewToOld = new int[Math.Max(copyCap + 256, 1024)];
                }
                newToOld = threadScratchNewToOld;
                next.nodeCoord = new long[copyCap];
                next.nodeKey = new string[copyCap];
                next.nodeX = new double[copyCap];
                next.nodeY = new double[copyCap];
                next.nodeZ = new double[copyCap];
                next.nodeSpeed = new double[copyCap];
                next.nodeZone = new int[copyCap];
                next.planarDegree = new byte[copyCap];
                next.adjTo = new int[copyCap][];
                next.adjCost = new double[copyCap][];
                next.adjKind = new int[copyCap][];
                next.adjServer = new int[copyCap][];
                next.walkComponent = new int[copyCap];
            }
            for (int i = 0; i < oldCount; i++) {
                oldToNew[i] = i;
                newToOld[i] = i;
            }

            if (oldCount > 0) {
                Array.Copy(nodeCoord, next.nodeCoord, oldCount);
                Array.Copy(nodeKey, next.nodeKey, oldCount);
                Array.Copy(nodeX, next.nodeX, oldCount);
                Array.Copy(nodeY, next.nodeY, oldCount);
                Array.Copy(nodeZ, next.nodeZ, oldCount);
                Array.Copy(nodeSpeed, next.nodeSpeed, oldCount);
                Array.Copy(nodeZone, next.nodeZone, oldCount);
                Array.Copy(planarDegree, next.planarDegree, oldCount);
                Array.Copy(adjTo, next.adjTo, oldCount);
                Array.Copy(adjCost, next.adjCost, oldCount);
                Array.Copy(adjKind, next.adjKind, oldCount);
                Array.Copy(adjServer, next.adjServer, oldCount);
                Array.Copy(walkComponent, next.walkComponent, oldCount);
            }
            next.walkCompSizes = new Dictionary<int, int>(walkCompSizes);

            var nxDelta = new Dictionary<int, int>();
            var nyDelta = new Dictionary<int, int>();
            var lzDelta = new Dictionary<int, int>();
            void NoteNodeAxisDeltaHalf(int x, int y, int z2, int d) {
                nxDelta[x] = (nxDelta.TryGetValue(x, out int vx) ? vx : 0) + d;
                nyDelta[y] = (nyDelta.TryGetValue(y, out int vy) ? vy : 0) + d;
                if ((z2 & 1) == 0) {
                    int wholeZ = z2 / 2;
                    lzDelta[wholeZ] = (lzDelta.TryGetValue(wholeZ, out int vz) ? vz : 0) + d;
                }
            }

            // Track planar edge rebuild roots (coords whose 3x3 planar neighborhood needs edge rebuild)
            // and split seeds per old WalkComponent:
            var planarDirtySeeds = new HashSet<long>();
            var splitSeedsByComp = new Dictionary<int, HashSet<long>>();

            void AddSplitNeighborsOfCoord(long centerCoord, int compId) {
                Unpack3Half(centerCoord, out int cx, out int cy, out int cz2);
                if (!splitSeedsByComp.TryGetValue(compId, out var set)) {
                    splitSeedsByComp[compId] = set = new HashSet<long>();
                }
                for (int dx = -1; dx <= 1; dx++) {
                    for (int dy = -1; dy <= 1; dy++) {
                        if (dx == 0 && dy == 0) continue;
                        set.Add(Pack3Half(cx + dx, cy + dy, cz2));
                    }
                }
                if (hasAnyPlanIndex && nodeShards[ShardOf(centerCoord)].TryGetValue(centerCoord, out int oldSlot)) {
                    int pDeg = planarDegree[oldSlot];
                    var outs = adjTo[oldSlot];
                    for (int e = 0; e < pDeg; e++) {
                        int oldNb = outs[e];
                        if ((uint)oldNb < (uint)oldCount) set.Add(nodeCoord[oldNb]);
                    }
                }
            }

            // Apply attribute updates on surviving nodes before pop-and-swap:
            for (int i = 0; i < toUpdateAttrs.Count; i++) {
                var upd = toUpdateAttrs[i];
                int slot = upd.CurrentSlot;
                int prevZone = next.nodeZone[slot];
                if (prevZone != upd.Zone) {
                    if (prevZone != StationWalkGraphBuilder.ZoneOutside) next.stationArea -= 1;
                    if (upd.Zone != StationWalkGraphBuilder.ZoneOutside) next.stationArea += 1;
                    if (options.ZoneBarriers) AddSplitNeighborsOfCoord(upd.Coord, next.walkComponent[slot]);
                }
                next.nodeZone[slot] = upd.Zone;
                next.nodeSpeed[slot] = upd.Speed;
                next.nodeX[slot] = upd.Cx;
                next.nodeY[slot] = upd.Cy;
                oldNodeTouched[slot] = true;
                planarDirtySeeds.Add(upd.Coord);
            }

            // Apply node removals via dense pop-and-swap:
            int currentCount = oldCount;
            var removedOldList = toRemoveCoords.Count > 0 ? new List<int>(toRemoveCoords.Count) : null;
            var candidateMovedOrig = toRemoveCoords.Count > 0 ? new List<int>(toRemoveCoords.Count) : null;
            for (int i = 0; i < toRemoveCoords.Count; i++) {
                long rmCoord = toRemoveCoords[i];
                int rmShard = ShardOf(rmCoord);
                if (!next.nodeShards[rmShard].TryGetValue(rmCoord, out int slot)) continue;

                Unpack3Half(rmCoord, out int rx, out int ry, out int rz2);
                NoteNodeAxisDeltaHalf(rx, ry, rz2, -1);
                if (next.nodeZone[slot] != StationWalkGraphBuilder.ZoneOutside) next.stationArea -= 1;

                int comp = next.walkComponent[slot];
                if (next.walkCompSizes.TryGetValue(comp, out int csz)) {
                    if (csz <= 1) next.walkCompSizes.Remove(comp);
                    else next.walkCompSizes[comp] = csz - 1;
                }
                AddSplitNeighborsOfCoord(rmCoord, comp);
                planarDirtySeeds.Add(rmCoord);

                int removedOrig = newToOld[slot];
                if (removedOrig >= 0 && removedOrig < oldCount) {
                    oldToNew[removedOrig] = -1;
                    oldNodeTouched[removedOrig] = true;
                    removedOldList.Add(removedOrig);
                }

                WritableNodeShard(rmShard).Remove(rmCoord);
                int last = currentCount - 1;
                if (slot != last) {
                    long movedCoord = next.nodeCoord[last];
                    next.nodeCoord[slot] = movedCoord;
                    next.nodeKey[slot] = next.nodeKey[last];
                    next.nodeX[slot] = next.nodeX[last];
                    next.nodeY[slot] = next.nodeY[last];
                    next.nodeZ[slot] = next.nodeZ[last];
                    next.nodeSpeed[slot] = next.nodeSpeed[last];
                    next.nodeZone[slot] = next.nodeZone[last];
                    next.planarDegree[slot] = next.planarDegree[last];
                    next.adjTo[slot] = next.adjTo[last];
                    next.adjCost[slot] = next.adjCost[last];
                    next.adjKind[slot] = next.adjKind[last];
                    next.adjServer[slot] = next.adjServer[last];
                    next.walkComponent[slot] = next.walkComponent[last];

                    WritableNodeShard(ShardOf(movedCoord))[movedCoord] = slot;
                    int movedOrig = newToOld[last];
                    newToOld[slot] = movedOrig;
                    if (movedOrig >= 0 && movedOrig < oldCount) {
                        oldToNew[movedOrig] = slot;
                        candidateMovedOrig.Add(movedOrig);
                    }
                    // Rebuild planar edges around movedCoord so its neighbors point to `slot` instead of `last`:
                    planarDirtySeeds.Add(movedCoord);
                }
                currentCount--;
            }

            (int OldId, int NewId)[] movedNodesArr = Array.Empty<(int, int)>();
            if (candidateMovedOrig != null && candidateMovedOrig.Count > 0) {
                var movedList = new List<(int OldId, int NewId)>(candidateMovedOrig.Count);
                var seenMoved = new HashSet<int>();
                for (int i = 0; i < candidateMovedOrig.Count; i++) {
                    int orig = candidateMovedOrig[i];
                    if (!seenMoved.Add(orig)) continue;
                    int ns = oldToNew[orig];
                    if (ns >= 0 && ns != orig) movedList.Add((orig, ns));
                }
                if (movedList.Count > 0) movedNodesArr = movedList.ToArray();
            }

            // Apply node additions at the end [currentCount ..]:
            int addedNewNodeStart = currentCount;
            bool connectivityIncreased = serverModulesChanged || obstacleRemoved;
            for (int i = 0; i < toAddNodes.Count; i++) {
                var add = toAddNodes[i];
                int slot = currentCount++;
                WritableNodeShard(ShardOf(add.Coord))[add.Coord] = slot;
                next.nodeCoord[slot] = add.Coord;
                next.nodeKey[slot] = StationWalkGraph.CellKeyHalf(add.X, add.Y, add.Z2);
                next.nodeX[slot] = add.Cx;
                next.nodeY[slot] = add.Cy;
                next.nodeZ[slot] = add.Z2 * 0.5 + 1.0;
                next.nodeSpeed[slot] = add.Speed;
                next.nodeZone[slot] = add.Zone;
                next.planarDegree[slot] = 0;
                next.adjTo[slot] = Array.Empty<int>();
                next.adjCost[slot] = Array.Empty<double>();
                next.adjKind[slot] = Array.Empty<int>();
                next.adjServer[slot] = Array.Empty<int>();

                int freshComp = ++next.nextCompId;
                next.walkComponent[slot] = freshComp;
                next.walkCompSizes[freshComp] = 1;

                if (add.Zone != StationWalkGraphBuilder.ZoneOutside) next.stationArea += 1;
                NoteNodeAxisDeltaHalf(add.X, add.Y, add.Z2, 1);
                newToOld[slot] = -1;
                planarDirtySeeds.Add(add.Coord);
                connectivityIncreased = true;
            }

            next.nodeCount = currentCount;
            if (scratchSlot != null) {
                if (currentCount < oldCount) {
                    int clearLen = oldCount - currentCount;
                    Array.Clear(next.nodeKey, currentCount, clearLen);
                    Array.Clear(next.adjTo, currentCount, clearLen);
                    Array.Clear(next.adjCost, currentCount, clearLen);
                    Array.Clear(next.adjKind, currentCount, clearLen);
                    Array.Clear(next.adjServer, currentCount, clearLen);
                }
            } else if (next.nodeCoord.Length != currentCount) {
                Array.Resize(ref next.nodeCoord, currentCount);
                Array.Resize(ref next.nodeKey, currentCount);
                Array.Resize(ref next.nodeX, currentCount);
                Array.Resize(ref next.nodeY, currentCount);
                Array.Resize(ref next.nodeZ, currentCount);
                Array.Resize(ref next.nodeSpeed, currentCount);
                Array.Resize(ref next.nodeZone, currentCount);
                Array.Resize(ref next.planarDegree, currentCount);
                Array.Resize(ref next.adjTo, currentCount);
                Array.Resize(ref next.adjCost, currentCount);
                Array.Resize(ref next.adjKind, currentCount);
                Array.Resize(ref next.adjServer, currentCount);
                Array.Resize(ref next.walkComponent, currentCount);
            }

            next.nodeXCounter = nodeXCounter.Apply(nxDelta);
            next.nodeYCounter = nodeYCounter.Apply(nyDelta);
            next.levelZCounter = levelZCounter.Apply(lzDelta);

            // Also add any dirty gateMode coords (affecting 2x2 diagonal rule), changed stair landing seams, and changed RampWall bucket nodes:
            foreach (long dc in dirtyCellCoords) {
                planarDirtySeeds.Add(dc);
            }
            if (recomputeLandingSeams) {
                void TouchSeamCoord(long coord, bool closed) {
                    planarDirtySeeds.Add(coord);
                    if (next.nodeShards[ShardOf(coord)].TryGetValue(coord, out int u)) {
                        int orig = newToOld[u];
                        if (orig >= 0 && orig < oldCount) oldNodeTouched[orig] = true;
                        if (closed) AddSplitNeighborsOfCoord(coord, next.walkComponent[u]);
                    }
                }
                if (blockedLandingSeams != null) {
                    foreach (var seam in blockedLandingSeams) {
                        if (next.blockedLandingSeams == null || !next.blockedLandingSeams.Contains(seam)) {
                            TouchSeamCoord(seam.A, closed: false);
                            TouchSeamCoord(seam.B, closed: false);
                            connectivityIncreased = true;
                        }
                    }
                }
                if (next.blockedLandingSeams != null) {
                    foreach (var seam in next.blockedLandingSeams) {
                        if (blockedLandingSeams == null || !blockedLandingSeams.Contains(seam)) {
                            TouchSeamCoord(seam.A, closed: true);
                            TouchSeamCoord(seam.B, closed: true);
                        }
                    }
                }
            }
            if (recomputeStaffDoors) {
                void TouchDoorCoord(long coord, bool closed) {
                    planarDirtySeeds.Add(coord);
                    if (next.nodeShards[ShardOf(coord)].TryGetValue(coord, out int u)) {
                        int orig = newToOld[u];
                        if (orig >= 0 && orig < oldCount) oldNodeTouched[orig] = true;
                        if (closed) AddSplitNeighborsOfCoord(coord, next.walkComponent[u]);
                    }
                }
                if (staffDoorThresholds != null) {
                    foreach (var kv in staffDoorThresholds) {
                        if (next.staffDoorThresholds == null || !next.staffDoorThresholds.ContainsKey(kv.Key)) {
                            TouchDoorCoord(kv.Key.A, closed: false);
                            TouchDoorCoord(kv.Key.B, closed: false);
                            connectivityIncreased = true;
                        }
                    }
                }
                if (next.staffDoorThresholds != null) {
                    foreach (var kv in next.staffDoorThresholds) {
                        if (staffDoorThresholds == null || !staffDoorThresholds.ContainsKey(kv.Key)) {
                            TouchDoorCoord(kv.Key.A, closed: true);
                            TouchDoorCoord(kv.Key.B, closed: true);
                        }
                    }
                }
                if (glassCurtainSeams != null) {
                    foreach (var seam in glassCurtainSeams) {
                        if (next.glassCurtainSeams == null || !next.glassCurtainSeams.Contains(seam)) {
                            TouchDoorCoord(seam.A, closed: false);
                            TouchDoorCoord(seam.B, closed: false);
                            connectivityIncreased = true;
                        }
                    }
                }
                if (next.glassCurtainSeams != null) {
                    foreach (var seam in next.glassCurtainSeams) {
                        if (glassCurtainSeams == null || !glassCurtainSeams.Contains(seam)) {
                            TouchDoorCoord(seam.A, closed: true);
                            TouchDoorCoord(seam.B, closed: true);
                        }
                    }
                }
            }
            if (rampWallsChanged && changedRampBuckets.Count > 0) {
                for (int u = 0; u < currentCount; u++) {
                    int bx = ((int)(next.nodeX[u] - 0.5)) >> RampBucketShift;
                    int by = ((int)(next.nodeY[u] - 0.5)) >> RampBucketShift;
                    if (changedRampBuckets.Contains(PackBucket2(bx, by))) {
                        planarDirtySeeds.Add(next.nodeCoord[u]);
                        int orig = newToOld[u];
                        if (orig >= 0 && orig < oldCount) {
                            oldNodeTouched[orig] = true;
                            AddSplitNeighborsOfCoord(next.nodeCoord[u], next.walkComponent[u]);
                        }
                    }
                }
            }

            // 5. Expand planarDirtySeeds by 1 Chebyshev ring on the same Z2 (plus +/-2, plan box, and old planar
            //    neighbors when plan geometry is present near the seed) to get exact nodes whose planar edges may change:
            var rebuildNodes = new List<int>(planarDirtySeeds.Count * 9);
            var rebuildNodeSet = new HashSet<int>();
            foreach (long seed in planarDirtySeeds) {
                Unpack3Half(seed, out int sx, out int sy, out int sz2);
                bool seedNearPlan = false;
                int szInt = 0;
                if (hasAnyPlanIndex && (sz2 & 1) == 0) {
                    szInt = sz2 / 2;
                    seedNearPlan =
                        (planIndex != null && (planIndex.HasPlanAt(sx, sy, szInt) || planIndex.HasPlanNear(sx, sy, szInt))) ||
                        (next.planIndex != null && (next.planIndex.HasPlanAt(sx, sy, szInt) || next.planIndex.HasPlanNear(sx, sy, szInt)));
                }
                int r = seedNearPlan ? 2 : 1;
                for (int dx = -r; dx <= r; dx++) {
                    for (int dy = -r; dy <= r; dy++) {
                        long nk = Pack3Half(sx + dx, sy + dy, sz2);
                        if (next.nodeShards[ShardOf(nk)].TryGetValue(nk, out int u)) {
                            if (rebuildNodeSet.Add(u)) rebuildNodes.Add(u);
                        }
                    }
                }
                if (seedNearPlan) {
                    if (next.planIndex != null) {
                        next.planIndex.EntriesInBox(sx - 2.5, sy - 2.5, sx + 3.5, sy + 3.5, szInt, planBoxScratch);
                        for (int e = 0; e < planBoxScratch.Count; e++) {
                            long ek = planBoxScratch[e].Key;
                            if (next.nodeShards[ShardOf(ek)].TryGetValue(ek, out int u) && rebuildNodeSet.Add(u)) rebuildNodes.Add(u);
                        }
                    }
                    if (nodeShards[ShardOf(seed)].TryGetValue(seed, out int oldSeedSlot)) {
                        int pDeg = planarDegree[oldSeedSlot];
                        var outs = adjTo[oldSeedSlot];
                        for (int e = 0; e < pDeg; e++) {
                            int oldNb = outs[e];
                            if ((uint)oldNb < (uint)oldCount) {
                                int mapped = oldToNew[oldNb];
                                if (mapped >= 0 && mapped < currentCount && rebuildNodeSet.Add(mapped)) rebuildNodes.Add(mapped);
                            }
                        }
                    }
                }
            }

            // Record pre-rebuild walk degrees so if a gate-mode or ramp-wall removed a walk edge without removing a node, we detect splits:
            var scratchTo = new List<int>(12);
            var scratchCost = new List<double>(12);
            var scratchKind = new List<int>(12);
            var scratchSrv = new List<int>(12);

            for (int i = 0; i < rebuildNodes.Count; i++) {
                int u = rebuildNodes[i];
                byte oldDeg = next.planarDegree[u];
                next.BuildPlanarEdgesForNode(u, scratchTo, scratchCost, scratchKind, scratchSrv);
                byte newDeg = (byte)scratchTo.Count;
                if (newDeg > oldDeg) {
                    connectivityIncreased = true;
                } else if (newDeg < oldDeg || ((options.ZoneBarriers || next.passageLanes.Count > 0 || passageLanes.Count > 0) && oldDeg > 0)) {
                    if (!splitSeedsByComp.TryGetValue(next.walkComponent[u], out var sset)) {
                        splitSeedsByComp[next.walkComponent[u]] = sset = new HashSet<long>();
                    }
                    sset.Add(next.nodeCoord[u]);
                    Unpack3Half(next.nodeCoord[u], out int ux, out int uy, out int uz2);
                    for (int dx = -1; dx <= 1; dx++) {
                        for (int dy = -1; dy <= 1; dy++) {
                            if (dx != 0 || dy != 0) sset.Add(Pack3Half(ux + dx, uy + dy, uz2));
                        }
                    }
                    if (hasAnyPlanIndex) {
                        int origU = newToOld[u];
                        if (origU >= 0 && origU < oldCount) {
                            int origPDeg = planarDegree[origU];
                            var origOuts = adjTo[origU];
                            for (int e = 0; e < origPDeg; e++) {
                                int oldNb = origOuts[e];
                                if ((uint)oldNb < (uint)oldCount) sset.Add(nodeCoord[oldNb]);
                            }
                        }
                    }
                }
                next.planarDegree[u] = newDeg;
                next.adjTo[u] = newDeg == 0 ? Array.Empty<int>() : scratchTo.ToArray();
                next.adjCost[u] = newDeg == 0 ? Array.Empty<double>() : scratchCost.ToArray();
                next.adjKind[u] = newDeg == 0 ? Array.Empty<int>() : scratchKind.ToArray();
                next.adjServer[u] = newDeg == 0 ? Array.Empty<int>() : scratchSrv.ToArray();
            }

            // Mark oldNodeTouched for nodes whose actual walk/planar neighborhood changed (excluding pure movedCoord relabeling):
            foreach (long dc in candidateSet) {
                Unpack3Half(dc, out int cx, out int cy, out int cz2);
                bool nearPlan = hasAnyPlanIndex && (cz2 & 1) == 0 &&
                    ((planIndex != null && (planIndex.HasPlanAt(cx, cy, cz2 / 2) || planIndex.HasPlanNear(cx, cy, cz2 / 2))) ||
                     (next.planIndex != null && (next.planIndex.HasPlanAt(cx, cy, cz2 / 2) || next.planIndex.HasPlanNear(cx, cy, cz2 / 2))));
                int r = nearPlan ? 2 : 1;
                for (int dx = -r; dx <= r; dx++) {
                    for (int dy = -r; dy <= r; dy++) {
                        long nk = Pack3Half(cx + dx, cy + dy, cz2);
                        if (next.nodeShards[ShardOf(nk)].TryGetValue(nk, out int u)) {
                            int orig = newToOld[u];
                            if (orig >= 0 && orig < oldCount) oldNodeTouched[orig] = true;
                        }
                    }
                }
                if (nearPlan) {
                    if (next.planIndex != null) {
                        next.planIndex.EntriesInBox(cx - 2.5, cy - 2.5, cx + 3.5, cy + 3.5, cz2 / 2, planBoxScratch);
                        for (int e = 0; e < planBoxScratch.Count; e++) {
                            long ek = planBoxScratch[e].Key;
                            if (next.nodeShards[ShardOf(ek)].TryGetValue(ek, out int u)) {
                                int orig = newToOld[u];
                                if (orig >= 0 && orig < oldCount) oldNodeTouched[orig] = true;
                            }
                        }
                    }
                    if (nodeShards[ShardOf(dc)].TryGetValue(dc, out int oldDcSlot)) {
                        int pDeg = planarDegree[oldDcSlot];
                        var outs = adjTo[oldDcSlot];
                        for (int e = 0; e < pDeg; e++) {
                            int oldNb = outs[e];
                            if ((uint)oldNb < (uint)oldCount) oldNodeTouched[oldNb] = true;
                        }
                    }
                }
            }

            // Strip stale vertical suffix from surviving previous vertical origins before CreateGraphInstance re-appends active vertical links:
            foreach (int oldVNode in nodesWithVerticalOut) {
                if (oldVNode < 0 || oldVNode >= oldCount) continue;
                int curSlot = oldToNew[oldVNode];
                if (curSlot < 0 || curSlot >= currentCount) continue;
                int pDeg = next.planarDegree[curSlot];
                if (next.adjTo[curSlot].Length > pDeg) {
                    if (pDeg == 0) {
                        next.adjTo[curSlot] = Array.Empty<int>();
                        next.adjCost[curSlot] = Array.Empty<double>();
                        next.adjKind[curSlot] = Array.Empty<int>();
                        next.adjServer[curSlot] = Array.Empty<int>();
                    } else {
                        var tTo = new int[pDeg]; Array.Copy(next.adjTo[curSlot], tTo, pDeg); next.adjTo[curSlot] = tTo;
                        var tCost = new double[pDeg]; Array.Copy(next.adjCost[curSlot], tCost, pDeg); next.adjCost[curSlot] = tCost;
                        var tKind = new int[pDeg]; Array.Copy(next.adjKind[curSlot], tKind, pDeg); next.adjKind[curSlot] = tKind;
                        var tSrv = new int[pDeg]; Array.Copy(next.adjServer[curSlot], tSrv, pDeg); next.adjServer[curSlot] = tSrv;
                    }
                }
            }

            // 6. Create WalkGraph instance (populates Servers, Exits, Platforms, and appends Vertical edges):
            next.nodesWithVerticalOut = new HashSet<int>();
            var nextGraph = next.CreateGraphInstance();

            // Mark oldNodeTouched ONLY on vertical origins whose outgoing vertical edges actually changed,
            // and record exact vertical changes for incremental sparse topology updates:
            List<int> vertChangedNew = null;
            List<int> vertRemovedOld = null;
            var oldServers = Graph?.Servers;
            var newServers = nextGraph.Servers;
            foreach (int oldVNode in nodesWithVerticalOut) {
                if (oldVNode < 0 || oldVNode >= oldCount) continue;
                int curSlot = oldToNew[oldVNode];
                if (curSlot < 0 || curSlot >= currentCount) {
                    oldNodeTouched[oldVNode] = true;
                    (vertRemovedOld ??= new List<int>()).Add(oldVNode);
                    continue;
                }
                if (!next.nodesWithVerticalOut.Contains(curSlot)) {
                    oldNodeTouched[oldVNode] = true;
                    (vertChangedNew ??= new List<int>()).Add(curSlot);
                    continue;
                }
                int oldPDeg = planarDegree[oldVNode];
                int newPDeg = next.planarDegree[curSlot];
                int oldVCount = adjTo[oldVNode].Length - oldPDeg;
                int newVCount = next.adjTo[curSlot].Length - newPDeg;
                bool changed = oldVCount != newVCount;
                if (!changed) {
                    for (int k = 0; k < oldVCount; k++) {
                        int oldTarget = adjTo[oldVNode][oldPDeg + k];
                        int newTarget = next.adjTo[curSlot][newPDeg + k];
                        int mappedTarget = (oldTarget >= 0 && oldTarget < oldCount) ? oldToNew[oldTarget] : -1;
                        if (mappedTarget != newTarget ||
                            adjKind[oldVNode][oldPDeg + k] != next.adjKind[curSlot][newPDeg + k] ||
                            Math.Abs(adjCost[oldVNode][oldPDeg + k] - next.adjCost[curSlot][newPDeg + k]) > 1e-9) {
                            changed = true;
                            break;
                        }
                        int oldSv = adjServer[oldVNode][oldPDeg + k];
                        int newSv = next.adjServer[curSlot][newPDeg + k];
                        string oldKind = oldServers != null && (uint)oldSv < (uint)oldServers.Count ? oldServers[oldSv].Kind : null;
                        string newKind = newServers != null && (uint)newSv < (uint)newServers.Count ? newServers[newSv].Kind : null;
                        int oldFlights = oldServers != null && (uint)oldSv < (uint)oldServers.Count ? oldServers[oldSv].StairFlights : 0;
                        int newFlights = newServers != null && (uint)newSv < (uint)newServers.Count ? newServers[newSv].StairFlights : 0;
                        if (!string.Equals(oldKind, newKind, StringComparison.Ordinal) || oldFlights != newFlights) {
                            changed = true;
                            break;
                        }
                    }
                }
                if (changed) {
                    oldNodeTouched[oldVNode] = true;
                    (vertChangedNew ??= new List<int>()).Add(curSlot);
                }
            }
            foreach (int newVSlot in next.nodesWithVerticalOut) {
                if (newVSlot < 0 || newVSlot >= currentCount) continue;
                int orig = newToOld[newVSlot];
                if (orig < 0 || orig >= oldCount || !nodesWithVerticalOut.Contains(orig)) {
                    if (orig >= 0 && orig < oldCount) {
                        oldNodeTouched[orig] = true;
                        connectivityIncreased = true;
                    }
                    (vertChangedNew ??= new List<int>()).Add(newVSlot);
                }
            }

            // 7. Repair WalkComponents (merges for new walk edges, lockstep interleaved BFS for splits):
            next.RepairWalkComponents(rebuildNodes, splitSeedsByComp, ref connectivityIncreased);
            next.PopulateGraphReachability(nextGraph);
            next.Graph = nextGraph;

            var graphDelta = new StationWalkGraphDelta {
                OldToNewNode = oldToNew,
                OldNodeTouched = oldNodeTouched,
                OldNodeCount = oldCount,
                NewNodeCount = currentCount,
                RebuiltNodeCount = toRemoveCoords.Count + toAddNodes.Count + toUpdateAttrs.Count,
                RebuiltEdgeNodeCount = rebuildNodes.Count,
                AnyRoadAdded = anyRoadAdded,
                ConnectivityIncreased = connectivityIncreased,
                ModulesChanged = delta.HasModuleChanges,
                HasIncrementalLists = true,
                AddedNewNodeStart = addedNewNodeStart,
                AddedNewNodeCount = toAddNodes.Count,
                RemovedOldNodes = removedOldList != null && removedOldList.Count > 0 ? removedOldList.ToArray() : Array.Empty<int>(),
                MovedNodes = movedNodesArr,
                RebuiltNewNodes = rebuildNodes.Count > 0 ? rebuildNodes.ToArray() : Array.Empty<int>(),
                VerticalChangedNewNodes = vertChangedNew != null && vertChangedNew.Count > 0 ? vertChangedNew.ToArray() : Array.Empty<int>(),
                VerticalRemovedOldNodes = vertRemovedOld != null && vertRemovedOld.Count > 0 ? vertRemovedOld.ToArray() : Array.Empty<int>(),
            };
            return new StagedResult(next, nextGraph, graphDelta);
        }

        // ----------------------------------------------------- graph & edge helpers

        StationWalkGraph CreateGraphInstance() {
            var graph = new StationWalkGraph {
                NodeCount = nodeCount,
                NodeKey = nodeKey,
                NodeX = nodeX,
                NodeY = nodeY,
                NodeZ = nodeZ,
                NodeSpeed = nodeSpeed,
                ZoneBarriers = options.ZoneBarriers,
                NodeZone = nodeZone,
                NodeShards = nodeShards,
                PlanNodeIndex = planIndex,
                PlanNodeByKey = null,
                StationArea = stationArea,
                MinX = nodeXCounter.IsEmpty ? 0 : nodeXCounter.Min,
                MaxX = nodeXCounter.IsEmpty ? 0 : nodeXCounter.Max,
                MinY = nodeYCounter.IsEmpty ? 0 : nodeYCounter.Min,
                MaxY = nodeYCounter.IsEmpty ? 0 : nodeYCounter.Max,
                LevelsZ = levelZCounter.ValuesArray,
                Unported = cachedUnported ?? Array.Empty<string>(),
            };

            foreach (var (coord, lane) in passageLanes) {
                if (lane.FareMode.HasValue) continue;
                Unpack3(coord, out int x, out int y, out int z);
                if (TryGetNode(x, y, z, out int node))
                    graph.ScreeningDirections[node] = StationWalkGraphBuilder.DetectorForward(lane.Rotation);
            }
            if (staffDoorThresholds != null && staffDoorThresholds.Count > 0) {
                foreach (var kv in staffDoorThresholds) {
                    long pkA = kv.Key.A;
                    long pkB = kv.Key.B;
                    if (!nodeShards[ShardOf(pkA)].TryGetValue(pkA, out int fromNode) ||
                        !nodeShards[ShardOf(pkB)].TryGetValue(pkB, out int toNode)) continue;
                    if (fixtureAccess != null) {
                        if (fixtureAccess.TryGetValue(pkA, out long fa) && fa != pkB) continue;
                        if (fixtureAccess.TryGetValue(pkB, out long fb) && fb != pkA) continue;
                    }
                    Unpack3Half(pkA, out int ax, out int ay, out int az2);
                    double z = az2 * 0.5;
                    double wdx = nodeX[toNode] - nodeX[fromNode];
                    double wdy = nodeY[toNode] - nodeY[fromNode];
                    bool fromScreen = passageLanes.TryGetValue(pkA, out var fromLane) && !fromLane.FareMode.HasValue;
                    bool toScreen = passageLanes.TryGetValue(pkB, out var toLane) && !toLane.FareMode.HasValue;
                    if ((fromScreen && !StationWalkGraphBuilder.AlongDetectorDirection(fromLane.ExactRotation, wdx, wdy)) ||
                        (toScreen && !StationWalkGraphBuilder.AlongDetectorDirection(toLane.ExactRotation, wdx, wdy))) continue;
                    if ((fromLane.FareMode.HasValue && !StationWalkGraphBuilder.AlongGateDirection(fromLane.ExactRotation, fromLane.FareMode.Value, wdx, wdy)) ||
                        (toLane.FareMode.HasValue && !StationWalkGraphBuilder.AlongGateDirection(toLane.ExactRotation, toLane.FareMode.Value, wdx, wdy))) continue;
                    if (!StationWalkGraphBuilder.GateStepAllowed(fromLane.FareMode.HasValue, fromLane.FareMode.GetValueOrDefault(),
                            toLane.FareMode.HasValue, toLane.FareMode.GetValueOrDefault(),
                            nodeZone[fromNode], nodeZone[toNode], options.ZoneBarriers)) continue;
                    if (CrossesRampWall(nodeX[fromNode], nodeY[fromNode], nodeX[toNode], nodeY[toNode], z)) continue;
                    if (blockedLandingSeams != null && blockedLandingSeams.Contains((pkA, pkB))) continue;
                    if (!graph.StaffDoorLinks.TryGetValue(fromNode, out var links)) {
                        links = new List<StationStaffDoorLink>(2);
                        graph.StaffDoorLinks[fromNode] = links;
                    }
                    links.Add(new StationStaffDoorLink(toNode, kv.Value));
                }
            }

            // Populate Adj slices directly without allocating duplicate 150k-element List wrappers:
            graph.AdjTo = new ArraySegment<int[]>(adjTo, 0, nodeCount);
            graph.AdjCost = new ArraySegment<double[]>(adjCost, 0, nodeCount);
            graph.AdjKind = new ArraySegment<int[]>(adjKind, 0, nodeCount);
            graph.AdjServer = new ArraySegment<int[]>(adjServer, 0, nodeCount);
            graph.AdjToRaw = adjTo;
            graph.AdjCostRaw = adjCost;
            graph.AdjKindRaw = adjKind;
            graph.AdjServerRaw = adjServer;

            // Vertical links, gates, exits, and platform edges in exact document order:
            Dictionary<int, List<(int To, double Cost, int Kind, int Server)>> verticalOut = null;
            void AddVertEdge(int from, int to, double cost, WalkEdgeKind kind, int srv) {
                if (verticalOut == null) verticalOut = new Dictionary<int, List<(int, double, int, int)>>();
                if (!verticalOut.TryGetValue(from, out var list)) {
                    verticalOut[from] = list = new List<(int, double, int, int)>(2);
                }
                list.Add((to, cost, (int)kind, srv));
                nodesWithVerticalOut.Add(from);
            }

            for (int i = 0; i < serverModules.Count; i++) {
                var module = serverModules[i];
                switch (module.Type) {
                    case "exit": {
                        int node = -1;
                        if (module.HeadHouse) {
                            StationWalkGraphBuilder.ExitDoorCell(module, out int dx, out int dy, out int dz);
                            if (TryGetNode(dx, dy, dz, out int doorNode)) node = doorNode;
                        }
                        if (node < 0 && TryGetNode(module.X, module.Y, module.Z, out int baseNode)) node = baseNode;
                        if (node >= 0) {
                            graph.Exits.Add(new StationExitFact {
                                Id = module.Id,
                                Name = module.Name,
                                Node = node,
                                Closed = module.ExitClosed,
                                HasInRate = module.HasExitInRate,
                                InRate = module.ExitInRate,
                            });
                        }
                        break;
                    }
                    case "gate": {
                        if (!module.GateHasLane) break;
                        if (!TryGetNode(module.X, module.Y, module.Z, out int node)) break;
                        int id = AddServer(graph, new StationServerFact {
                            Kind = "gate",
                            Label = module.GateDir == 0 ? "fare_gate" : module.GateDir > 0 ? "entry_gate" : "exit_gate",
                            Rate = StationWalkGraphBuilder.GateRate,
                            Node = node,
                            ExitNode = -1,
                            Batch = 1,
                            GateMode = module.GateDir,
                            GateRotation = module.Rot,
                            GateExactRotation = module.EffectiveRotation,
                        });
                        graph.ServerForNode[node] = id;
                        break;
                    }
                    case "escalator":
                    case "walkway": {
                        if (!module.HasEndpoints) break;
                        StationBlockAxis.OrientedModuleCell(module.X, module.Y, module.Axis, module.FromX, module.FromY, module.FromZ, out int fx, out int fy);
                        StationBlockAxis.OrientedModuleCell(module.X, module.Y, module.Axis, module.ToX, module.ToY, module.ToZ, out int tx, out int ty);
                        if (!TryGetNode(fx, fy, module.FromZ, out int a)) break;
                        if (!TryGetNode(tx, ty, module.ToZ, out int b)) break;
                        bool walkway = module.Type == "walkway";
                        double horizontal = Math.Sqrt(Pow2(nodeX[a] - nodeX[b]) + Pow2(nodeY[a] - nodeY[b]));
                        double vertical = Math.Abs(nodeZ[a] - nodeZ[b]);
                        double distance = Math.Sqrt(horizontal * horizontal + vertical * vertical);
                        double ride = (module.RidePath?.Length ?? distance) / (walkway ? StationWalkGraphBuilder.WalkwaySpeed : StationWalkGraphBuilder.EscalatorSpeed);
                        int id = AddServer(graph, new StationServerFact {
                            Kind = walkway ? "walkway" : "escalator",
                            Label = walkway ? "walkway" : module.Dir == "down" ? "down_escalator" : "up_escalator",
                            Rate = (walkway ? StationWalkGraphBuilder.WalkwayRate : StationWalkGraphBuilder.EscalatorRate) * StationWalkGraphBuilder.EffectiveRideWidth(module),
                            Node = a,
                            ExitNode = b,
                            Ride = ride,
                            RidePath = module.RidePath,
                            RideColumns = module.RideColumns,
                            Batch = 1,
                            Cycle = 0,
                        });
                        AddVertEdge(a, b, ride, walkway ? WalkEdgeKind.Walkway : WalkEdgeKind.Escalator, id);
                        break;
                    }
                    case "stair": {
                        if (!module.HasEndpoints) break;
                        double width = StationWalkGraphBuilder.EffectiveRideWidth(module);
                        int cols = Math.Max(1, Math.Min(3, module.RideColumns > 0
                            ? module.RideColumns
                            : (width >= 2.5 ? 3 : width >= 1.3 ? 2 : 1)));
                        if (!module.Block && module.StairFlightFacts != null && module.StairFlightFacts.Length >= 2) {
                            for (int fi = 0; fi < module.StairFlightFacts.Length; fi++) {
                                var f = module.StairFlightFacts[fi];
                                StationBlockAxis.OrientedModuleCell(module.X, module.Y, module.Axis, f.FromX, f.FromY, f.FromZ2 >> 1, out int ffx, out int ffy);
                                StationBlockAxis.OrientedModuleCell(module.X, module.Y, module.Axis, f.ToX, f.ToY, f.ToZ2 >> 1, out int ftx, out int fty);
                                if (!TryGetNodeHalf(ffx, ffy, f.FromZ2, out int fa)) continue;
                                if (!TryGetNodeHalf(ftx, fty, f.ToZ2, out int fb)) continue;
                                double fh = Math.Sqrt(Pow2(nodeX[fa] - nodeX[fb]) + Pow2(nodeY[fa] - nodeY[fb]));
                                double fv = Math.Abs(nodeZ[fa] - nodeZ[fb]);
                                double fride = (f.RidePath?.Length ?? Math.Sqrt(fh * fh + fv * fv)) / StationWalkGraphBuilder.StairSpeed;
                                bool fdown = nodeZ[fa] > nodeZ[fb];
                                int fDownId = AddServer(graph, new StationServerFact {
                                    Kind = "stair", Label = "stairs",
                                    Rate = (fdown ? StationWalkGraphBuilder.StairRateDown : StationWalkGraphBuilder.StairRateUp) * width,
                                    Node = fa, ExitNode = fb, Ride = fride, RidePath = f.RidePath, RideColumns = cols,
                                    StairFlights = 1,
                                });
                                AddVertEdge(fa, fb, fride, WalkEdgeKind.Stair, fDownId);
                                int fUpId = AddServer(graph, new StationServerFact {
                                    Kind = "stair", Label = "stairs",
                                    Rate = (fdown ? StationWalkGraphBuilder.StairRateUp : StationWalkGraphBuilder.StairRateDown) * width,
                                    Node = fb, ExitNode = fa, Ride = fride, RidePath = f.RidePath, RideReverse = true, RideColumns = cols,
                                    StairFlights = 1,
                                });
                                AddVertEdge(fb, fa, fride, WalkEdgeKind.Stair, fUpId);
                            }
                            break;
                        }
                        StationBlockAxis.OrientedModuleCell(module.X, module.Y, module.Axis, module.FromX, module.FromY, module.FromZ, out int sfx, out int sfy);
                        StationBlockAxis.OrientedModuleCell(module.X, module.Y, module.Axis, module.ToX, module.ToY, module.ToZ, out int stx, out int sty);
                        if (!TryGetNode(sfx, sfy, module.FromZ, out int a)) break;
                        if (!TryGetNode(stx, sty, module.ToZ, out int b)) break;
                        double horizontal = Math.Sqrt(Pow2(nodeX[a] - nodeX[b]) + Pow2(nodeY[a] - nodeY[b]));
                        double vertical = Math.Abs(nodeZ[a] - nodeZ[b]);
                        double ride = (module.RidePath?.Length ?? Math.Sqrt(horizontal * horizontal + vertical * vertical)) / StationWalkGraphBuilder.StairSpeed;
                        bool down = nodeZ[a] > nodeZ[b];
                        int stairFlights = Math.Max(1, module.StairFlights);
                        int downId = AddServer(graph, new StationServerFact {
                            Kind = "stair", Label = "stairs",
                            Rate = (down ? StationWalkGraphBuilder.StairRateDown : StationWalkGraphBuilder.StairRateUp) * width,
                            Node = a, ExitNode = b, Ride = ride, RidePath = module.RidePath, RideColumns = cols,
                            StairFlights = stairFlights,
                        });
                        AddVertEdge(a, b, ride, WalkEdgeKind.Stair, downId);
                        int upId = AddServer(graph, new StationServerFact {
                            Kind = "stair", Label = "stairs",
                            Rate = (down ? StationWalkGraphBuilder.StairRateUp : StationWalkGraphBuilder.StairRateDown) * width,
                            Node = b, ExitNode = a, Ride = ride, RidePath = module.RidePath, RideReverse = true, RideColumns = cols,
                            StairFlights = stairFlights,
                        });
                        AddVertEdge(b, a, ride, WalkEdgeKind.Stair, upId);
                        break;
                    }
                }
            }

            // Activity stops and their serialized servers, in exact document order:
            StationActivityStops.PopulateGraphStops(
                graph,
                serverModules,
                (sx, sy, sz) => TryGetNode(sx, sy, sz, out int sn) ? sn : -1,
                srv => AddServer(graph, srv));

            // Platform edges (second pass in exact document order, matching StationWalkGraphBuilder.Build):
            var edgeTileScratch = new List<AxisGridTile>();
            for (int i = 0; i < serverModules.Count; i++) {
                var module = serverModules[i];
                if (module.Type != "platform-edge") continue;
                var doors = new List<int>();
                var cellsOnRun = new List<int>();
                int runLength = Math.Max(1, module.Width);
                double edgeRot = module.EffectiveRotation;
                if (!StationBlockAxis.IsInteger(edgeRot)) {
                    StationBlockAxis.EdgeCells(module.X, module.Y, module.Z, runLength, edgeRot, module.RailOffsetX, module.RailOffsetY,
                        string.Equals(module.Side, "left", StringComparison.Ordinal), edgeTileScratch);
                    for (int r = 0; r < edgeTileScratch.Count; r++) {
                        if (!TryGetNode(edgeTileScratch[r].X, edgeTileScratch[r].Y, module.Z, out int node)) continue;
                        cellsOnRun.Add(node);
                        int id = AddServer(graph, new StationServerFact {
                            Kind = "door", Label = "platform_doors", Node = node, ExitNode = -1, Rate = 0, Batch = 1,
                        });
                        doors.Add(id);
                    }
                } else {
                    for (int r = 0; r < runLength; r++) {
                        int dx = 0, dy = 0;
                        switch (((module.Rot % 4) + 4) % 4) {
                            case 1: dy = r; break;
                            case 2: dx = -r; break;
                            case 3: dy = -r; break;
                            default: dx = r; break;
                        }
                        int x = module.X + dx, y = module.Y + dy;
                        if (!TryGetNode(x, y, module.Z, out int node)) continue;
                        cellsOnRun.Add(node);
                        int id = AddServer(graph, new StationServerFact {
                            Kind = "door", Label = "platform_doors", Node = node, ExitNode = -1, Rate = 0, Batch = 1,
                        });
                        doors.Add(id);
                    }
                }
                graph.Platforms.Add(new StationPlatformFact {
                    Id = module.Id, Name = module.LineId, Line = module.LineId, Dir = module.Dir, Side = module.Side,
                    Doors = doors.ToArray(), Cells = cellsOnRun.ToArray(),
                });
            }

            // Append vertical outgoing edges onto planar base edges for the ~100-300 vertical origin nodes:
            if (verticalOut != null) {
                foreach (var kv in verticalOut) {
                    int u = kv.Key;
                    var vList = kv.Value;
                    int pDeg = planarDegree[u];
                    int total = pDeg + vList.Count;
                    var newTo = new int[total];
                    var newCost = new double[total];
                    var newKind = new int[total];
                    var newSrv = new int[total];
                    if (pDeg > 0) {
                        Array.Copy(adjTo[u], newTo, pDeg);
                        Array.Copy(adjCost[u], newCost, pDeg);
                        Array.Copy(adjKind[u], newKind, pDeg);
                        Array.Copy(adjServer[u], newSrv, pDeg);
                    }
                    for (int k = 0; k < vList.Count; k++) {
                        var ve = vList[k];
                        newTo[pDeg + k] = ve.To;
                        newCost[pDeg + k] = ve.Cost;
                        newKind[pDeg + k] = ve.Kind;
                        newSrv[pDeg + k] = ve.Server;
                    }
                    adjTo[u] = newTo;
                    adjCost[u] = newCost;
                    adjKind[u] = newKind;
                    adjServer[u] = newSrv;
                    graph.AdjTo[u] = newTo;
                    graph.AdjCost[u] = newCost;
                    graph.AdjKind[u] = newKind;
                    graph.AdjServer[u] = newSrv;
                }
            }

            return graph;
        }

        bool TryGetStoredCell(long pk, out StoredCell cell) =>
            authoredShards[ShardOf(pk)].TryGetValue(pk, out cell);

        PlanPoint[][] NodeWorldPolys(int idx) {
            long pk = nodeCoord[idx];
            if (TryGetStoredCell(pk, out var sc) && sc.Plan != null && sc.Plan.Length >= 6) {
                return StationBlockPlans.CellWorldPolygons(sc.X, sc.Y, sc.Plan, sc.Patches);
            }
            Unpack3Half(pk, out int nx, out int ny, out _);
            return new[] { StationBlockPlans.AbsolutePolygon(nx, ny, StationBlockPlans.UnitSquare) };
        }

        bool CanWalkDirect(int i, int j, double z) {
            long pkI = nodeCoord[i], pkJ = nodeCoord[j];
            if (fixtureAccess != null) {
                if (fixtureAccess.TryGetValue(pkI, out long fixFrontI) && fixFrontI != pkJ) return false;
                if (fixtureAccess.TryGetValue(pkJ, out long fixFrontJ) && fixFrontJ != pkI) return false;
            }
            double wdx = nodeX[j] - nodeX[i], wdy = nodeY[j] - nodeY[i];
            if (wdx * wdx + wdy * wdy < 1e-8) return false;
            bool fromScreening = passageLanes.TryGetValue(pkI, out var fromLane) && !fromLane.FareMode.HasValue;
            bool toScreening = passageLanes.TryGetValue(pkJ, out var toLane) && !toLane.FareMode.HasValue;
            if ((fromScreening && !StationWalkGraphBuilder.AlongDetectorDirection(fromLane.ExactRotation, wdx, wdy)) ||
                (toScreening && !StationWalkGraphBuilder.AlongDetectorDirection(toLane.ExactRotation, wdx, wdy))) return false;
            if ((fromLane.FareMode.HasValue && !StationWalkGraphBuilder.AlongGateDirection(fromLane.ExactRotation, fromLane.FareMode.Value, wdx, wdy)) ||
                (toLane.FareMode.HasValue && !StationWalkGraphBuilder.AlongGateDirection(toLane.ExactRotation, toLane.FareMode.Value, wdx, wdy))) return false;
            if (!StationWalkGraphBuilder.GateStepAllowed(fromLane.FareMode.HasValue, fromLane.FareMode.GetValueOrDefault(),
                    toLane.FareMode.HasValue, toLane.FareMode.GetValueOrDefault(), nodeZone[i], nodeZone[j], options.ZoneBarriers)) return false;
            if (CrossesRampWall(nodeX[i], nodeY[i], nodeX[j], nodeY[j], z)) return false;
            if (blockedLandingSeams != null && blockedLandingSeams.Contains((pkI, pkJ))) return false;
            if (glassCurtainSeams != null && glassCurtainSeams.Contains((pkI, pkJ))) return false;
            if (staffDoorThresholds != null && staffDoorThresholds.ContainsKey((pkI, pkJ))) return false;
            return true;
        }

        void BuildPlanarEdgesForNode(int i, List<int> to, List<double> cost, List<int> kind, List<int> server) {
            to.Clear(); cost.Clear(); kind.Clear(); server.Clear();
            Unpack3Half(nodeCoord[i], out int x, out int y, out int z2);
            double z = z2 * 0.5;
            double speedI = nodeSpeed[i];
            int zoneI = nodeZone[i];
            long pkI = nodeCoord[i];
            long fixFrontI = 0;
            bool hasFixI = fixtureAccess != null && fixtureAccess.TryGetValue(pkI, out fixFrontI);

            if (planIndex != null && (z2 & 1) == 0) {
                int zInt = z2 / 2;
                bool ciHasPlan = TryGetStoredCell(pkI, out var cellI) && cellI.Plan != null && cellI.Plan.Length >= 6;
                if (ciHasPlan || planIndex.HasPlanNear(x, y, zInt)) {
                    var polysI = NodeWorldPolys(i);
                    double bx0 = double.PositiveInfinity, by0 = double.PositiveInfinity;
                    double bx1 = double.NegativeInfinity, by1 = double.NegativeInfinity;
                    for (int p = 0; p < polysI.Length; p++) {
                        var poly = polysI[p];
                        for (int k = 0; k < poly.Length; k++) {
                            double px = poly[k].X, py = poly[k].Y;
                            if (px < bx0) bx0 = px;
                            if (px > bx1) bx1 = px;
                            if (py < by0) by0 = py;
                            if (py > by1) by1 = py;
                        }
                    }
                    if (!double.IsFinite(bx0)) return;
                    var boxEntries = new List<SimPlanEntry>(16);
                    var candidates = new HashSet<int>();
                    planIndex.EntriesInBox(bx0 - 0.1, by0 - 0.1, bx1 + 0.1, by1 + 0.1, zInt, boxEntries);
                    for (int e = 0; e < boxEntries.Count; e++) {
                        long ek = boxEntries[e].Key;
                        if (nodeShards[ShardOf(ek)].TryGetValue(ek, out int j) && j != i) candidates.Add(j);
                    }
                    if (ciHasPlan) {
                        for (int gx = (int)Math.Floor(bx0) - 1; gx <= (int)Math.Floor(bx1) + 1; gx++) {
                            for (int gy = (int)Math.Floor(by0) - 1; gy <= (int)Math.Floor(by1) + 1; gy++) {
                                if (TryGetNode(gx, gy, zInt, out int j) && j != i && !planIndex.HasPlanAt(gx, gy, zInt)) {
                                    candidates.Add(j);
                                }
                            }
                        }
                    } else {
                        for (int c = 0; c < 4; c++) {
                            int nx = x + Cardinal[c].dx, ny = y + Cardinal[c].dy;
                            if (TryGetNode(nx, ny, zInt, out int j) && !planIndex.HasPlanAt(nx, ny, zInt)) {
                                candidates.Add(j);
                            }
                        }
                    }
                    var addedDirect = new HashSet<int>();
                    bool fromScreenI = passageLanes.TryGetValue(pkI, out var laneI) && !laneI.FareMode.HasValue;
                    bool fromPsdI = psdEdgeCounts != null && psdEdgeCounts.ContainsKey(pkI);
                    foreach (int j in candidates) {
                        long pkJ = nodeCoord[j];
                        bool cjHasPlan = planIndex.HasPlanAt(
                            (int)((pkJ >> 42) & 0x1FFFFFL) - 1048576,
                            (int)((pkJ >> 21) & 0x1FFFFFL) - 1048576, zInt);
                        if (ciHasPlan || cjHasPlan) {
                            if (!StationBlockPlans.PolygonsTouchEdge(polysI, NodeWorldPolys(j))) continue;
                        }
                        if (!CanWalkDirect(i, j, z)) continue;
                        double dist = Math.Sqrt(Pow2(nodeX[j] - nodeX[i]) + Pow2(nodeY[j] - nodeY[i]));
                        double spd = (speedI + nodeSpeed[j]) * 0.5;
                        bool toScreenJ = passageLanes.TryGetValue(pkJ, out var laneJ) && !laneJ.FareMode.HasValue;
                        double screeningFactor = fromScreenI || toScreenJ ? StationWalkGraphBuilder.ScreeningWalkFactor : 1.0;
                        bool toPsdJ = psdEdgeCounts != null && psdEdgeCounts.ContainsKey(pkJ);
                        double psdMult = StationWalkGraphBuilder.PsdWalkCostMultiplier(fromPsdI, toPsdJ);
                        to.Add(j);
                        cost.Add((dist * psdMult) / (StationWalkGraphBuilder.WalkSpeed * spd * screeningFactor));
                        kind.Add((int)WalkEdgeKind.Walk);
                        server.Add(-1);
                        addedDirect.Add(j);
                    }
                    // Oriented or standard 2x2 diagonals when unpatched:
                    if (!passageLanes.ContainsKey(pkI) && !hasFixI && (!ciHasPlan || cellI.Patches == null)) {
                        int axis = ciHasPlan ? cellI.Axis : 0;
                        for (int d = 0; d < 4; d++) {
                            int dx = Diagonal[d].dx, dy = Diagonal[d].dy;
                            int nx, ny, ax, ay, bx, by;
                            if (axis != 0) {
                                StationBlockAxis.AxisStep(x, y, zInt, axis, dx, dy, out nx, out ny);
                                StationBlockAxis.AxisStep(x, y, zInt, axis, dx, 0, out ax, out ay);
                                StationBlockAxis.AxisStep(x, y, zInt, axis, 0, dy, out bx, out by);
                            } else {
                                nx = x + dx; ny = y + dy; ax = nx; ay = y; bx = x; by = ny;
                            }
                            if (!TryGetNode(nx, ny, zInt, out int j) ||
                                !TryGetNode(ax, ay, zInt, out int a) ||
                                !TryGetNode(bx, by, zInt, out int b)) continue;
                            if (addedDirect.Contains(j)) continue;
                            if (!addedDirect.Contains(a) || !addedDirect.Contains(b)) continue;
                            long pkJ = nodeCoord[j], pkA = nodeCoord[a], pkB = nodeCoord[b];
                            if (axis != 0) {
                                if (!TryGetStoredCell(pkJ, out var cj) || cj.Axis != axis ||
                                    !TryGetStoredCell(pkA, out var ca) || ca.Axis != axis ||
                                    !TryGetStoredCell(pkB, out var cb) || cb.Axis != axis) continue;
                            } else {
                                if (planIndex.HasPlanAt(nx, ny, zInt) || planIndex.HasPlanAt(ax, ay, zInt) || planIndex.HasPlanAt(bx, by, zInt)) continue;
                            }
                            if (passageLanes.ContainsKey(pkJ) || passageLanes.ContainsKey(pkA) || passageLanes.ContainsKey(pkB)) continue;
                            if (fixtureAccess != null && fixtureAccess.Count > 0 &&
                                (fixtureAccess.ContainsKey(pkJ) || fixtureAccess.ContainsKey(pkA) || fixtureAccess.ContainsKey(pkB))) continue;
                            if (!CanWalkDirect(a, j, z) || !CanWalkDirect(b, j, z)) continue;
                            if (CrossesRampWall(nodeX[i], nodeY[i], nodeX[j], nodeY[j], z)) continue;
                            double dist = Math.Sqrt(Pow2(nodeX[j] - nodeX[i]) + Pow2(nodeY[j] - nodeY[i]));
                            double spd = (speedI + nodeSpeed[j]) * 0.5;
                            bool toPsdJ = psdEdgeCounts != null && psdEdgeCounts.ContainsKey(pkJ);
                            double psdMult = StationWalkGraphBuilder.PsdWalkCostMultiplier(fromPsdI, toPsdJ);
                            to.Add(j);
                            cost.Add((dist * psdMult) / (StationWalkGraphBuilder.WalkSpeed * spd));
                            kind.Add((int)WalkEdgeKind.Walk);
                            server.Add(-1);
                        }
                    }
                    return;
                }
            }

            // 1. Cardinal in exact order: (1,0), (-1,0), (0,1), (0,-1)
            int cardMask = 0;
            int[] cardNeighbor = { -1, -1, -1, -1 };
            for (int c = 0; c < 4; c++) {
                int nx = x + Cardinal[c].dx, ny = y + Cardinal[c].dy;
                if (!TryGetNodeHalf(nx, ny, z2, out int j)) continue;
                long pkJ = nodeCoord[j];
                if (hasFixI && fixFrontI != pkJ) continue;
                if (fixtureAccess != null && fixtureAccess.TryGetValue(pkJ, out long fixFrontJ) && fixFrontJ != pkI) continue;
                bool fromScreening = passageLanes.TryGetValue(pkI, out var fromLane) && !fromLane.FareMode.HasValue;
                bool toScreening = passageLanes.TryGetValue(pkJ, out var toLane) && !toLane.FareMode.HasValue;
                if ((fromScreening && !StationWalkGraphBuilder.AlongDetectorDirection(fromLane.ExactRotation, Cardinal[c].dx, Cardinal[c].dy)) ||
                    (toScreening && !StationWalkGraphBuilder.AlongDetectorDirection(toLane.ExactRotation, Cardinal[c].dx, Cardinal[c].dy))) continue;
                if ((fromLane.FareMode.HasValue && !StationWalkGraphBuilder.AlongGateDirection(fromLane.ExactRotation, fromLane.FareMode.Value, Cardinal[c].dx, Cardinal[c].dy)) ||
                    (toLane.FareMode.HasValue && !StationWalkGraphBuilder.AlongGateDirection(toLane.ExactRotation, toLane.FareMode.Value, Cardinal[c].dx, Cardinal[c].dy))) continue;
                if (!StationWalkGraphBuilder.GateStepAllowed(fromLane.FareMode.HasValue, fromLane.FareMode.GetValueOrDefault(),
                        toLane.FareMode.HasValue, toLane.FareMode.GetValueOrDefault(), zoneI, nodeZone[j], options.ZoneBarriers)) continue;
                if (CrossesRampWall(x + 0.5, y + 0.5, nx + 0.5, ny + 0.5, z)) continue;
                if (blockedLandingSeams != null && blockedLandingSeams.Contains((pkI, pkJ))) continue;
                if (glassCurtainSeams != null && glassCurtainSeams.Contains((pkI, pkJ))) continue;
                if (staffDoorThresholds != null && staffDoorThresholds.ContainsKey((pkI, pkJ))) continue;
                double spd = (speedI + nodeSpeed[j]) * 0.5;
                to.Add(j);
                double screeningFactor = fromScreening || toScreening ? StationWalkGraphBuilder.ScreeningWalkFactor : 1.0;
                bool fromPsd = psdEdgeCounts != null && psdEdgeCounts.ContainsKey(pkI);
                bool toPsd = psdEdgeCounts != null && psdEdgeCounts.ContainsKey(pkJ);
                double psdMult = StationWalkGraphBuilder.PsdWalkCostMultiplier(fromPsd, toPsd);
                cost.Add(psdMult / (StationWalkGraphBuilder.WalkSpeed * spd * screeningFactor));
                kind.Add((int)WalkEdgeKind.Walk);
                server.Add(-1);
                cardMask |= 1 << c;
                cardNeighbor[c] = j;
            }

            // 2. Diagonal in exact order: (1,1), (1,-1), (-1,1), (-1,-1)
            if (passageLanes.ContainsKey(pkI) || hasFixI) return;
            for (int d = 0; d < 4; d++) {
                int dx = Diagonal[d].dx, dy = Diagonal[d].dy;
                int nx = x + dx, ny = y + dy;
                int cardAIdx = dx > 0 ? 0 : 1; // (dx, 0)
                int cardBIdx = dy > 0 ? 2 : 3; // (0, dy)
                if ((cardMask & (1 << cardAIdx)) == 0 || (cardMask & (1 << cardBIdx)) == 0) continue;
                int a = cardNeighbor[cardAIdx];
                int b = cardNeighbor[cardBIdx];
                long pkJ = Pack3Half(nx, ny, z2);
                if (!nodeShards[ShardOf(pkJ)].TryGetValue(pkJ, out int j)) continue;
                if (passageLanes.ContainsKey(pkJ) ||
                    passageLanes.ContainsKey(nodeCoord[a]) ||
                    passageLanes.ContainsKey(nodeCoord[b])) continue;
                if (fixtureAccess != null && fixtureAccess.Count > 0 &&
                    (fixtureAccess.ContainsKey(pkJ) ||
                     fixtureAccess.ContainsKey(nodeCoord[a]) ||
                     fixtureAccess.ContainsKey(nodeCoord[b]))) continue;
                // Check CardinalAllows(a -> j) and CardinalAllows(b -> j):
                int zoneJ = nodeZone[j];
                if (options.ZoneBarriers && (StationWalkGraphBuilder.CrossesFareLine(nodeZone[a], zoneJ) ||
                        StationWalkGraphBuilder.CrossesFareLine(nodeZone[b], zoneJ))) continue;
                if (blockedLandingSeams != null &&
                    (blockedLandingSeams.Contains((nodeCoord[a], pkJ)) ||
                     blockedLandingSeams.Contains((nodeCoord[b], pkJ)))) continue;
                if (glassCurtainSeams != null &&
                    (glassCurtainSeams.Contains((nodeCoord[a], pkJ)) ||
                     glassCurtainSeams.Contains((nodeCoord[b], pkJ)))) continue;
                if (staffDoorThresholds != null &&
                    (staffDoorThresholds.ContainsKey((nodeCoord[a], pkJ)) ||
                     staffDoorThresholds.ContainsKey((nodeCoord[b], pkJ)))) continue;
                if (CrossesRampWall(nx + 0.5, y + 0.5, nx + 0.5, ny + 0.5, z)) continue;
                if (CrossesRampWall(x + 0.5, ny + 0.5, nx + 0.5, ny + 0.5, z)) continue;
                if (CrossesRampWall(x + 0.5, y + 0.5, nx + 0.5, ny + 0.5, z)) continue;
                double spd = (speedI + nodeSpeed[j]) * 0.5;
                to.Add(j);
                bool fromPsd = psdEdgeCounts != null && psdEdgeCounts.ContainsKey(pkI);
                bool toPsd = psdEdgeCounts != null && psdEdgeCounts.ContainsKey(pkJ);
                double psdMult = StationWalkGraphBuilder.PsdWalkCostMultiplier(fromPsd, toPsd);
                cost.Add((Math.Sqrt(2.0) * psdMult) / (StationWalkGraphBuilder.WalkSpeed * spd));
                kind.Add((int)WalkEdgeKind.Walk);
                server.Add(-1);
            }
        }

        // ---------------------------------------- exact WalkComponent & reachability

        bool HasReversePlanarWalk(int u, int v) {
            if (!options.ZoneBarriers &&
                !passageLanes.ContainsKey(nodeCoord[u]) &&
                !passageLanes.ContainsKey(nodeCoord[v])) return true;
            int pDeg = planarDegree[v];
            var outs = adjTo[v];
            for (int e = 0; e < pDeg; e++) {
                if (outs[e] == u) return true;
            }
            return false;
        }

        void BuildInitialWalkComponents() {
            walkComponent = new int[nodeCount];
            walkCompSizes = new Dictionary<int, int>();
            nextCompId = 0;
            if (nodeCount == 0) return;

            var queue = new Queue<int>(1024);
            for (int i = 0; i < nodeCount; i++) {
                if (walkComponent[i] != 0) continue;
                int comp = ++nextCompId;
                walkComponent[i] = comp;
                queue.Enqueue(i);
                int size = 0;
                while (queue.Count > 0) {
                    int u = queue.Dequeue();
                    size++;
                    int pDeg = planarDegree[u];
                    var outs = adjTo[u];
                    for (int e = 0; e < pDeg; e++) {
                        int v = outs[e];
                        if (walkComponent[v] == 0 && HasReversePlanarWalk(u, v)) {
                            walkComponent[v] = comp;
                            queue.Enqueue(v);
                        }
                    }
                }
                walkCompSizes[comp] = size;
            }
        }

        void RepairWalkComponents(
            List<int> rebuiltNodes,
            Dictionary<int, HashSet<long>> splitSeedsByComp,
            ref bool connectivityIncreased) {
            if (nodeCount == 0) {
                walkCompSizes.Clear();
                return;
            }

            // Step A: Handle potential splits first via lockstep interleaved BFS on affected old components:
            if (splitSeedsByComp.Count > 0) {
                foreach (var kv in splitSeedsByComp) {
                    int comp = kv.Key;
                    if (!walkCompSizes.TryGetValue(comp, out int totalInComp) || totalInComp <= 1) continue;
                    var seedNodes = new List<int>(kv.Value.Count);
                    foreach (long coord in kv.Value) {
                        if (nodeShards[ShardOf(coord)].TryGetValue(coord, out int u) && walkComponent[u] == comp) {
                            if (!seedNodes.Contains(u)) seedNodes.Add(u);
                        }
                    }
                    if (seedNodes.Count <= 1) continue;
                    RepairComponentSplitLockstep(comp, seedNodes);
                }
            }

            // Step B: Handle merges across Walk edges on rebuiltNodes (always relabeling smaller component):
            var bfsQueue = new Queue<int>(64);
            for (int i = 0; i < rebuiltNodes.Count; i++) {
                int u = rebuiltNodes[i];
                int pDeg = planarDegree[u];
                var outs = adjTo[u];
                for (int e = 0; e < pDeg; e++) {
                    int v = outs[e];
                    if (!HasReversePlanarWalk(u, v)) continue;
                    int cu = walkComponent[u];
                    int cv = walkComponent[v];
                    if (cu == cv) continue;
                    connectivityIncreased = true;
                    int sizeU = walkCompSizes.TryGetValue(cu, out int su) ? su : 1;
                    int sizeV = walkCompSizes.TryGetValue(cv, out int sv) ? sv : 1;
                    int smallComp, largeComp, startNode;
                    if (sizeU <= sizeV) {
                        smallComp = cu; largeComp = cv; startNode = u;
                    } else {
                        smallComp = cv; largeComp = cu; startNode = v;
                    }
                    // Relabel smallComp -> largeComp via bidirectional planar Walk edges:
                    bfsQueue.Clear();
                    walkComponent[startNode] = largeComp;
                    bfsQueue.Enqueue(startNode);
                    int moved = 0;
                    while (bfsQueue.Count > 0) {
                        int cur = bfsQueue.Dequeue();
                        moved++;
                        int deg = planarDegree[cur];
                        var curOuts = adjTo[cur];
                        for (int k = 0; k < deg; k++) {
                            int nb = curOuts[k];
                            if (walkComponent[nb] == smallComp && HasReversePlanarWalk(cur, nb)) {
                                walkComponent[nb] = largeComp;
                                bfsQueue.Enqueue(nb);
                            }
                        }
                    }
                    walkCompSizes[largeComp] = (walkCompSizes.TryGetValue(largeComp, out int lsz) ? lsz : 0) + moved;
                    if (walkCompSizes.TryGetValue(smallComp, out int remSz)) {
                        if (remSz <= moved) walkCompSizes.Remove(smallComp);
                        else walkCompSizes[smallComp] = remSz - moved;
                    }
                }
            }
        }

        sealed class SplitSearchArm {
            public int RootId;
            public SplitSearchArm Parent;
            public Queue<int> Frontier = new Queue<int>(32);
            public List<int> Visited = new List<int>(32);
            public bool Exhausted;

            public SplitSearchArm Find() {
                var r = this;
                while (r.Parent != null) r = r.Parent;
                var cur = this;
                while (cur != r) { var p = cur.Parent; cur.Parent = r; cur = p; }
                return r;
            }
        }

        void RepairComponentSplitLockstep(int comp, List<int> seeds) {
            int k = seeds.Count;
            var owner = new Dictionary<int, SplitSearchArm>(64);
            var arms = new List<SplitSearchArm>(k);
            for (int i = 0; i < k; i++) {
                int s = seeds[i];
                if (owner.ContainsKey(s)) continue;
                var arm = new SplitSearchArm { RootId = i };
                arm.Frontier.Enqueue(s);
                arm.Visited.Add(s);
                owner[s] = arm;
                arms.Add(arm);
            }
            if (arms.Count <= 1) return;

            int activeNonExhausted = arms.Count;
            var distinctRoots = new List<SplitSearchArm>(arms.Count);

            while (activeNonExhausted > 1) {
                distinctRoots.Clear();
                for (int i = 0; i < arms.Count; i++) {
                    var r = arms[i].Find();
                    if (!r.Exhausted && !distinctRoots.Contains(r)) distinctRoots.Add(r);
                }
                if (distinctRoots.Count <= 1) break;

                for (int i = 0; i < distinctRoots.Count; i++) {
                    var arm = distinctRoots[i].Find();
                    if (arm.Exhausted) continue;
                    if (arm.Frontier.Count == 0) {
                        arm.Exhausted = true;
                        activeNonExhausted--;
                        if (activeNonExhausted <= 1) break;
                        continue;
                    }

                    int u = arm.Frontier.Dequeue();
                    int deg = planarDegree[u];
                    var outs = adjTo[u];
                    for (int e = 0; e < deg; e++) {
                        int v = outs[e];
                        if (walkComponent[v] != comp || !HasReversePlanarWalk(u, v)) continue;
                        if (!owner.TryGetValue(v, out var otherArm)) {
                            owner[v] = arm;
                            arm.Visited.Add(v);
                            arm.Frontier.Enqueue(v);
                        } else {
                            var rA = arm.Find();
                            var rB = otherArm.Find();
                            if (rA != rB) {
                                // Merge smaller visited list into larger:
                                if (rA.Visited.Count < rB.Visited.Count) { var tmp = rA; rA = rB; rB = tmp; }
                                bool bWasActive = !rB.Exhausted;
                                bool aWasActive = !rA.Exhausted;
                                rB.Parent = rA;
                                rA.Visited.AddRange(rB.Visited);
                                while (rB.Frontier.Count > 0) rA.Frontier.Enqueue(rB.Frontier.Dequeue());
                                rA.Exhausted = rA.Frontier.Count == 0;
                                int beforeActive = (aWasActive ? 1 : 0) + (bWasActive ? 1 : 0);
                                int afterActive = !rA.Exhausted ? 1 : 0;
                                activeNonExhausted -= (beforeActive - afterActive);
                                arm = rA;
                            }
                        }
                    }

                    if (arm.Frontier.Count == 0 && !arm.Exhausted) {
                        arm.Exhausted = true;
                        activeNonExhausted--;
                    }
                    if (activeNonExhausted <= 1) break;
                }
            }

            // Collect final distinct merged roots:
            var finalRoots = new List<SplitSearchArm>(arms.Count);
            for (int i = 0; i < arms.Count; i++) {
                var r = arms[i].Find();
                if (!finalRoots.Contains(r)) finalRoots.Add(r);
            }
            if (finalRoots.Count <= 1) return; // All boundary seeds reconnected! Zero split!

            // Keep `comp` on the single non-exhausted arm (or the largest exhausted arm if all finished),
            // and assign fresh component IDs to all other (exhausted, smaller) split components:
            int keeperIdx = -1;
            for (int i = 0; i < finalRoots.Count; i++) {
                if (!finalRoots[i].Exhausted) { keeperIdx = i; break; }
            }
            if (keeperIdx < 0) {
                int bestCount = -1;
                for (int i = 0; i < finalRoots.Count; i++) {
                    if (finalRoots[i].Visited.Count > bestCount) {
                        bestCount = finalRoots[i].Visited.Count;
                        keeperIdx = i;
                    }
                }
            }

            int splitOffTotal = 0;
            for (int i = 0; i < finalRoots.Count; i++) {
                if (i == keeperIdx) continue;
                var sub = finalRoots[i];
                int newId = ++nextCompId;
                var vis = sub.Visited;
                for (int j = 0; j < vis.Count; j++) {
                    walkComponent[vis[j]] = newId;
                }
                walkCompSizes[newId] = vis.Count;
                splitOffTotal += vis.Count;
            }
            if (walkCompSizes.TryGetValue(comp, out int origTotal)) {
                int rem = origTotal - splitOffTotal;
                if (rem <= 0) walkCompSizes.Remove(comp);
                else walkCompSizes[comp] = rem;
            }
        }

        void PopulateGraphReachability(StationWalkGraph graph) {
            graph.WalkComponent = walkComponent;
            var stdAdj = new Dictionary<int, List<int>>();
            var sfAdj = new Dictionary<int, List<int>>();
            var activeDense = new Dictionary<int, int>();
            int denseCount = 0;
            int DenseId(int comp) {
                if (!activeDense.TryGetValue(comp, out int id)) {
                    id = denseCount++;
                    activeDense[comp] = id;
                }
                return id;
            }

            foreach (int u in nodesWithVerticalOut) {
                if (u < 0 || u >= nodeCount) continue;
                int cu = walkComponent[u];
                int pDeg = planarDegree[u];
                var outs = adjTo[u];
                var kinds = adjKind[u];
                for (int e = pDeg; e < outs.Length; e++) {
                    int cv = walkComponent[outs[e]];
                    if (cu == cv) continue;
                    int du = DenseId(cu);
                    int dv = DenseId(cv);
                    if (!stdAdj.TryGetValue(du, out var listStd)) stdAdj[du] = listStd = new List<int>(4);
                    if (!listStd.Contains(dv)) listStd.Add(dv);

                    var k = (WalkEdgeKind)kinds[e];
                    if (k != WalkEdgeKind.Stair && k != WalkEdgeKind.Escalator) {
                        if (!sfAdj.TryGetValue(du, out var listSf)) sfAdj[du] = listSf = new List<int>(2);
                        if (!listSf.Contains(dv)) listSf.Add(dv);
                    }
                }
            }

            // One-way detectors (always) and one-way gates under ZoneBarriers create directed
            // planar walk edges across bidirectional walk components; fold them into both
            // standard and step-free condensation.
            if (passageLanes.Count > 0) {
                var directedNodes = new HashSet<int>();
                foreach (var kv in passageLanes) {
                    if (kv.Value.FareMode.HasValue && kv.Value.FareMode.Value == 0 && !options.ZoneBarriers) continue;
                    Unpack3(kv.Key, out int gx, out int gy, out int gz);
                    if (TryGetNode(gx, gy, gz, out int gn)) directedNodes.Add(gn);
                    for (int c = 0; c < 4; c++) {
                        if (TryGetNode(gx + Cardinal[c].dx, gy + Cardinal[c].dy, gz, out int nb)) directedNodes.Add(nb);
                    }
                }
                foreach (int u in directedNodes) {
                    int cu = walkComponent[u];
                    int pDeg = planarDegree[u];
                    var outs = adjTo[u];
                    for (int e = 0; e < pDeg; e++) {
                        int cv = walkComponent[outs[e]];
                        if (cu == cv) continue;
                        int du = DenseId(cu);
                        int dv = DenseId(cv);
                        if (!stdAdj.TryGetValue(du, out var listStd)) stdAdj[du] = listStd = new List<int>(4);
                        if (!listStd.Contains(dv)) listStd.Add(dv);
                        if (!sfAdj.TryGetValue(du, out var listSf)) sfAdj[du] = listSf = new List<int>(4);
                        if (!listSf.Contains(dv)) listSf.Add(dv);
                    }
                }
            }

            graph.CondensationMap = activeDense;
            graph.CondensationReachStandard = BuildReachBitsets(denseCount, stdAdj);
            graph.CondensationReachStepFree = BuildReachBitsets(denseCount, sfAdj);
        }

        static ulong[][] BuildReachBitsets(int count, Dictionary<int, List<int>> adj) {
            if (count == 0 || adj.Count == 0) return Array.Empty<ulong[]>();
            int words = (count + 63) >> 6;
            var reach = new ulong[count][];
            var queue = new Queue<int>(count);
            for (int src = 0; src < count; src++) {
                var bits = new ulong[words];
                bits[src >> 6] |= 1UL << (src & 63);
                if (adj.ContainsKey(src)) {
                    queue.Clear();
                    queue.Enqueue(src);
                    while (queue.Count > 0) {
                        int u = queue.Dequeue();
                        if (!adj.TryGetValue(u, out var outs)) continue;
                        for (int i = 0; i < outs.Count; i++) {
                            int v = outs[i];
                            ulong mask = 1UL << (v & 63);
                            int w = v >> 6;
                            if ((bits[w] & mask) == 0) {
                                bits[w] |= mask;
                                queue.Enqueue(v);
                            }
                        }
                    }
                }
                reach[src] = bits;
            }
            return reach;
        }

        // ----------------------------------------------------- occupancy & geometry

        bool TryGetNodeHalf(int x, int y, int z2, out int node) {
            long pk = Pack3Half(x, y, z2);
            return nodeShards[ShardOf(pk)].TryGetValue(pk, out node);
        }

        bool TryGetNode(int x, int y, int z, out int node) => TryGetNodeHalf(x, y, z * 2, out node);

        bool IsAuthoredSolid(int x, int y, int z) {
            long pk = Pack3(x, y, z);
            return authoredShards[ShardOf(pk)].TryGetValue(pk, out var cell) && cell.Solid;
        }

        bool IsEffectiveSolidHalf(int x, int y, int z2) {
            long pk = Pack3Half(x, y, z2);
            if ((z2 & 1) == 0 && authoredShards[ShardOf(pk)].TryGetValue(pk, out var cell)) {
                return cell.Solid;
            }
            if (z2 == StationWalkGraphBuilder.GroundZ * 2 && hasGroundWindow &&
                x >= gx0 && x <= gx1 && y >= gy0 && y <= gy1) {
                return true;
            }
            if (virtualLandingCounts != null && virtualLandingCounts.ContainsKey(pk)) return true;
            return (z2 & 1) == 0 && exitFloorCounts != null && exitFloorCounts.ContainsKey(pk);
        }

        static bool SameRampWalls(RampWall[] a, RampWall[] b) {
            int la = a?.Length ?? 0;
            int lb = b?.Length ?? 0;
            if (la != lb) return false;
            for (int i = 0; i < la; i++) {
                if (a[i].Ax != b[i].Ax || a[i].Ay != b[i].Ay ||
                    a[i].Bx != b[i].Bx || a[i].By != b[i].By ||
                    a[i].Z0 != b[i].Z0 || a[i].Z1 != b[i].Z1) return false;
            }
            return true;
        }

        bool EvaluateWalkableHalf(int x, int y, int z2, out int zone, out double speed, out double cx, out double cy) {
            zone = 0;
            speed = 0;
            cx = x + 0.5;
            cy = y + 0.5;
            bool cellHasPlan = false;
            long pk = Pack3Half(x, y, z2);
            if ((z2 & 1) == 0 && authoredShards[ShardOf(pk)].TryGetValue(pk, out var cell)) {
                if (!cell.Solid || cell.Speed <= 0) return false;
                if (cell.Patches != null && cell.Patches.Length == 0) return false;
                zone = cell.Zone;
                speed = cell.Speed;
                if (cell.Plan != null && cell.Plan.Length >= 6) {
                    cellHasPlan = true;
                    var c = StationBlockPlans.CellWorldCentroid(x, y, cell.Plan, cell.Patches);
                    cx = c.X; cy = c.Y;
                }
            } else if (z2 == StationWalkGraphBuilder.GroundZ * 2 && hasGroundWindow &&
                       x >= gx0 && x <= gx1 && y >= gy0 && y <= gy1) {
                zone = StationWalkGraphBuilder.ZoneOutside;
                speed = options.UnknownFloorSpeed;
                if (speed <= 0) return false;
            } else if (virtualLandingCounts != null && virtualLandingCounts.ContainsKey(pk)) {
                zone = 0;
                speed = options.UnknownFloorSpeed;
                if (speed <= 0) return false;
            } else if ((z2 & 1) == 0 && exitFloorCounts != null && exitFloorCounts.ContainsKey(pk)) {
                zone = StationWalkGraphBuilder.ZoneOutside;
                speed = options.UnknownFloorSpeed;
                if (speed <= 0) return false;
            } else {
                return false;
            }
            bool needPlanAbove = planIndex != null && (z2 & 1) == 0 && (cellHasPlan || planIndex.HasPlanNear(x, y, z2 / 2 + 1));
            if (!needPlanAbove) {
                if (IsEffectiveSolidHalf(x, y, z2 + 2)) return false;
            } else {
                int aboveZ = z2 / 2 + 1;
                if (planIndex.EntryAt(cx, cy, aboveZ, 1e-4) != null) return false;
                int ax = (int)Math.Floor(cx), ay = (int)Math.Floor(cy);
                if (!planIndex.HasPlanAt(ax, ay, aboveZ) && IsEffectiveSolidHalf(ax, ay, aboveZ * 2)) return false;
            }
            if (HasObstacleAt(pk)) return false;
            return true;
        }

        void ComputeGroundWindow(out bool hasWindow, out int x0, out int x1, out int y0, out int y1) {
            if (!options.IncludeGround) {
                hasWindow = false;
                x0 = x1 = y0 = y1 = 0;
                return;
            }
            hasWindow = true;
            int margin = (int)options.GroundMargin;
            int cx0 = contentX.IsEmpty ? 0 : contentX.Min;
            int cx1 = contentX.IsEmpty ? 0 : contentX.Max;
            int cy0 = contentY.IsEmpty ? 0 : contentY.Min;
            int cy1 = contentY.IsEmpty ? 0 : contentY.Max;
            x0 = cx0 - margin;
            x1 = cx1 + margin;
            y0 = cy0 - margin;
            y1 = cy1 + margin;
            if (!paintedX.IsEmpty && !paintedY.IsEmpty) {
                if (paintedX.Min < x0) x0 = paintedX.Min;
                if (paintedX.Max > x1) x1 = paintedX.Max;
                if (paintedY.Min < y0) y0 = paintedY.Min;
                if (paintedY.Max > y1) y1 = paintedY.Max;
            }
        }

        static void CollectGroundWindowDiff(
            bool oldHas, int ox0, int ox1, int oy0, int oy1,
            bool newHas, int nx0, int nx1, int ny0, int ny1,
            HashSet<long> dirty) {
            if (oldHas) {
                for (int x = ox0; x <= ox1; x++) {
                    for (int y = oy0; y <= oy1; y++) {
                        if (!newHas || x < nx0 || x > nx1 || y < ny0 || y > ny1) {
                            dirty.Add(Pack3(x, y, StationWalkGraphBuilder.GroundZ));
                        }
                    }
                }
            }
            if (newHas) {
                for (int x = nx0; x <= nx1; x++) {
                    for (int y = ny0; y <= ny1; y++) {
                        if (!oldHas || x < ox0 || x > ox1 || y < oy0 || y > oy1) {
                            dirty.Add(Pack3(x, y, StationWalkGraphBuilder.GroundZ));
                        }
                    }
                }
            }
        }

        bool CrossesRampWall(double x, double y, double nx, double ny, double z) {
            if (!hasAnyRampWalls) return false;
            int bx0 = ((int)Math.Floor(Math.Min(x, nx))) >> RampBucketShift;
            int bx1 = ((int)Math.Floor(Math.Max(x, nx))) >> RampBucketShift;
            int by0 = ((int)Math.Floor(Math.Min(y, ny))) >> RampBucketShift;
            int by1 = ((int)Math.Floor(Math.Max(y, ny))) >> RampBucketShift;
            for (int bx = bx0; bx <= bx1; bx++) {
                for (int by = by0; by <= by1; by++) {
                    if (!rampWallGrid.TryGetValue(PackBucket2(bx, by), out var walls)) continue;
                    for (int i = 0; i < walls.Count; i++) {
                        var w = walls[i];
                        if (z < w.Z0 || z > w.Z1) continue;
                        if (SegmentCross(x, y, nx, ny, w.Ax, w.Ay, w.Bx, w.By)) return true;
                    }
                }
            }
            return false;
        }

        static double Side(double ax, double ay, double bx, double by, double cx, double cy) =>
            (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);

        static bool SegmentCross(double px, double py, double qx, double qy, double rx, double ry, double sx, double sy) {
            double d1 = Side(px, py, qx, qy, rx, ry);
            double d2 = Side(px, py, qx, qy, sx, sy);
            double d3 = Side(rx, ry, sx, sy, px, py);
            double d4 = Side(rx, ry, sx, sy, qx, qy);
            return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
        }

        static ModuleContribution BuildModuleContribution(StationModuleFact module, int fallbackIndex) {
            var contrib = new ModuleContribution {
                Id = !string.IsNullOrEmpty(module.Id) ? module.Id : ("__anon_" + fallbackIndex),
                Fact = module,
            };

            var cxs = new List<int>(4) { module.X };
            var cys = new List<int>(4) { module.Y };
            if (module.Type == "road") {
                cxs.Add(module.X + Math.Max(1, module.Width) - 1);
                cys.Add(module.Y + Math.Max(1, module.Depth) - 1);
            } else if (module.Type == "track") {
                int tw = Math.Max(1, module.Width);
                int td = Math.Max(1, module.Depth);
                double trRot = module.EffectiveRotation;
                if (!StationBlockAxis.IsInteger(trRot) || module.Diversion.HasValue) {
                    var tiles = new List<AxisGridTile>();
                    StationBlockAxis.TrackCells(module.X, module.Y, module.Z, tw, td, trRot,
                        module.RailOffsetX, module.RailOffsetY, module.Diversion, tiles);
                    for (int t = 0; t < tiles.Count; t++) { cxs.Add(tiles[t].X); cys.Add(tiles[t].Y); }
                } else {
                    StationActivityStops.RotateLocalInt(module.Rot, tw - 1, td - 1, out int tdx, out int tdy);
                    cxs.Add(module.X + tdx);
                    cys.Add(module.Y + tdy);
                }
            }
            if (module.HasEndpoints) {
                cxs.Add(module.FromX); cys.Add(module.FromY);
                cxs.Add(module.ToX); cys.Add(module.ToY);
            }
            contrib.ContentXs = cxs.ToArray();
            contrib.ContentYs = cys.ToArray();

            List<long> obstacles = null;
            List<string> unported = null;

            switch (module.Type) {
                case "gate":
                    if (module.GateHasLane) {
                        contrib.HasPassageLane = true;
                        contrib.PassageCoord = Pack3(module.X, module.Y, module.Z);
                        contrib.PassageRotation = module.Rot;
                        contrib.PassageExactRotation = module.EffectiveRotation;
                        contrib.PassageFareMode = module.GateDir;
                        contrib.IsServerOrPlatformOrExit = true;
                    } else {
                        obstacles = new List<long>(1) { Pack3(module.X, module.Y, module.Z) };
                    }
                    break;
                case "metal-detector":
                    contrib.HasPassageLane = true;
                    contrib.PassageCoord = Pack3(module.X, module.Y, module.Z);
                    contrib.PassageRotation = module.Rot;
                    contrib.PassageExactRotation = module.EffectiveRotation;
                    break;
                case "fence":
                    obstacles = new List<long>(1) { Pack3(module.X, module.Y, module.Z) };
                    break;
                case "psd-end":
                    if (module.Variant != "cover") obstacles = new List<long>(1) { Pack3(module.X, module.Y, module.Z) };
                    break;
                case "tvm":
                    obstacles = new List<long>(1) { Pack3(module.X, module.Y, module.Z) };
                    contrib.IsServerOrPlatformOrExit = true;
                    break;
                case "checkout":
                case "xray-scanner":
                case "desk" when module.Variant == "screening":
                    obstacles = new List<long>();
                    StationWalkGraphBuilder.FixtureRunBlockedCells(module, (x, y, z) => obstacles.Add(Pack3(x, y, z)));
                    break;
                case "shelf":
                case "vending":
                    obstacles = new List<long>();
                    StationWalkGraphBuilder.FixtureRunBlockedCells(module, (x, y, z) => obstacles.Add(Pack3(x, y, z)));
                    contrib.IsServerOrPlatformOrExit = true;
                    break;
                case "road": {
                    int w = Math.Max(1, module.Width), d = Math.Max(1, module.Depth);
                    obstacles = new List<long>(w * d);
                    for (int x = module.X; x < module.X + w; x++)
                        for (int y = module.Y; y < module.Y + d; y++)
                            obstacles.Add(Pack3(x, y, module.Z));
                    break;
                }
                case "pillar": {
                    int h = Math.Max(1, module.Height);
                    obstacles = new List<long>(h);
                    for (int z = module.Z; z < module.Z + h; z++)
                        obstacles.Add(Pack3(module.X, module.Y, z));
                    break;
                }
                case "stair":
                    if (module.Block) obstacles = new List<long>(1) { Pack3(module.X, module.Y, module.Z) };
                    if (module.HasEndpoints) {
                        contrib.IsServerOrPlatformOrExit = true;
                        if (!module.Block && module.StairLandingFacts != null && module.StairLandingFacts.Length > 0) {
                            contrib.HasStairLandings = true;
                            var vSet = new HashSet<long>();
                            var vList = new List<long>(8);
                            for (int li = 0; li < module.StairLandingFacts.Length; li++) {
                                var landing = module.StairLandingFacts[li];
                                for (int lx = landing.Cx0; lx < landing.Cx1; lx++) {
                                    for (int ly = landing.Cy0; ly < landing.Cy1; ly++) {
                                        StationBlockAxis.OrientedModuleCell(module.X, module.Y, module.Axis, lx, ly, landing.Z2 >> 1, out int olx, out int oly);
                                        long vk = Pack3Half(olx, oly, landing.Z2);
                                        if (vSet.Add(vk)) vList.Add(vk);
                                    }
                                }
                            }
                            if (vList.Count > 0) contrib.VirtualLandingCoords = vList.ToArray();
                        }
                        if (module.RidePath == null && Math.Abs(module.ToZ - module.FromZ) > 0) {
                            unported = new List<string>(1) { "stair-flights:" + module.Id };
                        }
                    }
                    break;
                case "booth": {
                    int w = Math.Max(1, module.Width), h = Math.Max(1, module.Height > 0 ? module.Height : module.Depth);
                    obstacles = new List<long>(w * h);
                    for (int dx = 0; dx < w; dx++) {
                        for (int dy = 0; dy < h; dy++) {
                            StationBlockAxis.AxisStep(module.X, module.Y, module.Z, module.Axis, dx, dy, out int bx, out int by);
                            obstacles.Add(Pack3(bx, by, module.Z));
                        }
                    }
                    contrib.IsServerOrPlatformOrExit = true;
                    break;
                }
                case "lift": {
                    obstacles = new List<long>();
                    StationWalkGraphBuilder.LiftBlockedCells(module, (bx, by, bz) => obstacles.Add(Pack3(bx, by, bz)));
                    unported = new List<string>(1) { "lift-stops:" + module.Id };
                    break;
                }
                case "escalator":
                case "walkway": {
                    if (module.Type == "walkway") {
                        unported = new List<string>(1) { "walkway-belt:" + module.Id };
                    }
                    if (module.HasEndpoints) {
                        contrib.IsServerOrPlatformOrExit = true;
                        if (module.Type == "escalator") {
                            var blocked = new List<long>(8);
                            StationWalkGraphBuilder.EscalatorBlockedLowerCells(module, (bx, by, bz) =>
                                blocked.Add(Pack3(bx, by, bz)));
                            if (blocked.Count > 0) obstacles = blocked;
                        }
                        int widthBlocks = Math.Max(1, module.Width);
                        double half = StationWalkGraphBuilder.EscalatorBalustradeHalf(module.Type, widthBlocks);
                        double dx = module.ToX - module.FromX, dy = module.ToY - module.FromY;
                        double length = Math.Sqrt(dx * dx + dy * dy);
                        if (length >= 1e-6) {
                            StationWalkGraphBuilder.EscalatorCenterShift(module, widthBlocks, length, out double shiftX, out double shiftY);
                            bool swap = module.FromZ > module.ToZ;
                            double lowX = (swap ? module.ToX : module.FromX) + 0.5 + shiftX;
                            double lowY = (swap ? module.ToY : module.FromY) + 0.5 + shiftY;
                            int lowZ = swap ? module.ToZ : module.FromZ;
                            int highZ = swap ? module.FromZ : module.ToZ;
                            double ux = (swap ? -dx : dx) / length, uy = (swap ? -dy : dy) / length;
                            double rise = highZ - lowZ;
                            const double extend = 0.6;
                            const double heightBand = 2.2;
                            var rwList = new List<RampWall>(Math.Max(2, (highZ - lowZ + 1) * 2));
                            for (int s = 1; s >= -1; s -= 2) {
                                double ox = -uy * half * s, oy = ux * half * s;
                                if (rise <= 1e-6) {
                                    rwList.Add(new RampWall {
                                        Ax = lowX - ux * extend + ox, Ay = lowY - uy * extend + oy,
                                        Bx = lowX + ux * (length + extend) + ox, By = lowY + uy * (length + extend) + oy,
                                        Z0 = lowZ, Z1 = lowZ,
                                    });
                                } else {
                                    for (int fz = lowZ; fz <= highZ; fz++) {
                                        double t0 = Math.Max(0.0, (fz - heightBand - lowZ) / rise);
                                        double t1 = Math.Min(1.0, (fz + heightBand - lowZ) / rise);
                                        if (t1 <= t0 + 1e-6) continue;
                                        double d0 = t0 * length - (t0 == 0.0 ? extend : 0.0);
                                        double d1 = t1 * length + (t1 == 1.0 ? extend : 0.0);
                                        rwList.Add(new RampWall {
                                            Ax = lowX + ux * d0 + ox, Ay = lowY + uy * d0 + oy,
                                            Bx = lowX + ux * d1 + ox, By = lowY + uy * d1 + oy,
                                            Z0 = fz, Z1 = fz,
                                        });
                                    }
                                }
                            }
                            contrib.RampWalls = rwList.ToArray();
                        }
                    }
                    break;
                }
                case "exit": {
                    contrib.IsServerOrPlatformOrExit = true;
                    if (StationWalkGraphBuilder.HasHeadHouseShell(module)) {
                        var planes = new List<StationWalkGraphBuilder.ExitWallPlane>(3);
                        StationWalkGraphBuilder.ExitWallPlanesFor(module, planes);
                        if (planes.Count > 0) {
                            var rw = new RampWall[planes.Count];
                            for (int p = 0; p < planes.Count; p++) {
                                var pl = planes[p];
                                rw[p] = new RampWall { Ax = pl.Ax, Ay = pl.Ay, Bx = pl.Bx, By = pl.By, Z0 = pl.Z0, Z1 = pl.Z1 };
                            }
                            contrib.RampWalls = rw;
                        }
                        var fp = new List<(int X, int Y, int Z)>(48);
                        StationWalkGraphBuilder.ExitFootprintCellsFor(module, fp);
                        if (fp.Count > 0) {
                            var coords = new long[fp.Count];
                            for (int f = 0; f < fp.Count; f++) coords[f] = Pack3(fp[f].X, fp[f].Y, fp[f].Z);
                            contrib.ExitFloorCoords = coords;
                        }
                    }
                    break;
                }
                case "platform-edge": {
                    int runLength = Math.Max(1, module.Width);
                    double edgeRot = module.EffectiveRotation;
                    if (!StationBlockAxis.IsInteger(edgeRot)) {
                        var tiles = new List<AxisGridTile>(runLength);
                        StationBlockAxis.EdgeCells(module.X, module.Y, module.Z, runLength, edgeRot, module.RailOffsetX, module.RailOffsetY,
                            string.Equals(module.Side, "left", StringComparison.Ordinal), tiles);
                        var psdCoords = new long[tiles.Count];
                        for (int r = 0; r < tiles.Count; r++) psdCoords[r] = Pack3(tiles[r].X, tiles[r].Y, module.Z);
                        contrib.PsdEdgeCoords = psdCoords;
                    } else {
                        var psdCoords = new long[runLength];
                        for (int r = 0; r < runLength; r++) {
                            int edx = 0, edy = 0;
                            switch (((module.Rot % 4) + 4) % 4) {
                                case 1: edy = r; break;
                                case 2: edx = -r; break;
                                case 3: edy = -r; break;
                                default: edx = r; break;
                            }
                            psdCoords[r] = Pack3(module.X + edx, module.Y + edy, module.Z);
                        }
                        contrib.PsdEdgeCoords = psdCoords;
                    }
                    contrib.IsServerOrPlatformOrExit = true;
                    break;
                }
                case "bench":
                case "cubicle":
                case "sink": {
                    var pairs = new List<(int X, int Y, int Z, int FrontX, int FrontY, int FrontZ)>(2);
                    StationActivityStops.FixtureAccessPairs(module, pairs);
                    if (pairs.Count > 0) {
                        var arr = new (long CellCoord, long FrontCoord)[pairs.Count];
                        for (int p = 0; p < pairs.Count; p++) {
                            var pair = pairs[p];
                            arr[p] = (Pack3(pair.X, pair.Y, pair.Z), Pack3(pair.FrontX, pair.FrontY, pair.FrontZ));
                        }
                        contrib.FixtureAccess = arr;
                    }
                    contrib.IsServerOrPlatformOrExit = true;
                    break;
                }
                case "door":
                case "retail":
                case "shop":
                    contrib.IsServerOrPlatformOrExit = true;
                    break;
                case "glass":
                    if (module.GlassFloorStanding) {
                        contrib.IsServerOrPlatformOrExit = true;
                        if (module.GlassCenterAligned) {
                            int run = Math.Max(1, module.Width);
                            var cells = new List<long>(run);
                            for (int r = 0; r < run; r++) {
                                var (rx, ry) = StationStaffDoorways.RotateLocal(module.Rot, r, 0);
                                StationBlockAxis.AxisStep(module.X, module.Y, module.Z, module.Axis, rx, ry, out int gx, out int gy);
                                cells.Add(Pack3(gx, gy, module.Z));
                            }
                            obstacles = cells;
                        }
                    }
                    break;
                case "roof":
                    if (module.Variant == "canopy") unported = new List<string>(1) { "canopy-posts:" + module.Id };
                    break;
                case "hanger":
                    unported = new List<string>(1) { "hanger-posts:" + module.Id };
                    break;
                case "ac-unit":
                case "electrical-cabinet":
                    unported = new List<string>(1) { "floor-decor:" + module.Id };
                    break;
            }

            contrib.ObstacleCoords = obstacles != null ? obstacles.ToArray() : Array.Empty<long>();
            contrib.Unported = unported != null ? unported.ToArray() : null;
            return contrib;
        }

        static void ApplyModuleContributionToShards(
            ModuleContribution contrib,
            Dictionary<long, int>[] obstacleShards,
            Func<int, Dictionary<long, int>> writableObsShard,
            Dictionary<long, List<(string Id, int Rotation, double ExactRotation, int? FareMode)>> passageEntries,
            Dictionary<long, (int Rotation, double ExactRotation, int? FareMode)> passageLanes,
            Dictionary<long, List<(string Id, long FrontCoord)>> fixtureEntries,
            Dictionary<long, long> fixtureAccess,
            Dictionary<long, int> exitFloorCounts,
            Dictionary<long, int> psdEdgeCounts,
            Dictionary<long, int> virtualLandingCounts,
            Dictionary<long, List<RampWall>> rampGrid,
            HashSet<long> dirty = null) {
            for (int i = 0; i < contrib.ObstacleCoords.Length; i++) {
                long pk = contrib.ObstacleCoords[i];
                int sh = ObstacleShardOf(pk);
                var dict = writableObsShard != null ? writableObsShard(sh) : obstacleShards[sh];
                int prev = dict.TryGetValue(pk, out int c) ? c : 0;
                dict[pk] = prev + 1;
                if (prev == 0) dirty?.Add(pk);
            }
            if (contrib.HasPassageLane) {
                long gk = contrib.PassageCoord;
                if (!passageEntries.TryGetValue(gk, out var list)) {
                    passageEntries[gk] = list = new List<(string Id, int Rotation, double ExactRotation, int? FareMode)>(1);
                } else if (dirty != null) {
                    passageEntries[gk] = list = new List<(string Id, int Rotation, double ExactRotation, int? FareMode)>(list);
                }
                list.Add((contrib.Id, contrib.PassageRotation, contrib.PassageExactRotation, contrib.PassageFareMode));
                passageLanes[gk] = (contrib.PassageRotation, contrib.PassageExactRotation, contrib.PassageFareMode);
                dirty?.Add(gk);
            }
            if (contrib.FixtureAccess != null && fixtureEntries != null && fixtureAccess != null) {
                for (int i = 0; i < contrib.FixtureAccess.Length; i++) {
                    var (fk, front) = contrib.FixtureAccess[i];
                    if (!fixtureEntries.TryGetValue(fk, out var flist)) {
                        fixtureEntries[fk] = flist = new List<(string Id, long FrontCoord)>(1);
                    } else if (dirty != null) {
                        fixtureEntries[fk] = flist = new List<(string Id, long FrontCoord)>(flist);
                    }
                    flist.Add((contrib.Id, front));
                    fixtureAccess[fk] = front;
                    dirty?.Add(fk);
                }
            }
            if (contrib.ExitFloorCoords != null && exitFloorCounts != null) {
                for (int i = 0; i < contrib.ExitFloorCoords.Length; i++) {
                    long ek = contrib.ExitFloorCoords[i];
                    int prev = exitFloorCounts.TryGetValue(ek, out int c) ? c : 0;
                    exitFloorCounts[ek] = prev + 1;
                    if (prev == 0 && dirty != null) {
                        dirty.Add(ek);
                        Unpack3Half(ek, out int ex, out int ey, out int ez2);
                        dirty.Add(Pack3Half(ex, ey, ez2 - 2));
                    }
                }
            }
            if (contrib.PsdEdgeCoords != null && psdEdgeCounts != null) {
                for (int i = 0; i < contrib.PsdEdgeCoords.Length; i++) {
                    long pk = contrib.PsdEdgeCoords[i];
                    int prev = psdEdgeCounts.TryGetValue(pk, out int c) ? c : 0;
                    psdEdgeCounts[pk] = prev + 1;
                    if (prev == 0) dirty?.Add(pk);
                }
            }
            if (contrib.VirtualLandingCoords != null && virtualLandingCounts != null) {
                for (int i = 0; i < contrib.VirtualLandingCoords.Length; i++) {
                    long vk = contrib.VirtualLandingCoords[i];
                    int prev = virtualLandingCounts.TryGetValue(vk, out int c) ? c : 0;
                    virtualLandingCounts[vk] = prev + 1;
                    if (prev == 0 && dirty != null) {
                        dirty.Add(vk);
                        Unpack3Half(vk, out int vx, out int vy, out int vz2);
                        dirty.Add(Pack3Half(vx, vy, vz2 - 2));
                    }
                }
            }
            if (rampGrid != null && contrib.RampWalls != null && contrib.RampWalls.Length > 0) {
                AddRampWallsToGrid(contrib.RampWalls, rampGrid);
            }
        }

        static void RemoveModuleContributionFromShards(
            ModuleContribution contrib,
            Func<int, Dictionary<long, int>> writableObsShard,
            Dictionary<long, List<(string Id, int Rotation, double ExactRotation, int? FareMode)>> passageEntries,
            Dictionary<long, (int Rotation, double ExactRotation, int? FareMode)> passageLanes,
            Dictionary<long, List<(string Id, long FrontCoord)>> fixtureEntries,
            Dictionary<long, long> fixtureAccess,
            Dictionary<long, int> exitFloorCounts,
            Dictionary<long, int> psdEdgeCounts,
            Dictionary<long, int> virtualLandingCounts,
            HashSet<long> dirty) {
            for (int i = 0; i < contrib.ObstacleCoords.Length; i++) {
                long pk = contrib.ObstacleCoords[i];
                int sh = ObstacleShardOf(pk);
                var dict = writableObsShard(sh);
                if (dict.TryGetValue(pk, out int c)) {
                    if (c <= 1) {
                        dict.Remove(pk);
                        dirty?.Add(pk);
                    } else {
                        dict[pk] = c - 1;
                    }
                }
            }
            if (contrib.HasPassageLane) {
                long gk = contrib.PassageCoord;
                if (passageEntries.TryGetValue(gk, out var list)) {
                    if (dirty != null) passageEntries[gk] = list = new List<(string Id, int Rotation, double ExactRotation, int? FareMode)>(list);
                    for (int i = list.Count - 1; i >= 0; i--) {
                        if (string.Equals(list[i].Id, contrib.Id, StringComparison.Ordinal)) {
                            list.RemoveAt(i);
                            break;
                        }
                    }
                    if (list.Count == 0) {
                        passageEntries.Remove(gk);
                        passageLanes.Remove(gk);
                    } else {
                        var last = list[list.Count - 1];
                        passageLanes[gk] = (last.Rotation, last.ExactRotation, last.FareMode);
                    }
                    dirty?.Add(gk);
                }
            }
            if (contrib.FixtureAccess != null && fixtureEntries != null && fixtureAccess != null) {
                for (int i = 0; i < contrib.FixtureAccess.Length; i++) {
                    long fk = contrib.FixtureAccess[i].CellCoord;
                    if (fixtureEntries.TryGetValue(fk, out var flist)) {
                        if (dirty != null) fixtureEntries[fk] = flist = new List<(string Id, long FrontCoord)>(flist);
                        for (int k = flist.Count - 1; k >= 0; k--) {
                            if (string.Equals(flist[k].Id, contrib.Id, StringComparison.Ordinal)) {
                                flist.RemoveAt(k);
                                break;
                            }
                        }
                        if (flist.Count == 0) {
                            fixtureEntries.Remove(fk);
                            fixtureAccess.Remove(fk);
                        } else {
                            fixtureAccess[fk] = flist[flist.Count - 1].FrontCoord;
                        }
                        dirty?.Add(fk);
                    }
                }
            }
            if (contrib.ExitFloorCoords != null && exitFloorCounts != null) {
                for (int i = 0; i < contrib.ExitFloorCoords.Length; i++) {
                    long ek = contrib.ExitFloorCoords[i];
                    if (exitFloorCounts.TryGetValue(ek, out int c)) {
                        if (c <= 1) {
                            exitFloorCounts.Remove(ek);
                            if (dirty != null) {
                                dirty.Add(ek);
                                Unpack3Half(ek, out int ex, out int ey, out int ez2);
                                dirty.Add(Pack3Half(ex, ey, ez2 - 2));
                            }
                        } else {
                            exitFloorCounts[ek] = c - 1;
                        }
                    }
                }
            }
            if (contrib.PsdEdgeCoords != null && psdEdgeCounts != null) {
                for (int i = 0; i < contrib.PsdEdgeCoords.Length; i++) {
                    long pk = contrib.PsdEdgeCoords[i];
                    if (psdEdgeCounts.TryGetValue(pk, out int c)) {
                        if (c <= 1) {
                            psdEdgeCounts.Remove(pk);
                            dirty?.Add(pk);
                        } else {
                            psdEdgeCounts[pk] = c - 1;
                        }
                    }
                }
            }
            if (contrib.VirtualLandingCoords != null && virtualLandingCounts != null) {
                for (int i = 0; i < contrib.VirtualLandingCoords.Length; i++) {
                    long vk = contrib.VirtualLandingCoords[i];
                    if (virtualLandingCounts.TryGetValue(vk, out int c)) {
                        if (c <= 1) {
                            virtualLandingCounts.Remove(vk);
                            if (dirty != null) {
                                dirty.Add(vk);
                                Unpack3Half(vk, out int vx, out int vy, out int vz2);
                                dirty.Add(Pack3Half(vx, vy, vz2 - 2));
                            }
                        } else {
                            virtualLandingCounts[vk] = c - 1;
                        }
                    }
                }
            }
        }

        static void AddRampWallsToGrid(RampWall[] walls, Dictionary<long, List<RampWall>> grid) {
            for (int i = 0; i < walls.Length; i++) {
                var w = walls[i];
                int bx0 = ((int)Math.Floor(Math.Min(w.Ax, w.Bx) - 1.0)) >> RampBucketShift;
                int bx1 = ((int)Math.Floor(Math.Max(w.Ax, w.Bx) + 1.0)) >> RampBucketShift;
                int by0 = ((int)Math.Floor(Math.Min(w.Ay, w.By) - 1.0)) >> RampBucketShift;
                int by1 = ((int)Math.Floor(Math.Max(w.Ay, w.By) + 1.0)) >> RampBucketShift;
                for (int bx = bx0; bx <= bx1; bx++) {
                    for (int by = by0; by <= by1; by++) {
                        long bk = PackBucket2(bx, by);
                        if (!grid.TryGetValue(bk, out var list)) grid[bk] = list = new List<RampWall>(2);
                        list.Add(w);
                    }
                }
            }
        }

        static void CollectRampWallBuckets(RampWall[] walls, HashSet<long> buckets) {
            for (int i = 0; i < walls.Length; i++) {
                var w = walls[i];
                int bx0 = ((int)Math.Floor(Math.Min(w.Ax, w.Bx) - 1.0)) >> RampBucketShift;
                int bx1 = ((int)Math.Floor(Math.Max(w.Ax, w.Bx) + 1.0)) >> RampBucketShift;
                int by0 = ((int)Math.Floor(Math.Min(w.Ay, w.By) - 1.0)) >> RampBucketShift;
                int by1 = ((int)Math.Floor(Math.Max(w.Ay, w.By) + 1.0)) >> RampBucketShift;
                for (int bx = bx0; bx <= bx1; bx++) {
                    for (int by = by0; by <= by1; by++) {
                        buckets.Add(PackBucket2(bx, by));
                    }
                }
            }
        }

        static int AddServer(StationWalkGraph graph, StationServerFact server) {
            server.Id = graph.Servers.Count;
            graph.Servers.Add(server);
            return server.Id;
        }

        static double Pow2(double v) => v * v;

        static StationWalkGraphOptions CloneOptions(StationWalkGraphOptions src) =>
            src == null
                ? new StationWalkGraphOptions()
                : new StationWalkGraphOptions {
                    ZoneBarriers = src.ZoneBarriers,
                    GroundMargin = src.GroundMargin,
                    IncludeGround = src.IncludeGround,
                    UnknownFloorSpeed = src.UnknownFloorSpeed,
                };
    }
}

using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;

namespace Metro.Sim {
    // The station walk graph — a port of `buildGraph` in game/src/sim/station.ts,
    // bounded to the traversal this packet can prove (plan 11 C1).
    //
    // **Built from the committed document, never from a saved route.** Every node is
    // a walkable cell the document says exists; every edge is a walk, a ride or a
    // lift the document's own modules describe. No Zoo ID, no fixed graph index, no
    // route prefix: a different save produces a different graph, and a save whose
    // floor does not connect produces islands. What the port covers today, and what
    // it does not, is listed by `StationWalkGraphBuilder.Unported(document)` — the
    // integration reports the list instead of quietly walking a shorter station.
    //
    // Ported: the effective cell list (authored records + the generated street
    // window, including authored grade holes), which solid cells are walkable (no
    // solid above, walkable floor finish), the obstacle families that make a whole
    // cell non-walkable (fence, psd-end, tvm, vending, shelf, road footprint, pillar
    // column, solid stair block, booth counter, gate with no lane, lift shaft,
    // walkway belt), gate policy/servers, 4-neighbour walking plus the clear 2×2
    // diagonal rule, straight escalator/walkway rides with their balustrade walls,
    // straight single-flight stairs (both directions), exit links, platform edges
    // with their door servers, and node/zone/speed facts.
    //
    // Unported and reported: module-derived grade openings (ramp carve, exit pad,
    // street-level track), exit head-house wall planes, walking through a walkway's
    // belt, turning/multi-flight stairs (`cfg.flights`), lift landing rows and lift
    // edges, fixture access for benches/cubicles/sinks, canopy/hanger/AC/electrical
    // post cells, lane-mate rails on wide stairs, crowd ramp-body clearance, and the
    // live zone-barrier gate-direction rule (it needs `ZONES`/`crossingDir`; the
    // option exists and defaults off, which is the shipped `ZONE_LINES_BLOCK`).
    public enum WalkEdgeKind { Walk = 0, Escalator = 1, Stair = 2, Lift = 3, Walkway = 4 }

    /// <summary>One capacity-limited thing a route queues at or rides (a port of the source <c>ServerDef</c>'s stable half).</summary>
    public sealed class StationServerFact {
        public int Id;
        public string Kind = "";
        public string Label = "";
        public int Node = -1;
        /// <summary>Where a ride lets out, or -1 for an in-place server.</summary>
        public int ExitNode = -1;
        /// <summary>Service rate, pax/s.</summary>
        public double Rate;
        /// <summary>Ride time, seconds (vertical modules only).</summary>
        public double Ride;
        public int Batch = 1;
        public int Cycle;
        /// <summary>A gate's policy: -1 exit only, 0 both, 1 entry only.</summary>
        public int GateMode, GateRotation;
        public double GateExactRotation;
        public StationRidePath RidePath;
        public int RideColumns;
        public bool RideReverse;
        /// <summary>Number of stair flights represented by this edge (1 = straight, 2+ = turning/switchback).</summary>
        public int StairFlights = 1;
        /// <summary>Live queue length (0 until the crowd is ported; never invented).</summary>
        public int QueueCount;
        public int Served;
        /// <summary>A lift shaft's stops, bottom → top, and their floor heights.</summary>
        public int[] LiftStops;
        public double[] LiftStopZ;
        /// <summary>Stable activity-stop id for <c>Kind == "stop"</c> servers.</summary>
        public string StopId = "";
    }

    public sealed class StationPlatformFact {
        public string Id = "", Name = "", Line = "", Dir = "", Side = "";
        public int[] Doors = Array.Empty<int>();
        public int[] Cells = Array.Empty<int>();
    }

    public sealed class StationExitFact {
        public string Id = "", Name = "";
        public int Node = -1;
        public bool Closed;
        public bool HasInRate;
        public double InRate;
    }

    /// <summary>One built walk graph. Arrays are indexed by node id; edges are per-node lists in insertion order.</summary>
    public sealed class StationWalkGraph {
        public int NodeCount;
        public string[] NodeKey = Array.Empty<string>();
        public double[] NodeX = Array.Empty<double>(), NodeY = Array.Empty<double>(), NodeZ = Array.Empty<double>();
        public double[] NodeSpeed = Array.Empty<double>();
        public int[] NodeZone = Array.Empty<int>();
        Dictionary<string, int> lazyNodeIndex;
        public Dictionary<string, int> NodeIndex => EnsureNodeIndex();
        internal Dictionary<long, int>[] NodeShards;
        public SimPlanIndex PlanNodeIndex;
        public Dictionary<long, int> PlanNodeByKey;
        internal int[] WalkComponent;
        internal Dictionary<int, int> CondensationMap;
        internal ulong[][] CondensationReachStandard;
        internal ulong[][] CondensationReachStepFree;
        public IList<int[]> AdjTo = new List<int[]>();
        public IList<double[]> AdjCost = new List<double[]>();
        public IList<int[]> AdjKind = new List<int[]>();
        public IList<int[]> AdjServer = new List<int[]>();
        internal int[][] AdjToRaw;
        internal double[][] AdjCostRaw;
        internal int[][] AdjKindRaw;
        internal int[][] AdjServerRaw;
        public readonly List<StationServerFact> Servers = new List<StationServerFact>();
        public readonly Dictionary<int, int> ServerForNode = new Dictionary<int, int>();
        internal readonly Dictionary<int, (int Dx, int Dy)> ScreeningDirections = new Dictionary<int, (int Dx, int Dy)>();
        public readonly Dictionary<int, List<StationStaffDoorLink>> StaffDoorLinks = new Dictionary<int, List<StationStaffDoorLink>>();
        public bool IsScreeningNode(int node) => ScreeningDirections.ContainsKey(node);
        internal double ScreeningWalkFactor(int from, int to) =>
            ScreeningDirections.ContainsKey(from) || ScreeningDirections.ContainsKey(to) ? StationWalkGraphBuilder.ScreeningWalkFactor : 1.0;
        public readonly List<StationPlatformFact> Platforms = new List<StationPlatformFact>();
        public readonly List<StationExitFact> Exits = new List<StationExitFact>();
        public readonly List<StationActivityStopFact> Stops = new List<StationActivityStopFact>();
        public int MinX, MinY, MaxX, MaxY;
        /// <summary>The station's own walkable floor, m² — one node is one square metre, street excluded.</summary>
        public double StationArea;
        public int[] LevelsZ = Array.Empty<int>();
        /// <summary>Whether this graph was built with §4.5 fare-zone barriers enforced.</summary>
        public bool ZoneBarriers;
        /// <summary>Family names present in the document that this build does not traverse.</summary>
        public string[] Unported = Array.Empty<string>();

        public static string CellKey(int x, int y, int z) => x + "," + y + "," + z;

        public static string CellKeyHalf(int x, int y, int z2) {
            if ((z2 & 1) == 0) return x + "," + y + "," + (z2 / 2);
            return x + "," + y + "," + (z2 * 0.5).ToString("0.0", CultureInfo.InvariantCulture);
        }

        Dictionary<string, int> EnsureNodeIndex() {
            if (lazyNodeIndex != null) return lazyNodeIndex;
            var dict = new Dictionary<string, int>(NodeCount, StringComparer.Ordinal);
            if (NodeKey != null) {
                int len = Math.Min(NodeCount, NodeKey.Length);
                for (int i = 0; i < len; i++) {
                    if (NodeKey[i] != null) dict[NodeKey[i]] = i;
                }
            }
            lazyNodeIndex = dict;
            return dict;
        }

        public bool TryNodeHalf(int x, int y, int z2, out int node) {
            if (NodeShards != null) {
                long pk = StationWalkGraphWorkspace.Pack3Half(x, y, z2);
                return NodeShards[StationWalkGraphWorkspace.ShardOf(pk)].TryGetValue(pk, out node);
            }
            return EnsureNodeIndex().TryGetValue(CellKeyHalf(x, y, z2), out node);
        }

        public bool TryNode(int x, int y, int z, out int node) => TryNodeHalf(x, y, z * 2, out node);

        /// <summary>Resolve a world `(wx, wy)` point on integer floor `floorZ` to its graph node, supporting oriented `plan` floors.</summary>
        public bool TryNodeAtWorld(double wx, double wy, int floorZ, out int node) {
            if (PlanNodeIndex == null) return TryNode((int)Math.Floor(wx), (int)Math.Floor(wy), floorZ, out node);
            var hit = PlanNodeIndex.EntryAt(wx, wy, floorZ, 1e-4);
            if (hit != null) {
                if (PlanNodeByKey != null) {
                    if (PlanNodeByKey.TryGetValue(hit.Key, out node)) return true;
                } else if (NodeShards != null && NodeShards[StationWalkGraphWorkspace.ShardOf(hit.Key)].TryGetValue(hit.Key, out node)) {
                    return true;
                }
            }
            int gx = (int)Math.Floor(wx), gy = (int)Math.Floor(wy);
            if (PlanNodeIndex.HasPlanAt(gx, gy, floorZ)) {
                node = -1;
                return false;
            }
            return TryNode(gx, gy, floorZ, out node);
        }

        public bool TryNodeAtWorldHalf(double wx, double wy, int floorZ2, out int node) {
            if ((floorZ2 & 1) == 0 && PlanNodeIndex != null) {
                return TryNodeAtWorld(wx, wy, floorZ2 / 2, out node);
            }
            return TryNodeHalf((int)Math.Floor(wx), (int)Math.Floor(wy), floorZ2, out node);
        }

        public bool TryNode(string key, out int node) {
            if (NodeShards != null && TryParseCellKeyHalf(key, out int x, out int y, out int z2)) {
                long pk = StationWalkGraphWorkspace.Pack3Half(x, y, z2);
                return NodeShards[StationWalkGraphWorkspace.ShardOf(pk)].TryGetValue(pk, out node);
            }
            if (string.IsNullOrEmpty(key)) { node = -1; return false; }
            return EnsureNodeIndex().TryGetValue(key, out node);
        }

        static bool TryParseCellKeyHalf(string key, out int x, out int y, out int z2) {
            x = y = z2 = 0;
            if (string.IsNullOrEmpty(key)) return false;
            int c1 = key.IndexOf(',');
            if (c1 <= 0) return false;
            int c2 = key.IndexOf(',', c1 + 1);
            if (c2 <= c1 + 1 || key.IndexOf(',', c2 + 1) >= 0) return false;
            return TryParseIntSlice(key, 0, c1, out x) &&
                   TryParseIntSlice(key, c1 + 1, c2, out y) &&
                   TryParseHalfIntSlice(key, c2 + 1, key.Length, out z2);
        }

        static bool TryParseHalfIntSlice(string s, int start, int end, out int z2) {
            z2 = 0;
            if (start >= end) return false;
            int dot = s.IndexOf('.', start, end - start);
            if (dot < 0) {
                if (!TryParseIntSlice(s, start, end, out int whole)) return false;
                z2 = whole * 2;
                return true;
            }
            if (dot + 2 != end || s[dot + 1] != '5') return false;
            bool neg = s[start] == '-';
            int intStart = neg ? start + 1 : start;
            if (intStart >= dot) return false;
            if (!TryParseIntSlice(s, intStart, dot, out int mag) || mag < 0) return false;
            z2 = neg ? -(mag * 2 + 1) : (mag * 2 + 1);
            return true;
        }

        static bool TryParseIntSlice(string s, int start, int end, out int val) {
            val = 0;
            if (start >= end) return false;
            bool neg = false;
            int i = start;
            if (s[i] == '-') { neg = true; i++; if (i >= end) return false; }
            long acc = 0;
            for (; i < end; i++) {
                char ch = s[i];
                if (ch < '0' || ch > '9') return false;
                acc = acc * 10 + (ch - '0');
                if (acc > int.MaxValue) return false;
            }
            val = neg ? -(int)acc : (int)acc;
            return true;
        }

        /// <summary>
        /// Exact O(1) reachability query over undirected <c>Walk</c> components and vertical
        /// condensation bitsets. Returns true conservatively when no component index was built.
        /// </summary>
        public bool CanReach(int start, int goal, bool stepFree = false) {
            if (start < 0 || goal < 0 || start >= NodeCount || goal >= NodeCount) return false;
            if (start == goal) return true;
            if (WalkComponent == null || start >= WalkComponent.Length || goal >= WalkComponent.Length) return true;
            int cs = WalkComponent[start];
            int cg = WalkComponent[goal];
            if (cs == cg && cs != 0) return true;
            var map = CondensationMap;
            var reach = stepFree ? CondensationReachStepFree : CondensationReachStandard;
            if (map == null || reach == null || reach.Length == 0) return false;
            if (!map.TryGetValue(cs, out int ds) || !map.TryGetValue(cg, out int dg)) return false;
            if (ds < 0 || ds >= reach.Length) return false;
            var bits = reach[ds];
            int word = dg >> 6;
            return bits != null && word < bits.Length && (bits[word] & (1UL << (dg & 63))) != 0;
        }

        /// <summary>Total cost of a path of node ids, or NaN when an edge is missing.</summary>
        public double PathCost(IReadOnlyList<int> path) {
            double total = 0;
            for (int i = 1; i < path.Count; i++) {
                double best = double.PositiveInfinity;
                int from = path[i - 1], to = path[i];
                for (int e = 0; e < AdjTo[from].Length; e++) if (AdjTo[from][e] == to && AdjCost[from][e] < best) best = AdjCost[from][e];
                if (double.IsPositiveInfinity(best)) return double.NaN;
                total += best;
            }
            return total;
        }
    }

    public sealed class StationWalkGraphOptions {
        /// <summary>§4.5's fare line. The shipped `ZONE_LINES_BLOCK` is off while the demo's paint is unfinished.</summary>
        public bool ZoneBarriers;
        /// <summary>How far past the station's content the generated street reaches (`GROUND_MARGIN`).</summary>
        public double GroundMargin = 16;
        /// <summary>Materialise the virtual street plane. Off gives the authored station floor only.</summary>
        public bool IncludeGround = true;
        /// <summary>Floor-speed multiplier for a cell whose finish the document did not resolve (concrete).</summary>
        public double UnknownFloorSpeed = 0.9;
    }

    public static class StationWalkGraphBuilder {
        // Mirrors game/src/sim/constants.ts.
        public const double WalkSpeed = 1.34;
        internal const double ScreeningWalkFactor = 0.55;
        internal const double PsdEdgeAlongCost = 2.0;
        internal const double PsdEdgeTouchCost = 1.25;

        internal static double PsdWalkCostMultiplier(bool fromPsd, bool toPsd) {
            if (fromPsd && toPsd) return PsdEdgeAlongCost;
            if (fromPsd || toPsd) return PsdEdgeTouchCost;
            return 1.0;
        }
        public const double EscalatorSpeed = 0.5;
        public const double StairSpeed = 1.0;
        public const double WalkwaySpeed = WalkSpeed + 0.5;
        public const double EscalatorBand = 0.68;
        public const double EscalatorBalustrade = 0.82;
        public const double EscalatorSkirtInset = 0.08;
        public const double EscalatorWideBodyInset = 0.08;
        public const double EscalatorWideBalustradeInset = 0.62;
        public const double EscalatorTripleBalustradeInset = 0.96;

        internal static double EscalatorBalustradeHalf(string type, int widthBlocks) {
            int w = Math.Max(1, widthBlocks);
            // Wide (>= 2 m) escalators have thickened outer casings outside their recessed glass
            // balustrades; place the side wall at the outer shell (`escalatorWallWidth`) so landing
            // nodes remain clear while external walkers stay off the casing.
            return string.Equals(type, "escalator", StringComparison.Ordinal) && w >= 2
                ? (w - EscalatorWideBodyInset) * 0.5
                : (EscalatorBalustrade + (w - 1) - 2 * EscalatorSkirtInset) * 0.5;
        }
        public const double EscalatorRate = 0.5 / 0.4;
        public const double WalkwayRate = WalkwaySpeed / 0.8;
        public const double GateRate = 25.0 / 60.0;
        public const double StairRateUp = 75.0 / 60.0;
        public const double StairRateDown = 90.0 / 60.0;
        public const int GroundZ = 0;
        public const int ZoneOutside = 1;

        /// <summary>Paid-side zone roles: paid (3), platform (4), restricted (5).</summary>
        public static bool IsPaidZone(int zone) => zone >= 3 && zone <= 5;

        /// <summary>Unpaid-side zone roles: none (0), outside (1), unpaid (2).</summary>
        public static bool IsUnpaidZone(int zone) => !IsPaidZone(zone);

        /// <summary>
        /// Fare-line crossing direction from <paramref name="fromZone"/> to <paramref name="toZone"/>:
        /// +1 entering paid, -1 leaving paid, 0 same-side relabel (no crossing).
        /// </summary>
        public static int CrossingDir(int fromZone, int toZone) {
            bool fromPaid = IsPaidZone(fromZone);
            bool toPaid = IsPaidZone(toZone);
            if (fromPaid == toPaid) return 0;
            return toPaid ? 1 : -1;
        }

        /// <summary>Emit cells covered by a road (exact oriented OBB for angled roads, full AABB for cardinal roads).</summary>
        internal static void RoadBlockedCells(StationModuleFact module, Action<int, int, int> emit) {
            int w = Math.Max(1, module.Width);
            int d = Math.Max(1, module.Depth);
            if (!module.HasRoadEndpoints ||
                Math.Abs(module.RoadToX - module.RoadFromX) <= 1e-6 ||
                Math.Abs(module.RoadToY - module.RoadFromY) <= 1e-6) {
                for (int x = module.X; x < module.X + w; x++)
                    for (int y = module.Y; y < module.Y + d; y++)
                        emit(x, y, module.Z);
                return;
            }
            double dx = module.RoadToX - module.RoadFromX;
            double dy = module.RoadToY - module.RoadFromY;
            double centerLen = Math.Sqrt(dx * dx + dy * dy);
            if (centerLen < 1e-6) return;
            double alongX = dx / centerLen, alongY = dy / centerLen;
            double acrossX = alongY, acrossY = -alongX;
            double roadW = module.RoadWidth > 0 ? module.RoadWidth : Math.Min(w, d);
            double half = roadW * 0.5;
            double originX = module.RoadFromX - alongX * half - acrossX * half;
            double originY = module.RoadFromY - alongY * half - acrossY * half;
            double length = centerLen + roadW;
            for (int x = module.X; x < module.X + w; x++) {
                for (int y = module.Y; y < module.Y + d; y++) {
                    double rx = (x + 0.5) - originX;
                    double ry = (y + 0.5) - originY;
                    double u = rx * acrossX + ry * acrossY;
                    double v = rx * alongX + ry * alongY;
                    if (u >= 0 && u < roadW && v >= 0 && v < length) emit(x, y, module.Z);
                }
            }
        }

        /// <summary>Whether a gate with <paramref name="mode"/> (-1 out, 0 both, +1 in) allows <paramref name="dir"/>.</summary>
        public static bool GateAllows(int mode, int dir) =>
            dir == 0 || mode == 0 || (mode > 0 ? dir == 1 : dir == -1);

        /// <summary>Whether a gate lane (<paramref name="lane"/> = committed two-way direction) admits <paramref name="dir"/>.</summary>
        public static bool GateLaneAllows(int mode, int lane, int dir) =>
            mode == 0 ? (lane == 0 || dir == 0 || dir == lane) : GateAllows(mode, dir);

        /// <summary>
        /// Infers the fare-crossing direction when approaching <paramref name="gateNode"/> from
        /// <paramref name="fromNode"/> by scanning the gate's outgoing neighbours (mirrors <c>station.ts:gateApproach</c>).
        /// </summary>
        public static int GateApproach(StationWalkGraph graph, int fromNode, int gateNode) {
            if (graph == null || fromNode < 0 || gateNode < 0 ||
                fromNode >= graph.NodeCount || gateNode >= graph.NodeCount) return 0;
            int fromZone = graph.NodeZone[fromNode];
            var outs = graph.AdjToRaw != null ? graph.AdjToRaw[gateNode] : graph.AdjTo[gateNode];
            for (int e = 0; e < outs.Length; e++) {
                int nb = outs[e];
                if ((uint)nb >= (uint)graph.NodeCount) continue;
                int dir = CrossingDir(fromZone, graph.NodeZone[nb]);
                if (dir != 0) return dir;
            }
            return 0;
        }

        internal static bool GateStepAllowed(bool fromGate, int fromMode,
            bool toGate, int toMode, int fromZone, int toZone, bool zoneBarriers) {
            if (!zoneBarriers) return true;
            int dir = CrossingDir(fromZone, toZone);
            if (dir == 0) return true;
            if (fromGate && GateAllows(fromMode, dir)) return true;
            if (toGate && GateAllows(toMode, dir)) return true;
            return false;
        }

        internal static bool CrossesFareLine(int fromZone, int toZone) =>
            CrossingDir(fromZone, toZone) != 0;

        // The arch passes one-way along local -y -> +y, rotated counter-clockwise by rot.
        public static (int Dx, int Dy) DetectorForward(int rotation) {
            switch (((rotation % 4) + 4) % 4) {
                case 1: return (-1, 0);
                case 2: return (0, -1);
                case 3: return (1, 0);
                default: return (0, 1);
            }
        }

        public static void DetectorForward(double rotation, out double fx, out double fy) =>
            StationBlockAxis.RotateLocal(rotation, 0.0, 1.0, out fx, out fy);

        internal static bool AlongDetectorDirection(int rotation, int dx, int dy) {
            var (fx, fy) = DetectorForward(rotation);
            return dx == fx && dy == fy;
        }

        internal static bool AlongDetectorDirection(double rotation, double dx, double dy) {
            double len = Math.Sqrt(dx * dx + dy * dy);
            if (len < 1e-4) return false;
            DetectorForward(rotation, out double fx, out double fy);
            return (dx * fx + dy * fy) / len > 0.7;
        }

        /// <summary>
        /// Directional one-way turnstiles enforce their physical travel axis (`in` = +1: local -y -&gt; +y,
        /// `out` = -1: local +y -&gt; -y) regardless of whether zone barriers are enabled; two-way (`both` = 0) allows any step.
        /// </summary>
        public static bool AlongGateDirection(int rotation, int fareMode, int dx, int dy) {
            var (fx, fy) = DetectorForward(rotation);
            if (fareMode == 0) return (dx == fx && dy == fy) || (dx == -fx && dy == -fy);
            return fareMode > 0 ? (dx == fx && dy == fy) : (dx == -fx && dy == -fy);
        }

        public static bool AlongGateDirection(double rotation, int fareMode, double dx, double dy) {
            double len = Math.Sqrt(dx * dx + dy * dy);
            if (len < 1e-4) return false;
            DetectorForward(rotation, out double fx, out double fy);
            double dot = (dx * fx + dy * fy) / len;
            if (fareMode == 0) return Math.Abs(dot) > 0.7;
            return fareMode > 0 ? dot > 0.7 : dot < -0.7;
        }

        /// <summary>
        /// Physical crossing sign along a turnstile's passage axis: +1 for local -y -&gt; +y,
        /// -1 for local +y -&gt; -y, 0 if perpendicular or stationary.
        /// </summary>
        public static int GatePhysicalDir(int rotation, int dx, int dy) {
            var (fx, fy) = DetectorForward(rotation);
            int dot = dx * fx + dy * fy;
            return dot > 0 ? 1 : dot < 0 ? -1 : 0;
        }

        public static int GatePhysicalDir(double rotation, double dx, double dy) {
            DetectorForward(rotation, out double fx, out double fy);
            double dot = dx * fx + dy * fy;
            return dot > 1e-5 ? 1 : dot < -1e-5 ? -1 : 0;
        }

        public static StationWalkGraphWorkspace BuildWorkspace(StationSessionDocument document, StationWalkGraphOptions options = null) =>
            StationWalkGraphWorkspace.Build(document, options);

        public static StationWalkGraphWorkspace.StagedResult StageCellDelta(
            StationWalkGraphWorkspace workspace,
            StationSessionDocument nextDocument,
            StationSessionDelta delta,
            StationWalkGraphScratchSlot scratchSlot = null) =>
            workspace.StageCellDelta(nextDocument, delta, scratchSlot);

        public static StationWalkGraph Build(StationSessionDocument document, StationWalkGraphOptions options = null) {
            if (document == null) throw new ArgumentNullException(nameof(document));
            options = options ?? new StationWalkGraphOptions();
            var graph = new StationWalkGraph { ZoneBarriers = options.ZoneBarriers };
            var unported = new List<string>();
            var docCells = document.EnsureCells();

            // ---- effective cells: authored records first, then the generated street, then virtual stair landings, then exit pads.
            var cells = new List<CellShape>();
            var authoredAtGrade = new HashSet<long>();
            var authoredCoords = new HashSet<string>(StringComparer.Ordinal);
            var authoredSolid = new HashSet<string>(StringComparer.Ordinal);
            foreach (var cell in docCells) {
                if (cell.Z == GroundZ) authoredAtGrade.Add(Pack(cell.X, cell.Y));
                string ck = StationWalkGraph.CellKey(cell.X, cell.Y, cell.Z);
                authoredCoords.Add(ck);
                if (cell.Solid) authoredSolid.Add(ck);
                cells.Add(new CellShape {
                    X = cell.X, Y = cell.Y, Z2 = cell.Z * 2, Solid = cell.Solid, Zone = cell.Zone,
                    Speed = double.IsNaN(cell.Speed) ? options.UnknownFloorSpeed : cell.Speed,
                    Axis = cell.Axis, Plan = cell.Plan, Patches = cell.Patches,
                });
            }
            if (options.IncludeGround) AppendGround(cells, document, options, authoredAtGrade, docCells);
            AppendVirtualStairLandings(cells, document, options);
            AppendExitFloors(cells, document, options, authoredCoords);

            var solid = new HashSet<string>(StringComparer.Ordinal);
            foreach (var cell in cells) if (cell.Solid) solid.Add(StationWalkGraph.CellKeyHalf(cell.X, cell.Y, cell.Z2));
            var planIdx = SimPlanIndex.Build(docCells);
            var planNodeByKey = planIdx != null ? new Dictionary<long, int>() : null;

            // ---- exclusions: a whole cell that is not walkable even though it is solid.
            var passageLanes = new Dictionary<string, (int Rotation, double ExactRotation, int? FareMode)>(StringComparer.Ordinal);
            var fixtureAccess = new Dictionary<string, string>(StringComparer.Ordinal);
            var fixturePairs = new List<(int X, int Y, int Z, int FrontX, int FrontY, int FrontZ)>(4);
            var gateWallCells = new HashSet<string>(StringComparer.Ordinal);
            var fenceCells = new HashSet<string>(StringComparer.Ordinal);
            var boothCells = new HashSet<string>(StringComparer.Ordinal);
            var liftCells = new HashSet<string>(StringComparer.Ordinal);
            foreach (var module in document.Modules) {
                string key = StationWalkGraph.CellKey(module.X, module.Y, module.Z);
                switch (module.Type) {
                    case "gate":
                        if (module.GateHasLane) passageLanes[key] = (module.Rot, module.EffectiveRotation, module.GateDir);
                        else gateWallCells.Add(key);
                        break;
                    case "metal-detector":
                        passageLanes[key] = (module.Rot, module.EffectiveRotation, null);
                        break;
                    case "fence":
                        fenceCells.Add(key);
                        break;
                    case "psd-end":
                        if (module.Variant != "cover") fenceCells.Add(key);
                        break;
                    case "tvm":
                        fenceCells.Add(key);
                        break;
                    case "vending":
                        FixtureRunBlockedCells(module, (x, y, z) =>
                            fenceCells.Add(StationWalkGraph.CellKey(x, y, z)));
                        break;
                    case "checkout":
                    case "shelf":
                    case "xray-scanner":
                    case "desk" when module.Variant == "screening":
                        FixtureRunBlockedCells(module, (x, y, z) =>
                            fenceCells.Add(StationWalkGraph.CellKey(x, y, z)));
                        break;
                    case "road":
                        RoadBlockedCells(module, (x, y, z) =>
                            fenceCells.Add(StationWalkGraph.CellKey(x, y, z)));
                        break;
                    case "pillar":
                        for (int z = module.Z; z < module.Z + Math.Max(1, module.Height); z++)
                            fenceCells.Add(StationWalkGraph.CellKey(module.X, module.Y, z));
                        break;
                    case "stair":
                        if (module.Block) fenceCells.Add(key);
                        // A turning stair's middle landing is a model-owned walkable cell
                        // (`stairTurnCells`), and its flights carry their own walls; neither is
                        // ported, so the family is reported rather than half-walked.
                        if (module.RidePath == null && module.HasEndpoints && Math.Abs(module.ToZ - module.FromZ) > 0) unported.Add("stair-flights:" + module.Id);
                        break;
                    case "booth": {
                        int w = Math.Max(1, module.Width), h = Math.Max(1, module.Depth);
                        for (int dx = 0; dx < w; dx++) {
                            for (int dy = 0; dy < h; dy++) {
                                StationBlockAxis.AxisStep(module.X, module.Y, module.Z, module.Axis, dx, dy, out int bx, out int by);
                                boothCells.Add(StationWalkGraph.CellKey(bx, by, module.Z));
                            }
                        }
                        break;
                    }
                    case "lift": {
                        LiftBlockedCells(module, (bx, by, bz) =>
                            liftCells.Add(StationWalkGraph.CellKey(bx, by, bz)));
                        unported.Add("lift-stops:" + module.Id);
                        break;
                    }
                    case "escalator":
                        if (module.HasEndpoints) {
                            EscalatorBlockedLowerCells(module, (bx, by, bz) =>
                                fenceCells.Add(StationWalkGraph.CellKey(bx, by, bz)));
                        }
                        break;
                    case "walkway":
                        // The belt is ridden, not walked; its interior cells are not nodes. The
                        // covered-cell helper is not ported, so the family is reported.
                        unported.Add("walkway-belt:" + module.Id);
                        break;
                    case "bench":
                    case "cubicle":
                    case "sink":
                        fixturePairs.Clear();
                        StationActivityStops.FixtureAccessPairs(module, fixturePairs);
                        for (int fp = 0; fp < fixturePairs.Count; fp++) {
                            var pair = fixturePairs[fp];
                            fixtureAccess[StationWalkGraph.CellKey(pair.X, pair.Y, pair.Z)] =
                                StationWalkGraph.CellKey(pair.FrontX, pair.FrontY, pair.FrontZ);
                        }
                        break;
                    case "roof":
                        // A canopy's posts stand on their own cells; `canopyPostCells` is not
                        // ported, so those cells stay walkable until it is. Reported by name.
                        if (module.Variant == "canopy") unported.Add("canopy-posts:" + module.Id);
                        break;
                    case "hanger":
                        unported.Add("hanger-posts:" + module.Id);
                        break;
                    case "ac-unit":
                    case "electrical-cabinet":
                        unported.Add("floor-decor:" + module.Id);
                        break;
                    case "exit":
                        break;
                }
            }

            var glassCurtainSeams = ComputeGlassCurtainBarriers(document.Modules, out var glassCenterCells, out var rotatedGlassWalls);
            if (glassCenterCells != null) {
                foreach (var pk in glassCenterCells) {
                    StationWalkGraphWorkspace.Unpack3Half(pk, out int gx, out int gy, out int gz2);
                    fenceCells.Add(StationWalkGraph.CellKey(gx, gy, gz2 / 2));
                }
            }

            // ---- nodes: a solid cell with nothing solid above it and a walkable floor.
            var keys = new List<string>();
            var cellXs = new List<int>();
            var cellYs = new List<int>();
            var nodeCells = new List<CellShape>();
            var xs = new List<double>();
            var ys = new List<double>();
            var zs = new List<double>();
            var speeds = new List<double>();
            var zones = new List<int>();
            var levelSet = new SortedSet<int>();
            double stationArea = 0;
            int minX = int.MaxValue, minY = int.MaxValue, maxX = int.MinValue, maxY = int.MinValue;
            var zoneTileIndex = BuildZoneTileLookup(document.ZoneTiles);
            foreach (var cell in cells) {
                if (!cell.Solid) continue;
                if (cell.Patches != null && cell.Patches.Length == 0) continue;
                bool cellHasPlan = cell.Plan != null && cell.Plan.Length >= 6;
                double cx = cell.X + 0.5, cy = cell.Y + 0.5;
                if (cellHasPlan) {
                    var c = StationBlockPlans.CellWorldCentroid(cell.X, cell.Y, cell.Plan, cell.Patches);
                    cx = c.X; cy = c.Y;
                }
                bool needPlanAboveCheck = planIdx != null && (cell.Z2 & 1) == 0 && (cellHasPlan || planIdx.HasPlanNear(cell.X, cell.Y, cell.Z2 / 2 + 1));
                if (!needPlanAboveCheck) {
                    if (solid.Contains(StationWalkGraph.CellKeyHalf(cell.X, cell.Y, cell.Z2 + 2))) continue;
                } else {
                    int aboveZ = cell.Z2 / 2 + 1;
                    if (planIdx.EntryAt(cx, cy, aboveZ, 1e-4) != null) continue;
                    int ax = (int)Math.Floor(cx), ay = (int)Math.Floor(cy);
                    if (!planIdx.HasPlanAt(ax, ay, aboveZ) && solid.Contains(StationWalkGraph.CellKey(ax, ay, aboveZ))) continue;
                }
                if (cell.Speed <= 0) continue;
                string key = StationWalkGraph.CellKeyHalf(cell.X, cell.Y, cell.Z2);
                if (graph.NodeIndex.ContainsKey(key)) continue;
                if (boothCells.Contains(key) || fenceCells.Contains(key) || gateWallCells.Contains(key) ||
                    liftCells.Contains(key)) continue;
                int id = keys.Count;
                graph.NodeIndex[key] = id;
                if (planNodeByKey != null && cellHasPlan && (cell.Z2 & 1) == 0) {
                    planNodeByKey[StationWalkGraphWorkspace.Pack3(cell.X, cell.Y, cell.Z2 / 2)] = id;
                }
                if (passageLanes.TryGetValue(key, out var lane) && !lane.FareMode.HasValue)
                    graph.ScreeningDirections[id] = DetectorForward(lane.Rotation);
                keys.Add(key);
                cellXs.Add(cell.X);
                cellYs.Add(cell.Y);
                nodeCells.Add(cell);
                xs.Add(cx);
                ys.Add(cy);
                zs.Add(cell.Z2 * 0.5 + 1.0);
                speeds.Add(cell.Speed);
                int zone = cell.Zone;
                if (zoneTileIndex != null && (cell.Z2 & 1) == 0 &&
                    TryResolveZoneTile(zoneTileIndex, cx, cy, cell.Z2 / 2, out int overrideZone)) {
                    zone = overrideZone;
                }
                zones.Add(zone);
                if (zone != ZoneOutside) stationArea++;
                if ((cell.Z2 & 1) == 0) levelSet.Add(cell.Z2 / 2);
                if (cell.X < minX) minX = cell.X;
                if (cell.Y < minY) minY = cell.Y;
                if (cell.X > maxX) maxX = cell.X;
                if (cell.Y > maxY) maxY = cell.Y;
            }
            graph.NodeCount = keys.Count;
            graph.NodeKey = keys.ToArray();
            graph.NodeX = xs.ToArray();
            graph.NodeY = ys.ToArray();
            graph.NodeZ = zs.ToArray();
            graph.NodeSpeed = speeds.ToArray();
            graph.NodeZone = zones.ToArray();
            graph.StationArea = stationArea;
            graph.MinX = minX == int.MaxValue ? 0 : minX;
            graph.MinY = minY == int.MaxValue ? 0 : minY;
            graph.MaxX = maxX == int.MinValue ? 0 : maxX;
            graph.MaxY = maxY == int.MinValue ? 0 : maxY;
            graph.LevelsZ = new List<int>(levelSet).ToArray();
            graph.PlanNodeIndex = planIdx;
            graph.PlanNodeByKey = planNodeByKey;
            for (int i = 0; i < graph.NodeCount; i++) {
                graph.AdjTo.Add(Array.Empty<int>());
                graph.AdjCost.Add(Array.Empty<double>());
                graph.AdjKind.Add(Array.Empty<int>());
                graph.AdjServer.Add(Array.Empty<int>());
            }
            var edges = new EdgeList(graph.NodeCount);

            // ---- ramp barriers: the balustrade of a straight escalator/walkway run.
            var rampWalls = new List<StationWalkGraphBuilder.RampWall>();
            foreach (var module in document.Modules) {
                if (module.Type != "escalator" && module.Type != "walkway") continue;
                if (!module.HasEndpoints) continue;
                int widthBlocks = Math.Max(1, module.Width);
                double half = EscalatorBalustradeHalf(module.Type, widthBlocks);
                AddRampWalls(rampWalls, module, half, unported);
            }
            if (rotatedGlassWalls != null && rotatedGlassWalls.Count > 0) rampWalls.AddRange(rotatedGlassWalls);

            // ---- exit head-house wall planes (solid glass sides + back wall; doorway stays open).
            var exitWalls = CollectExitWalls(document);
            var blockedLandingSeams = ComputeBlockedLandingSeams(
                document.Modules,
                (ax, ay, az) => authoredSolid.Contains(StationWalkGraph.CellKey(ax, ay, az)));
            var staffDoorThresholds = ComputeStaffDoorThresholds(document.Modules);

            // Collect platform-edge (PSD safety-strip) walk nodes so walk edges along or
            // touching the PSD carry a soft routing-cost discouragement without banning
            // access for boarding, alighting, narrow platforms, or overflow crowds.
            var psdEdgeNodes = new HashSet<int>();
            var edgeTileScratch = new List<AxisGridTile>();
            foreach (var module in document.Modules) {
                if (module.Type != "platform-edge") continue;
                int runLength = Math.Max(1, module.Width);
                double edgeRot = module.EffectiveRotation;
                if (!StationBlockAxis.IsInteger(edgeRot)) {
                    StationBlockAxis.EdgeCells(module.X, module.Y, module.Z, runLength, edgeRot, module.RailOffsetX, module.RailOffsetY,
                        string.Equals(module.Side, "left", StringComparison.Ordinal), edgeTileScratch);
                    for (int r = 0; r < edgeTileScratch.Count; r++) {
                        int n = NodeAt(graph, edgeTileScratch[r].X, edgeTileScratch[r].Y, module.Z);
                        if (n >= 0) psdEdgeNodes.Add(n);
                    }
                    continue;
                }
                for (int r = 0; r < runLength; r++) {
                    int edx = 0, edy = 0;
                    switch (((module.Rot % 4) + 4) % 4) {
                        case 1: edy = r; break;
                        case 2: edx = -r; break;
                        case 3: edy = -r; break;
                        default: edx = r; break;
                    }
                    int n = NodeAt(graph, module.X + edx, module.Y + edy, module.Z);
                    if (n >= 0) psdEdgeNodes.Add(n);
                }
            }

            // ---- walk edges: 4-neighbour for standard 0° grid cells, plus polygon edge-touching
            // adjacency for oriented `plan` cells and cross-angle floor seams.
            var cardinalWalk = new HashSet<long>();
            void TryAddWalkEdge(int i, int j) {
                int x = cellXs[i], y = cellYs[i];
                int nx = cellXs[j], ny = cellYs[j];
                int z2 = nodeCells[i].Z2;
                double z = z2 * 0.5;
                double wdx = graph.NodeX[j] - graph.NodeX[i];
                double wdy = graph.NodeY[j] - graph.NodeY[i];
                double dist = Math.Sqrt(wdx * wdx + wdy * wdy);
                if (dist < 1e-4) return;
                string hereKey = graph.NodeKey[i];
                string thereKey = graph.NodeKey[j];
                if ((fixtureAccess.TryGetValue(hereKey, out var hereFront) && !string.Equals(hereFront, thereKey, StringComparison.Ordinal)) ||
                    (fixtureAccess.TryGetValue(thereKey, out var thereFront) && !string.Equals(thereFront, hereKey, StringComparison.Ordinal))) return;
                passageLanes.TryGetValue(hereKey, out var fromLane);
                passageLanes.TryGetValue(thereKey, out var toLane);
                if ((graph.ScreeningDirections.ContainsKey(i) && !AlongDetectorDirection(fromLane.ExactRotation, wdx, wdy)) ||
                    (graph.ScreeningDirections.ContainsKey(j) && !AlongDetectorDirection(toLane.ExactRotation, wdx, wdy))) return;
                if ((fromLane.FareMode.HasValue && !AlongGateDirection(fromLane.ExactRotation, fromLane.FareMode.Value, wdx, wdy)) ||
                    (toLane.FareMode.HasValue && !AlongGateDirection(toLane.ExactRotation, toLane.FareMode.Value, wdx, wdy))) return;
                if (!GateStepAllowed(fromLane.FareMode.HasValue, fromLane.FareMode.GetValueOrDefault(),
                        toLane.FareMode.HasValue, toLane.FareMode.GetValueOrDefault(),
                        graph.NodeZone[i], graph.NodeZone[j], options.ZoneBarriers)) return;
                if (CrossesExitWall(exitWalls, graph.NodeX[i], graph.NodeY[i], graph.NodeX[j], graph.NodeY[j], z)) return;
                if (CrossesRampWall(rampWalls, graph.NodeX[i], graph.NodeY[i], graph.NodeX[j], graph.NodeY[j], z)) return;
                long pkHere = (blockedLandingSeams != null || staffDoorThresholds != null || glassCurtainSeams != null)
                    ? StationWalkGraphWorkspace.Pack3Half(x, y, z2) : 0;
                long pkThere = (blockedLandingSeams != null || staffDoorThresholds != null || glassCurtainSeams != null)
                    ? StationWalkGraphWorkspace.Pack3Half(nx, ny, z2) : 0;
                if (blockedLandingSeams != null && blockedLandingSeams.Contains((pkHere, pkThere))) return;
                if (glassCurtainSeams != null && glassCurtainSeams.Contains((pkHere, pkThere))) return;
                if (staffDoorThresholds != null && staffDoorThresholds.TryGetValue((pkHere, pkThere), out var staffDoorKey)) {
                    if (!graph.StaffDoorLinks.TryGetValue(i, out var links)) {
                        links = new List<StationStaffDoorLink>(2);
                        graph.StaffDoorLinks[i] = links;
                    }
                    links.Add(new StationStaffDoorLink(j, staffDoorKey));
                    return;
                }
                double speed = (graph.NodeSpeed[i] + graph.NodeSpeed[j]) / 2;
                double psdMult = PsdWalkCostMultiplier(psdEdgeNodes.Contains(i), psdEdgeNodes.Contains(j));
                edges.Add(i, j, (dist * psdMult) / (WalkSpeed * speed * graph.ScreeningWalkFactor(i, j)), WalkEdgeKind.Walk, -1);
                cardinalWalk.Add((long)i * graph.NodeCount + j);
            }

            Dictionary<int, PlanPoint[][]> planPolysCache = planIdx != null ? new Dictionary<int, PlanPoint[][]>() : null;
            PlanPoint[][] PolysOfNode(int idx) {
                if (!planPolysCache.TryGetValue(idx, out var p)) {
                    var nc = nodeCells[idx];
                    p = StationBlockPlans.CellWorldPolygons(nc.X, nc.Y, nc.Plan, nc.Patches);
                    planPolysCache[idx] = p;
                }
                return p;
            }
            var boxEntries = planIdx != null ? new List<SimPlanEntry>(16) : null;
            var candNodes = planIdx != null ? new HashSet<int>() : null;

            for (int i = 0; i < graph.NodeCount; i++) {
                int x = cellXs[i], y = cellYs[i];
                int z2 = nodeCells[i].Z2;
                bool ciHasPlan = nodeCells[i].Plan != null && nodeCells[i].Plan.Length >= 6;
                bool planAware = planIdx != null && (z2 & 1) == 0 && (ciHasPlan || planIdx.HasPlanNear(x, y, z2 / 2));
                if (!planAware) {
                    foreach (var step in Cardinal) {
                        int nx = x + step.dx, ny = y + step.dy;
                        if (!graph.NodeIndex.TryGetValue(StationWalkGraph.CellKeyHalf(nx, ny, z2), out int j)) continue;
                        if (nodeCells[j].Plan != null && nodeCells[j].Plan.Length >= 6) continue;
                        TryAddWalkEdge(i, j);
                    }
                    continue;
                }
                var polysI = PolysOfNode(i);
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
                if (!double.IsFinite(bx0)) continue;
                int zInt = z2 / 2;
                candNodes.Clear();
                planIdx.EntriesInBox(bx0 - 0.1, by0 - 0.1, bx1 + 0.1, by1 + 0.1, zInt, boxEntries);
                for (int e = 0; e < boxEntries.Count; e++) {
                    if (planNodeByKey.TryGetValue(boxEntries[e].Key, out int j) && j != i) candNodes.Add(j);
                }
                if (ciHasPlan) {
                    for (int gx = (int)Math.Floor(bx0) - 1; gx <= (int)Math.Floor(bx1) + 1; gx++) {
                        for (int gy = (int)Math.Floor(by0) - 1; gy <= (int)Math.Floor(by1) + 1; gy++) {
                            if (graph.NodeIndex.TryGetValue(StationWalkGraph.CellKey(gx, gy, zInt), out int j) &&
                                j != i && !(nodeCells[j].Plan != null && nodeCells[j].Plan.Length >= 6)) {
                                candNodes.Add(j);
                            }
                        }
                    }
                } else {
                    foreach (var step in Cardinal) {
                        if (graph.NodeIndex.TryGetValue(StationWalkGraph.CellKey(x + step.dx, y + step.dy, zInt), out int j) &&
                            !(nodeCells[j].Plan != null && nodeCells[j].Plan.Length >= 6)) {
                            candNodes.Add(j);
                        }
                    }
                }
                foreach (int j in candNodes) {
                    bool cjHasPlan = nodeCells[j].Plan != null && nodeCells[j].Plan.Length >= 6;
                    if (!ciHasPlan && !cjHasPlan) {
                        TryAddWalkEdge(i, j);
                    } else if (StationBlockPlans.PolygonsTouchEdge(polysI, PolysOfNode(j))) {
                        TryAddWalkEdge(i, j);
                    }
                }
            }

            // ---- diagonals: legal only inside a clear 2×2 square of the same grid orientation.
            bool CardinalAllows(int from, int to) => cardinalWalk.Contains((long)from * graph.NodeCount + to);
            for (int i = 0; i < graph.NodeCount; i++) {
                int x = cellXs[i], y = cellYs[i];
                int z2 = nodeCells[i].Z2;
                double z = z2 * 0.5;
                var ci = nodeCells[i];
                if (ci.Patches != null) continue;
                bool ciHasPlan = ci.Plan != null && ci.Plan.Length >= 6;
                int axis = ciHasPlan ? ci.Axis : 0;
                string hereKey = graph.NodeKey[i];
                if (passageLanes.ContainsKey(hereKey) || fixtureAccess.ContainsKey(hereKey)) continue;
                foreach (var step in Diagonal) {
                    int nx, ny, ax, ay, bx, by;
                    if (axis != 0 && (z2 & 1) == 0) {
                        int zi = z2 / 2;
                        StationBlockAxis.AxisStep(x, y, zi, axis, step.dx, step.dy, out nx, out ny);
                        StationBlockAxis.AxisStep(x, y, zi, axis, step.dx, 0, out ax, out ay);
                        StationBlockAxis.AxisStep(x, y, zi, axis, 0, step.dy, out bx, out by);
                    } else {
                        nx = x + step.dx; ny = y + step.dy;
                        ax = nx; ay = y;
                        bx = x; by = ny;
                    }
                    string thereKey = StationWalkGraph.CellKeyHalf(nx, ny, z2);
                    string aKey = StationWalkGraph.CellKeyHalf(ax, ay, z2);
                    string bKey = StationWalkGraph.CellKeyHalf(bx, by, z2);
                    if (!graph.NodeIndex.TryGetValue(thereKey, out int j)) continue;
                    if (!graph.NodeIndex.TryGetValue(aKey, out int a)) continue;
                    if (!graph.NodeIndex.TryGetValue(bKey, out int b)) continue;
                    if (axis != 0) {
                        if (nodeCells[j].Axis != axis || nodeCells[a].Axis != axis || nodeCells[b].Axis != axis) continue;
                    } else {
                        if ((nodeCells[j].Plan != null && nodeCells[j].Plan.Length >= 6) ||
                            (nodeCells[a].Plan != null && nodeCells[a].Plan.Length >= 6) ||
                            (nodeCells[b].Plan != null && nodeCells[b].Plan.Length >= 6)) continue;
                    }
                    if (passageLanes.ContainsKey(thereKey) || passageLanes.ContainsKey(aKey) || passageLanes.ContainsKey(bKey)) continue;
                    if (fixtureAccess.ContainsKey(thereKey) || fixtureAccess.ContainsKey(aKey) || fixtureAccess.ContainsKey(bKey)) continue;
                    if (!CardinalAllows(i, a) || !CardinalAllows(a, j) || !CardinalAllows(i, b) || !CardinalAllows(b, j)) continue;
                    if (CrossesExitWall(exitWalls, graph.NodeX[i], graph.NodeY[i], graph.NodeX[j], graph.NodeY[j], z)) continue;
                    if (CrossesRampWall(rampWalls, graph.NodeX[i], graph.NodeY[i], graph.NodeX[j], graph.NodeY[j], z)) continue;
                    double speed = (graph.NodeSpeed[i] + graph.NodeSpeed[j]) / 2;
                    double psdMult = PsdWalkCostMultiplier(psdEdgeNodes.Contains(i), psdEdgeNodes.Contains(j));
                    double dist = Math.Sqrt(Pow2(graph.NodeX[j] - graph.NodeX[i]) + Pow2(graph.NodeY[j] - graph.NodeY[i]));
                    edges.Add(i, j, (dist * psdMult) / (WalkSpeed * speed), WalkEdgeKind.Walk, -1);
                }
            }

            // ---- vertical links and in-place servers, in document order.
            foreach (var module in document.Modules) {
                switch (module.Type) {
                    case "exit": {
                        // A head-house's node is its street opening (`exitDoorCell`), not the cell
                        // under the canopy — so the crowd walks out through the doorway even when
                        // the stairwell cell at (module.X, module.Y, module.Z) is carved open.
                        int node = -1;
                        if (module.HeadHouse) {
                            ExitDoorCell(module, out int dx, out int dy, out int dz);
                            node = NodeAt(graph, dx, dy, dz);
                        }
                        if (node < 0) node = NodeAt(graph, module.X, module.Y, module.Z);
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
                        int node = NodeAt(graph, module.X, module.Y, module.Z);
                        if (node < 0) break;
                        int id = AddServer(graph, new StationServerFact {
                            Kind = "gate", Label = module.GateDir == 0 ? "fare_gate" : module.GateDir > 0 ? "entry_gate" : "exit_gate",
                            Rate = GateRate, Node = node, ExitNode = -1, Batch = 1,
                            GateMode = module.GateDir, GateRotation = module.Rot, GateExactRotation = module.EffectiveRotation,
                        });
                        graph.ServerForNode[node] = id;
                        break;
                    }
                    case "escalator":
                    case "walkway": {
                        if (!module.HasEndpoints) break;
                        StationBlockAxis.OrientedModuleCell(module.X, module.Y, module.Axis, module.FromX, module.FromY, module.FromZ, out int fx, out int fy);
                        StationBlockAxis.OrientedModuleCell(module.X, module.Y, module.Axis, module.ToX, module.ToY, module.ToZ, out int tx, out int ty);
                        int a = NodeAt(graph, fx, fy, module.FromZ);
                        int b = NodeAt(graph, tx, ty, module.ToZ);
                        if (a < 0 || b < 0) break;
                        bool walkway = module.Type == "walkway";
                        double horizontal = Math.Sqrt(Pow2(graph.NodeX[a] - graph.NodeX[b]) + Pow2(graph.NodeY[a] - graph.NodeY[b]));
                        double vertical = Math.Abs(graph.NodeZ[a] - graph.NodeZ[b]);
                        double distance = Math.Sqrt(horizontal * horizontal + vertical * vertical);
                        double ride = (module.RidePath?.Length ?? distance) / (walkway ? WalkwaySpeed : EscalatorSpeed);
                        int id = AddServer(graph, new StationServerFact {
                            Kind = walkway ? "walkway" : "escalator",
                            Label = walkway ? "walkway" : module.Dir == "down" ? "down_escalator" : "up_escalator",
                            Rate = (walkway ? WalkwayRate : EscalatorRate) * EffectiveRideWidth(module),
                            Node = a, ExitNode = b, Ride = ride, Batch = 1, Cycle = 0,
                            RidePath = module.RidePath, RideColumns = module.RideColumns,
                        });
                        // The edge and the band both travel from→to; a descending piece is not
                        // a second edge back up (it is one-way, as the source builds it).
                        edges.Add(a, b, ride, walkway ? WalkEdgeKind.Walkway : WalkEdgeKind.Escalator, id);
                        break;
                    }
                    case "stair": {
                        if (!module.HasEndpoints) break;
                        double width = EffectiveRideWidth(module);
                        int cols = Math.Max(1, Math.Min(3, module.RideColumns > 0
                            ? module.RideColumns
                            : (width >= 2.5 ? 3 : width >= 1.3 ? 2 : 1)));
                        if (!module.Block && module.StairFlightFacts != null && module.StairFlightFacts.Length >= 2) {
                            for (int fi = 0; fi < module.StairFlightFacts.Length; fi++) {
                                var f = module.StairFlightFacts[fi];
                                StationBlockAxis.OrientedModuleCell(module.X, module.Y, module.Axis, f.FromX, f.FromY, f.FromZ2 >> 1, out int ffx, out int ffy);
                                StationBlockAxis.OrientedModuleCell(module.X, module.Y, module.Axis, f.ToX, f.ToY, f.ToZ2 >> 1, out int ftx, out int fty);
                                int fa = NodeAtHalf(graph, ffx, ffy, f.FromZ2);
                                int fb = NodeAtHalf(graph, ftx, fty, f.ToZ2);
                                if (fa < 0 || fb < 0) continue;
                                double fh = Math.Sqrt(Pow2(graph.NodeX[fa] - graph.NodeX[fb]) + Pow2(graph.NodeY[fa] - graph.NodeY[fb]));
                                double fv = Math.Abs(graph.NodeZ[fa] - graph.NodeZ[fb]);
                                double fride = (f.RidePath?.Length ?? Math.Sqrt(fh * fh + fv * fv)) / StairSpeed;
                                bool fdown = graph.NodeZ[fa] > graph.NodeZ[fb];
                                int fDownId = AddServer(graph, new StationServerFact {
                                    Kind = "stair", Label = "stairs",
                                    Rate = (fdown ? StairRateDown : StairRateUp) * width,
                                    Node = fa, ExitNode = fb, Ride = fride, RidePath = f.RidePath, RideColumns = cols,
                                    StairFlights = 1,
                                });
                                edges.Add(fa, fb, fride, WalkEdgeKind.Stair, fDownId);
                                int fUpId = AddServer(graph, new StationServerFact {
                                    Kind = "stair", Label = "stairs",
                                    Rate = (fdown ? StairRateUp : StairRateDown) * width,
                                    Node = fb, ExitNode = fa, Ride = fride, RidePath = f.RidePath, RideReverse = true, RideColumns = cols,
                                    StairFlights = 1,
                                });
                                edges.Add(fb, fa, fride, WalkEdgeKind.Stair, fUpId);
                            }
                            break;
                        }
                        StationBlockAxis.OrientedModuleCell(module.X, module.Y, module.Axis, module.FromX, module.FromY, module.FromZ, out int sfx, out int sfy);
                        StationBlockAxis.OrientedModuleCell(module.X, module.Y, module.Axis, module.ToX, module.ToY, module.ToZ, out int stx, out int sty);
                        int a = NodeAt(graph, sfx, sfy, module.FromZ);
                        int b = NodeAt(graph, stx, sty, module.ToZ);
                        if (a < 0 || b < 0) break;
                        double horizontal = Math.Sqrt(Pow2(graph.NodeX[a] - graph.NodeX[b]) + Pow2(graph.NodeY[a] - graph.NodeY[b]));
                        double vertical = Math.Abs(graph.NodeZ[a] - graph.NodeZ[b]);
                        double ride = (module.RidePath?.Length ?? Math.Sqrt(horizontal * horizontal + vertical * vertical)) / StairSpeed;
                        // Each flight is a two-way capacity-limited edge: the landing below and
                        // the landing above are two servers with opposite rates (§5.1).
                        bool down = graph.NodeZ[a] > graph.NodeZ[b];
                        int stairFlights = Math.Max(1, module.StairFlights);
                        int downId = AddServer(graph, new StationServerFact {
                            Kind = "stair", Label = "stairs",
                            Rate = (down ? StairRateDown : StairRateUp) * width,
                            Node = a, ExitNode = b, Ride = ride, RidePath = module.RidePath, RideColumns = cols,
                            StairFlights = stairFlights,
                        });
                        edges.Add(a, b, ride, WalkEdgeKind.Stair, downId);
                        int upId = AddServer(graph, new StationServerFact {
                            Kind = "stair", Label = "stairs",
                            Rate = (down ? StairRateUp : StairRateDown) * width,
                            Node = b, ExitNode = a, Ride = ride, RidePath = module.RidePath, RideReverse = true, RideColumns = cols,
                            StairFlights = stairFlights,
                        });
                        edges.Add(b, a, ride, WalkEdgeKind.Stair, upId);
                        break;
                    }
                }
            }

            // ---- activity stops and their serialized servers, in document order.
            StationActivityStops.PopulateGraphStops(
                graph,
                document.Modules,
                (sx, sy, sz) => NodeAt(graph, sx, sy, sz),
                srv => AddServer(graph, srv));

            // ---- platform edges: one door server per walkable cell of the run.
            foreach (var module in document.Modules) {
                if (module.Type != "platform-edge") continue;
                var doors = new List<int>();
                var cellsOnRun = new List<int>();
                int runLength = Math.Max(1, module.Width);
                double edgeRot = module.EffectiveRotation;
                if (!StationBlockAxis.IsInteger(edgeRot)) {
                    StationBlockAxis.EdgeCells(module.X, module.Y, module.Z, runLength, edgeRot, module.RailOffsetX, module.RailOffsetY,
                        string.Equals(module.Side, "left", StringComparison.Ordinal), edgeTileScratch);
                    for (int i = 0; i < edgeTileScratch.Count; i++) {
                        int node = NodeAt(graph, edgeTileScratch[i].X, edgeTileScratch[i].Y, module.Z);
                        if (node < 0) continue;
                        cellsOnRun.Add(node);
                        int id = AddServer(graph, new StationServerFact {
                            Kind = "door", Label = "platform_doors", Node = node, ExitNode = -1, Rate = 0, Batch = 1,
                        });
                        doors.Add(id);
                    }
                } else {
                    for (int i = 0; i < runLength; i++) {
                        // `edgeCells`: one cell deep, along local +x turned by the saved quarter turn.
                        int dx = 0, dy = 0;
                        switch (((module.Rot % 4) + 4) % 4) {
                            case 1: dy = i; break;
                            case 2: dx = -i; break;
                            case 3: dy = -i; break;
                            default: dx = i; break;
                        }
                        int x = module.X + dx, y = module.Y + dy;
                        int node = NodeAt(graph, x, y, module.Z);
                        if (node < 0) continue;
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

            for (int i = 0; i < graph.NodeCount; i++) {
                graph.AdjTo[i] = edges.To[i].ToArray();
                graph.AdjCost[i] = edges.Cost[i].ToArray();
                graph.AdjKind[i] = edges.Kind[i].ToArray();
                graph.AdjServer[i] = edges.Server[i].ToArray();
            }
            graph.Unported = unported.ToArray();
            return graph;
        }

        sealed class SimZoneTileEntry {
            public readonly int Zone;
            public readonly PlanPoint[] Poly;
            public readonly double X0, Y0, X1, Y1;

            public SimZoneTileEntry(int zone, PlanPoint[] poly, double x0, double y0, double x1, double y1) {
                Zone = zone;
                Poly = poly;
                X0 = x0; Y0 = y0; X1 = x1; Y1 = y1;
            }
        }

        static Dictionary<(int Bx, int By, int Z), List<SimZoneTileEntry>> BuildZoneTileLookup(IReadOnlyList<StationZoneTileFact> tiles) {
            if (tiles == null || tiles.Count == 0) return null;
            var buckets = new Dictionary<(int, int, int), List<SimZoneTileEntry>>();
            for (int i = 0; i < tiles.Count; i++) {
                var t = tiles[i];
                PlanPoint[] poly;
                if (t.Axis == 0) {
                    poly = new[] {
                        new PlanPoint(t.X, t.Y),
                        new PlanPoint(t.X + 1, t.Y),
                        new PlanPoint(t.X + 1, t.Y + 1),
                        new PlanPoint(t.X, t.Y + 1),
                    };
                } else {
                    var plan = StationBlockAxis.OrientedCellPlan(t.X, t.Y, t.Z, t.Axis);
                    poly = StationBlockPlans.AbsolutePolygon(t.X, t.Y, plan);
                }
                StationBlockPlans.PolygonBounds(poly, out double x0, out double y0, out double x1, out double y1);
                var entry = new SimZoneTileEntry(t.Zone, poly, x0, y0, x1, y1);
                int bx0 = (int)Math.Floor(x0 - 0.05), bx1 = (int)Math.Floor(x1 + 0.05);
                int by0 = (int)Math.Floor(y0 - 0.05), by1 = (int)Math.Floor(y1 + 0.05);
                for (int bx = bx0; bx <= bx1; bx++) {
                    for (int by = by0; by <= by1; by++) {
                        var bk = (bx, by, t.Z);
                        if (!buckets.TryGetValue(bk, out var list)) buckets[bk] = list = new List<SimZoneTileEntry>();
                        list.Add(entry);
                    }
                }
            }
            return buckets.Count > 0 ? buckets : null;
        }

        static bool TryResolveZoneTile(
            Dictionary<(int Bx, int By, int Z), List<SimZoneTileEntry>> buckets,
            double wx, double wy, int z, out int zone) {
            zone = 0;
            if (!buckets.TryGetValue(((int)Math.Floor(wx), (int)Math.Floor(wy), z), out var list)) return false;
            for (int i = list.Count - 1; i >= 0; i--) {
                var e = list[i];
                if (wx < e.X0 - 1e-6 || wx > e.X1 + 1e-6 || wy < e.Y0 - 1e-6 || wy > e.Y1 + 1e-6) continue;
                if (StationBlockPlans.PointInPolygon(wx, wy, e.Poly, 1e-6)) {
                    zone = e.Zone;
                    return true;
                }
            }
            return false;
        }

        // ------------------------------------------------------------------ parts

        struct CellShape {
            public int X, Y, Z2;
            public bool Solid;
            public int Zone;
            public double Speed;
            public int Axis;
            public double[] Plan;
            public double[][] Patches;
        }
        internal struct RampWall { public double Ax, Ay, Bx, By, Z0, Z1, InwardX, InwardY; }
        static readonly (int dx, int dy)[] Cardinal = { (1, 0), (-1, 0), (0, 1), (0, -1) };
        static readonly (int dx, int dy)[] Diagonal = { (1, 1), (1, -1), (-1, 1), (-1, -1) };

        static double Pow2(double v) => v * v;

        static long Pack(int x, int y) => ((long)x << 32) ^ (uint)y;

        static int NodeAt(StationWalkGraph graph, int x, int y, int z) =>
            graph.NodeIndex.TryGetValue(StationWalkGraph.CellKey(x, y, z), out int node) ? node : -1;

        static int NodeAtHalf(StationWalkGraph graph, int x, int y, int z2) =>
            graph.NodeIndex.TryGetValue(StationWalkGraph.CellKeyHalf(x, y, z2), out int node) ? node : -1;

        static void AppendVirtualStairLandings(List<CellShape> cells, StationSessionDocument document, StationWalkGraphOptions options) {
            foreach (var module in document.Modules) {
                if (module.Type != "stair" || module.Block || module.StairLandingFacts == null) continue;
                for (int i = 0; i < module.StairLandingFacts.Length; i++) {
                    var landing = module.StairLandingFacts[i];
                    for (int x = landing.Cx0; x < landing.Cx1; x++) {
                        for (int y = landing.Cy0; y < landing.Cy1; y++) {
                            if (module.Axis == 0) {
                                cells.Add(new CellShape {
                                    X = x, Y = y, Z2 = landing.Z2,
                                    Solid = true, Zone = 0, Speed = options.UnknownFloorSpeed,
                                });
                            } else {
                                StationBlockAxis.OrientedModuleCell(module.X, module.Y, module.Axis, x, y, landing.Z2 >> 1, out int ox, out int oy);
                                cells.Add(new CellShape {
                                    X = ox, Y = oy, Z2 = landing.Z2,
                                    Solid = true, Zone = 0, Speed = options.UnknownFloorSpeed,
                                    Axis = module.Axis,
                                    Plan = StationBlockAxis.OrientedCellPlan(ox, oy, landing.Z2 >> 1, module.Axis),
                                });
                            }
                        }
                    }
                }
            }
        }

        internal static HashSet<(long A, long B)> ComputeGlassCurtainBarriers(
            IReadOnlyList<StationModuleFact> modules,
            out HashSet<long> centerCells) =>
            ComputeGlassCurtainBarriers(modules, out centerCells, out _);

        internal static HashSet<(long A, long B)> ComputeGlassCurtainBarriers(
            IReadOnlyList<StationModuleFact> modules,
            out HashSet<long> centerCells,
            out List<RampWall> rotatedGlassWalls) {
            centerCells = null;
            rotatedGlassWalls = null;
            HashSet<(long A, long B)> seams = null;
            if (modules == null) return null;
            HashSet<long> doorCells = null;
            for (int i = 0; i < modules.Count; i++) {
                var mod = modules[i];
                if (mod.Type != "door") continue;
                var door = StationStaffDoorways.StandingDoorway(mod);
                doorCells ??= new HashSet<long>();
                for (int c = 0; c < door.Cells.Length; c++) {
                    doorCells.Add(StationWalkGraphWorkspace.Pack3(door.Cells[c].X, door.Cells[c].Y, mod.Z));
                }
            }
            const double glassInset = 0.07;
            for (int i = 0; i < modules.Count; i++) {
                var mod = modules[i];
                if (mod.Type != "glass" || !mod.GlassFloorStanding) continue;
                int run = Math.Max(1, mod.Width);
                int height = mod.GlassHeight > 0 ? mod.GlassHeight : 4;
                int zEnd = mod.Z + Math.Max(0, height - 1);
                double fullRot = mod.EffectiveRotation;
                bool angled = mod.Axis != 0 || mod.HasRailOffset;
                StationBlockAxis.RotateLocal(fullRot, 0, -1, out double ndxD, out double ndyD);
                var (ndx, ndy) = StationStaffDoorways.RotateLocal(mod.Rot, 0, -1);
                for (int r = 0; r < run; r++) {
                    var (rx, ry) = StationStaffDoorways.RotateLocal(mod.Rot, r, 0);
                    StationBlockAxis.AxisStep(mod.X, mod.Y, mod.Z, mod.Axis, rx, ry, out int gx, out int gy);
                    long basePk = StationWalkGraphWorkspace.Pack3(gx, gy, mod.Z);
                    if (doorCells != null && doorCells.Contains(basePk)) continue;
                    if (mod.GlassCenterAligned) {
                        (centerCells ??= new HashSet<long>()).Add(basePk);
                    } else if (angled) {
                        StationBlockAxis.RotateLocal(fullRot, r, 0, out double wrx, out double wry);
                        double middleX = mod.X + 0.5 + mod.RailOffsetX + wrx + ndxD * (0.5 - glassInset);
                        double middleY = mod.Y + 0.5 + mod.RailOffsetY + wry + ndyD * (0.5 - glassInset);
                        (rotatedGlassWalls ??= new List<RampWall>(run)).Add(new RampWall {
                            Ax = middleX - ndyD * 0.5,
                            Ay = middleY + ndxD * 0.5,
                            Bx = middleX + ndyD * 0.5,
                            By = middleY - ndxD * 0.5,
                            Z0 = mod.Z,
                            Z1 = zEnd,
                        });
                    } else {
                        seams ??= new HashSet<(long A, long B)>();
                        for (int z2 = mod.Z * 2; z2 <= zEnd * 2; z2++) {
                            long inside = StationWalkGraphWorkspace.Pack3Half(gx, gy, z2);
                            long outside = StationWalkGraphWorkspace.Pack3Half(gx + ndx, gy + ndy, z2);
                            seams.Add((inside, outside));
                            seams.Add((outside, inside));
                        }
                    }
                }
            }
            return seams;
        }

        internal static Dictionary<(long A, long B), string> ComputeStaffDoorThresholds(IReadOnlyList<StationModuleFact> modules) {
            Dictionary<(long A, long B), string> thresholds = null;
            if (modules == null) return null;
            void AddThreshold(string key, int x, int y, int z, int rot, int axis) {
                var (dx, dy) = StationStaffDoorways.RotateLocal(rot, 0, -1);
                StationBlockAxis.AxisStep(x, y, z, axis, dx, dy, out int ox, out int oy);
                long inside = StationWalkGraphWorkspace.Pack3(x, y, z);
                long outside = StationWalkGraphWorkspace.Pack3(ox, oy, z);
                thresholds ??= new Dictionary<(long A, long B), string>();
                thresholds[(inside, outside)] = key;
                thresholds[(outside, inside)] = key;
            }
            for (int i = 0; i < modules.Count; i++) {
                var mod = modules[i];
                if (mod.Type == "door") {
                    var door = StationStaffDoorways.StandingDoorway(mod);
                    for (int c = 0; c < door.Cells.Length; c++) {
                        AddThreshold(door.Key, door.Cells[c].X, door.Cells[c].Y, mod.Z, mod.Rot, mod.Axis);
                    }
                } else if (mod.Type == "shop" && mod.ShopKind == "office") {
                    var doors = StationStaffDoorways.RoomDoorways(mod);
                    for (int d = 0; d < doors.Count; d++) {
                        var door = doors[d];
                        for (int c = 0; c < door.Cells.Length; c++) {
                            AddThreshold(door.Key, door.Cells[c].X, door.Cells[c].Y, mod.Z, door.Rot, 0);
                        }
                    }
                }
            }
            return thresholds;
        }

        internal static HashSet<(long A, long B)> ComputeBlockedLandingSeams(
            IReadOnlyList<StationModuleFact> modules,
            Func<int, int, int, bool> isAuthoredSolid) {
            List<int> stairIndices = null;
            for (int i = 0; i < modules.Count; i++) {
                var m = modules[i];
                if (m.Type == "stair" && !m.Block && m.StairLandingFacts != null && m.StairLandingFacts.Length > 0) {
                    (stairIndices ??= new List<int>(4)).Add(i);
                }
            }
            if (stairIndices == null) return null;

            var blocked = new HashSet<(long A, long B)>();
            var joinedN = new List<(int Lo, int Hi)>(2);
            var joinedS = new List<(int Lo, int Hi)>(2);
            var joinedW = new List<(int Lo, int Hi)>(2);
            var joinedE = new List<(int Lo, int Hi)>(2);

            static void CollectSpans((int Lo, int Hi)[] a, (int Lo, int Hi)[] b, List<(int Lo, int Hi)> target) {
                if (a == null || b == null || a.Length == 0 || b.Length == 0) return;
                for (int i = 0; i < a.Length; i++) {
                    for (int j = 0; j < b.Length; j++) {
                        int lo = Math.Max(a[i].Lo, b[j].Lo);
                        int hi = Math.Min(a[i].Hi, b[j].Hi);
                        if (hi > lo) target.Add((lo, hi));
                    }
                }
            }

            static bool SpanHas(List<(int Lo, int Hi)> spans, int cell) {
                for (int i = 0; i < spans.Count; i++) {
                    if (cell >= spans[i].Lo && cell < spans[i].Hi) return true;
                }
                return false;
            }

            void BlockPair(int ax, int ay, int bx, int by, int z2) {
                long pa = StationWalkGraphWorkspace.Pack3Half(ax, ay, z2);
                long pb = StationWalkGraphWorkspace.Pack3Half(bx, by, z2);
                blocked.Add((pa, pb));
                blocked.Add((pb, pa));
            }

            for (int si = 0; si < stairIndices.Count; si++) {
                int idxA = stairIndices[si];
                var mA = modules[idxA];
                var landingsA = mA.StairLandingFacts;
                for (int i = 0; i < landingsA.Length; i++) {
                    var la = landingsA[i];
                    joinedN.Clear(); joinedS.Clear(); joinedW.Clear(); joinedE.Clear();
                    for (int sj = 0; sj < stairIndices.Count; sj++) {
                        int idxB = stairIndices[sj];
                        if (idxA == idxB) continue;
                        var mB = modules[idxB];
                        if (!string.IsNullOrEmpty(mA.Id) && string.Equals(mA.Id, mB.Id, StringComparison.Ordinal)) continue;
                        var landingsB = mB.StairLandingFacts;
                        for (int j = 0; j < landingsB.Length; j++) {
                            var lb = landingsB[j];
                            if (lb.Z2 != la.Z2) continue;
                            bool touchE = la.Cx1 == lb.Cx0 && la.Cy0 < lb.Cy1 && lb.Cy0 < la.Cy1;
                            bool touchW = la.Cx0 == lb.Cx1 && la.Cy0 < lb.Cy1 && lb.Cy0 < la.Cy1;
                            bool touchN = la.Cy1 == lb.Cy0 && la.Cx0 < lb.Cx1 && lb.Cx0 < la.Cx1;
                            bool touchS = la.Cy0 == lb.Cy1 && la.Cx0 < lb.Cx1 && lb.Cx0 < la.Cx1;
                            if (!touchE && !touchW && !touchN && !touchS) continue;
                            if (touchE) CollectSpans(la.ExposedE, lb.ExposedW, joinedE);
                            if (touchW) CollectSpans(la.ExposedW, lb.ExposedE, joinedW);
                            if (touchN) CollectSpans(la.ExposedN, lb.ExposedS, joinedN);
                            if (touchS) CollectSpans(la.ExposedS, lb.ExposedN, joinedS);
                        }
                    }

                    bool wallN = false, wallS = false, wallW = false, wallE = false;
                    if ((la.Z2 & 1) == 0 && isAuthoredSolid != null) {
                        int wz = la.Z2 / 2;
                        int xs0 = (int)Math.Floor(la.X0), xs1 = (int)Math.Ceiling(la.X1);
                        int ys0 = (int)Math.Floor(la.Y0), ys1 = (int)Math.Ceiling(la.Y1);
                        int west = (int)Math.Floor(la.X0 - 1.0), east = (int)Math.Ceiling(la.X1);
                        int south = (int)Math.Floor(la.Y0 - 1.0), north = (int)Math.Ceiling(la.Y1);
                        if (ys1 > ys0) {
                            wallW = true; wallE = true;
                            for (int y = ys0; y < ys1; y++) {
                                if (!isAuthoredSolid(west, y, wz)) wallW = false;
                                if (!isAuthoredSolid(east, y, wz)) wallE = false;
                            }
                        }
                        if (xs1 > xs0) {
                            wallS = true; wallN = true;
                            for (int x = xs0; x < xs1; x++) {
                                if (!isAuthoredSolid(x, south, wz)) wallS = false;
                                if (!isAuthoredSolid(x, north, wz)) wallN = false;
                            }
                        }
                    }

                    for (int x = la.Cx0; x < la.Cx1; x++) {
                        if (!wallN && !SpanHas(joinedN, x)) BlockPair(x, la.Cy1 - 1, x, la.Cy1, la.Z2);
                        if (!wallS && !SpanHas(joinedS, x)) BlockPair(x, la.Cy0, x, la.Cy0 - 1, la.Z2);
                    }
                    for (int y = la.Cy0; y < la.Cy1; y++) {
                        if (!wallE && !SpanHas(joinedE, y)) BlockPair(la.Cx1 - 1, y, la.Cx1, y, la.Z2);
                        if (!wallW && !SpanHas(joinedW, y)) BlockPair(la.Cx0, y, la.Cx0 - 1, y, la.Z2);
                    }
                }
            }
            return blocked;
        }

        /// <summary>
        /// Port of <c>exitDoorCell</c> (<c>game/src/sim/exits.ts</c>): the street-opening
        /// cell a head-house admits and discharges the crowd through. Uses JS-compatible
        /// half-up rounding (<c>Math.Floor(centre + 0.5)</c>) so even bay counts pick the
        /// exact same middle cell as the web simulation.
        /// </summary>
        internal static void ExitDoorCell(StationModuleFact module, out int x, out int y, out int z) {
            ExitSpan(module, out double centre, out _);
            int lx = (int)Math.Floor(centre + 0.5);
            int ly = module.ExitStyle == "doorway" || module.ExitStyle == "virtual" ? 0 : 2;
            int rot = ((module.Rot % 4) + 4) % 4;
            int dx, dy;
            switch (rot) {
                case 1: dx = -ly; dy = lx; break;
                case 2: dx = -lx; dy = -ly; break;
                case 3: dx = ly; dy = -lx; break;
                default: dx = lx; dy = ly; break;
            }
            x = module.X + dx;
            y = module.Y + dy;
            z = module.Z;
        }

        static int AddServer(StationWalkGraph graph, StationServerFact server) {
            server.Id = graph.Servers.Count;
            graph.Servers.Add(server);
            return server.Id;
        }

        /// <summary>The source <c>withGround</c>: the authored records plus the generated street window.</summary>
        static void AppendGround(List<CellShape> cells, StationSessionDocument document, StationWalkGraphOptions options, HashSet<long> authoredAtGrade, List<StationCellFact> docCells) {
            int x0 = int.MaxValue, y0 = int.MaxValue, x1 = int.MinValue, y1 = int.MinValue;
            int px0 = int.MaxValue, py0 = int.MaxValue, px1 = int.MinValue, py1 = int.MinValue;
            void Eat(double x, double y) {
                if (double.IsNaN(x) || double.IsNaN(y) || double.IsInfinity(x) || double.IsInfinity(y)) return;
                if (x < x0) x0 = (int)x;
                if (y < y0) y0 = (int)y;
                if (x > x1) x1 = (int)x;
                if (y > y1) y1 = (int)y;
            }
            foreach (var cell in docCells) {
                if (cell.Z == GroundZ && cell.Solid && cell.PaintedGround) {
                    if (cell.X < px0) px0 = cell.X;
                    if (cell.Y < py0) py0 = cell.Y;
                    if (cell.X > px1) px1 = cell.X;
                    if (cell.Y > py1) py1 = cell.Y;
                } else {
                    Eat(cell.X, cell.Y);
                }
            }
            foreach (var module in document.Modules) {
                Eat(module.X, module.Y);
                if (module.Type == "road") {
                    Eat(module.X + Math.Max(1, module.Width) - 1, module.Y + Math.Max(1, module.Depth) - 1);
                } else if (module.Type == "track") {
                    int tw = Math.Max(1, module.Width);
                    int td = Math.Max(1, module.Depth);
                    StationActivityStops.RotateLocalInt(module.Rot, tw - 1, td - 1, out int tdx, out int tdy);
                    Eat(module.X + tdx, module.Y + tdy);
                }
                if (module.HasEndpoints) { Eat(module.FromX, module.FromY); Eat(module.ToX, module.ToY); }
            }
            if (x0 == int.MaxValue) { x0 = x1 = y0 = y1 = 0; }
            x0 -= (int)options.GroundMargin; x1 += (int)options.GroundMargin;
            y0 -= (int)options.GroundMargin; y1 += (int)options.GroundMargin;
            if (px0 != int.MaxValue) {
                if (px0 < x0) x0 = px0;
                if (px1 > x1) x1 = px1;
                if (py0 < y0) y0 = py0;
                if (py1 > y1) y1 = py1;
            }
            for (int x = x0; x <= x1; x++) {
                for (int y = y0; y <= y1; y++) {
                    if (authoredAtGrade.Contains(Pack(x, y))) continue;
                    cells.Add(new CellShape { X = x, Y = y, Z2 = GroundZ * 2, Solid = true, Zone = ZoneOutside, Speed = options.UnknownFloorSpeed });
                }
            }
        }

        internal static double EffectiveRideWidth(StationModuleFact module) =>
            module.RideWidth > 0 ? module.RideWidth : Math.Max(1, module.Width);

        internal static void EscalatorCenterShift(StationModuleFact module, int widthBlocks, double length,
            out double shiftX, out double shiftY) {
            shiftX = shiftY = 0;
            if (widthBlocks <= 1 || length < 1e-6) return;
            bool lowerFirst = module.FromZ != module.ToZ
                ? module.FromZ < module.ToZ
                : module.FromX != module.ToX
                    ? module.FromX < module.ToX
                    : module.FromY < module.ToY;
            double lowX = lowerFirst ? module.FromX : module.ToX;
            double lowY = lowerFirst ? module.FromY : module.ToY;
            double highX = lowerFirst ? module.ToX : module.FromX;
            double highY = lowerFirst ? module.ToY : module.FromY;
            double half = (widthBlocks - 1) * 0.5 / length;
            shiftX = (highY - lowY) * half;
            shiftY = -(highX - lowX) * half;
        }

        internal static void FixtureRunBlockedCells(StationModuleFact module, Action<int, int, int> addCell) {
            // The document projection supplies the placement footprint's run length.
            int length = module.Type == "vending" ? (module.Variant == "wide" ? 2 : 1)
                : module.Width >= 1 && module.Width <= 4 ? module.Width : 1;
            StationServiceCadence.RotateLocal(module.Rot, 1, 0, out double dx, out double dy);
            for (int i = 0; i < length; i++) {
                StationBlockAxis.AxisStep(module.X, module.Y, module.Z, module.Axis, i * (int)dx, i * (int)dy, out int gx, out int gy);
                addCell(gx, gy, module.Z);
            }
        }

        /// <summary>
        /// Interior lower-floor cells directly beneath an inclined escalator's solid lower steps
        /// and truss (headroom &lt; 2.2 m). Blocking these prevents walkers from cutting straight
        /// through the machinery into the foot landing while preserving landing endpoints and
        /// high-headroom floor beneath the upper half.
        /// </summary>
        internal static void LiftBlockedCells(StationModuleFact module, Action<int, int, int> addCell) {
            int size = module.Width >= 3 ? 3 : 2;
            void Add(int dx, int dy, int z) {
                StationBlockAxis.AxisStep(module.X, module.Y, z, module.Axis, dx, dy, out int ox, out int oy);
                addCell(ox, oy, z);
            }
            var levels = module.HasEndpoints ? StationLiftStops.Levels(module) : null;
            if (levels != null && levels.Count > 0) {
                for (int l = 0; l < levels.Count; l++) {
                    int z = levels[l];
                    for (int dx = 0; dx < size; dx++)
                        for (int dy = 0; dy < size; dy++)
                            Add(dx, dy, z);
                }
                if (!levels.Contains(module.Z)) {
                    for (int dx = 0; dx < size; dx++)
                        for (int dy = 0; dy < size; dy++)
                            Add(dx, dy, module.Z);
                }
                return;
            }
            for (int dx = 0; dx < size; dx++)
                for (int dy = 0; dy < size; dy++)
                    Add(dx, dy, module.Z);
        }

        internal static void EscalatorBlockedLowerCells(StationModuleFact module, Action<int, int, int> addCell) {
            if (module.Type != "escalator" || !module.HasEndpoints || module.FromZ == module.ToZ) return;
            bool fromLower = module.FromZ < module.ToZ;
            int lowX = fromLower ? module.FromX : module.ToX;
            int lowY = fromLower ? module.FromY : module.ToY;
            int lowZ = fromLower ? module.FromZ : module.ToZ;
            int highX = fromLower ? module.ToX : module.FromX;
            int highY = fromLower ? module.ToY : module.FromY;
            int highZ = fromLower ? module.ToZ : module.FromZ;
            int dx = highX - lowX, dy = highY - lowY;
            double horizontal = Math.Sqrt((double)dx * dx + (double)dy * dy);
            int rise = highZ - lowZ;
            if (horizontal < 1.5 || rise <= 0) return;
            int steps = Math.Max(Math.Abs(dx), Math.Abs(dy));
            int widthBlocks = Math.Max(1, module.Width);
            double ux = dx / horizontal, uy = dy / horizontal;
            double lx = dy / horizontal, ly = -dx / horizontal;
            for (int s = 1; s < steps; s++) {
                if (rise * (s / horizontal) >= 2.2) break;
                int cx = lowX + (int)Math.Round(ux * s);
                int cy = lowY + (int)Math.Round(uy * s);
                for (int lane = 0; lane < widthBlocks; lane++) {
                    int bx = cx + (int)Math.Round(lx * lane);
                    int by = cy + (int)Math.Round(ly * lane);
                    if ((bx == lowX && by == lowY) || (bx == highX && by == highY)) continue;
                    StationBlockAxis.OrientedModuleCell(module.X, module.Y, module.Axis, bx, by, lowZ, out int obx, out int oby);
                    addCell(obx, oby, lowZ);
                }
            }
        }

        static void AddRampWalls(List<RampWall> walls, StationModuleFact module, double half, List<string> unported) {
            double dx = module.ToX - module.FromX, dy = module.ToY - module.FromY;
            double length = Math.Sqrt(dx * dx + dy * dy);
            if (length < 1e-6) return; // a vertical run has no sides to cross
            EscalatorCenterShift(module, Math.Max(1, module.Width), length, out double shiftX, out double shiftY);
            bool swap = module.FromZ > module.ToZ;
            double lowX = (swap ? module.ToX : module.FromX) + 0.5 + shiftX;
            double lowY = (swap ? module.ToY : module.FromY) + 0.5 + shiftY;
            int lowZ = swap ? module.ToZ : module.FromZ;
            int highZ = swap ? module.FromZ : module.ToZ;
            double ux = (swap ? -dx : dx) / length, uy = (swap ? -dy : dy) / length;
            double rise = highZ - lowZ;
            const double extend = 0.6;
            const double heightBand = 2.2;
            double rox = module.HasRailOffset ? module.RailOffsetX : 0d;
            double roy = module.HasRailOffset ? module.RailOffsetY : 0d;
            void EmitWall(double ax, double ay, double bx, double by, int z0, int z1, double ix, double iy) {
                if (module.Axis != 0 || module.HasRailOffset) {
                    StationBlockAxis.OrientedModulePoint(module.X, module.Y, module.Axis, rox, roy, ax, ay, out ax, out ay);
                    StationBlockAxis.OrientedModulePoint(module.X, module.Y, module.Axis, rox, roy, bx, by, out bx, out by);
                    StationBlockAxis.RotateAxisVector(module.Axis, ix, iy, out ix, out iy);
                }
                walls.Add(new RampWall { Ax = ax, Ay = ay, Bx = bx, By = by, Z0 = z0, Z1 = z1, InwardX = ix, InwardY = iy });
            }
            for (int s = 1; s >= -1; s -= 2) {
                double ox = -uy * half * s, oy = ux * half * s;
                if (rise <= 1e-6) {
                    EmitWall(lowX - ux * extend + ox, lowY - uy * extend + oy,
                        lowX + ux * (length + extend) + ox, lowY + uy * (length + extend) + oy,
                        lowZ, lowZ, uy * s, -ux * s);
                } else {
                    for (int fz = lowZ; fz <= highZ; fz++) {
                        double t0 = Math.Max(0.0, (fz - heightBand - lowZ) / rise);
                        double t1 = Math.Min(1.0, (fz + heightBand - lowZ) / rise);
                        if (t1 <= t0 + 1e-6) continue;
                        double d0 = t0 * length - (t0 == 0.0 ? extend : 0.0);
                        double d1 = t1 * length + (t1 == 1.0 ? extend : 0.0);
                        EmitWall(lowX + ux * d0 + ox, lowY + uy * d0 + oy,
                            lowX + ux * d1 + ox, lowY + uy * d1 + oy,
                            fz, fz, uy * s, -ux * s);
                    }
                }
            }
            if (module.Type == "stair") unported.Add("stair-rails:" + module.Id);
        }

        static bool CrossesRampWall(List<RampWall> walls, double x, double y, double nx, double ny, double z) {
            foreach (var w in walls) {
                if (z < w.Z0 || z > w.Z1) continue;
                if (SegmentCross(x, y, nx, ny, w.Ax, w.Ay, w.Bx, w.By)) return true;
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

        // ------------------------------------------------------------- exit enclosure & derived floor

        public const double ExitHeight = 3.85;
        public const double ExitBackY = -5.5;
        public const double ExitFrontY = 2.3;
        public const double ExitGlassY0 = -5.5;
        public const double ExitGlassY1 = 1.8;
        public const double ExitWallInset = 0.06;
        public const double ExitLengthPivot = 2.0;
        public const double ExitLengthGrowth = 0.5;
        public const double ExitReferenceLength = 7.9;

        /// <summary>`exitLengthMetrics`: the house stretches with width above the 4 m reference.</summary>
        static double ExitLengthAt(StationModuleFact module, double y) {
            ExitSpan(module, out _, out double half);
            double extraWidth = Math.Max(0, half * 2 - 4.0);
            double scale = 1 + extraWidth * ExitLengthGrowth / ExitReferenceLength;
            return ExitLengthPivot + scale * (y - ExitLengthPivot);
        }

        internal struct ExitWallPlane {
            public bool AxisX;
            public double At, Min, Max, Z0, Z1;
            public double Ax, Ay, Bx, By;
        }

        /// <summary>
        /// True when <paramref name="module"/> is an enclosed head-house exit (not <c>headHouse: false</c>,
        /// not <c>doorway</c>, not <c>virtual</c>). Mirrors <c>isExitHeadHouse</c> + <c>headHouse !== false</c>.
        /// </summary>
        internal static bool HasHeadHouseShell(StationModuleFact module) {
            if (module.Type != "exit" || !module.HeadHouse) return false;
            return !string.Equals(module.ExitStyle, "doorway", StringComparison.Ordinal) &&
                   !string.Equals(module.ExitStyle, "virtual", StringComparison.Ordinal);
        }

        public static void ExitRotate(double lx, double ly, int rot, out double wx, out double wy) {
            switch (((rot % 4) + 4) % 4) {
                case 1: wx = -ly; wy = lx; break;
                case 2: wx = -lx; wy = -ly; break;
                case 3: wx = ly; wy = -lx; break;
                default: wx = lx; wy = ly; break;
            }
        }

        internal static void ExitSpan(StationModuleFact module, out double centre, out double half) {
            int bays = module.ExitBays >= 1 && module.ExitBays <= 6 ? module.ExitBays : 2;
            int width = module.ExitWidth;
            centre = (width == 1 || width == 2 ? width - 1 : bays - 1) * 0.5;
            half = (width >= 1 && width <= 8 ? width : bays + 2) * 0.5;
        }

        internal static void ExitWallPlanesFor(StationModuleFact module, List<ExitWallPlane> output) {
            if (!HasHeadHouseShell(module)) return;
            double cx = module.X + 0.5;
            double cy = module.Y + 0.5;
            int rot = ((module.Rot % 4) + 4) % 4;
            ExitSpan(module, out double centre, out double half);
            double side = half - ExitWallInset;
            double z0 = module.Z;
            double z1 = module.Z + ExitHeight;

            void AddSeg(double lx0, double ly0, double lx1, double ly1) {
                ExitRotate(lx0, ly0, rot, out double ax, out double ay);
                ExitRotate(lx1, ly1, rot, out double bx, out double by);
                double wax = cx + ax, way = cy + ay, wbx = cx + bx, wby = cy + by;
                if (Math.Abs(ax - bx) < 1e-9) {
                    output.Add(new ExitWallPlane {
                        AxisX = true,
                        At = wax,
                        Min = Math.Min(way, wby),
                        Max = Math.Max(way, wby),
                        Z0 = z0,
                        Z1 = z1,
                        Ax = wax, Ay = way, Bx = wbx, By = wby,
                    });
                } else {
                    output.Add(new ExitWallPlane {
                        AxisX = false,
                        At = way,
                        Min = Math.Min(wax, wbx),
                        Max = Math.Max(wax, wbx),
                        Z0 = z0,
                        Z1 = z1,
                        Ax = wax, Ay = way, Bx = wbx, By = wby,
                    });
                }
            }

            AddSeg(centre - side, ExitLengthAt(module, ExitGlassY0), centre - side, ExitLengthAt(module, ExitGlassY1));
            AddSeg(centre + side, ExitLengthAt(module, ExitGlassY0), centre + side, ExitLengthAt(module, ExitGlassY1));
            AddSeg(centre - side, ExitLengthAt(module, ExitBackY), centre + side, ExitLengthAt(module, ExitBackY));
        }

        internal static void ExitFootprintCellsFor(StationModuleFact module, List<(int X, int Y, int Z)> output) {
            if (!HasHeadHouseShell(module)) return;
            double cx = module.X + 0.5;
            double cy = module.Y + 0.5;
            int rot = ((module.Rot % 4) + 4) % 4;
            ExitSpan(module, out double centre, out double half);
            double lo = centre - half;
            double hi = centre + half;
            double x0 = double.PositiveInfinity, y0 = double.PositiveInfinity;
            double x1 = double.NegativeInfinity, y1 = double.NegativeInfinity;
            (double lx, double ly)[] corners = {
                (lo, ExitLengthAt(module, ExitBackY)), (hi, ExitLengthAt(module, ExitBackY)),
                (lo, ExitLengthAt(module, ExitFrontY)), (hi, ExitLengthAt(module, ExitFrontY)),
            };
            for (int c = 0; c < corners.Length; c++) {
                ExitRotate(corners[c].lx, corners[c].ly, rot, out double wx, out double wy);
                double px = cx + wx, py = cy + wy;
                if (px < x0) x0 = px;
                if (px > x1) x1 = px;
                if (py < y0) y0 = py;
                if (py > y1) y1 = py;
            }
            int ix0 = (int)Math.Floor(x0);
            int iy0 = (int)Math.Floor(y0);
            for (int x = ix0; x < x1; x++) {
                for (int y = iy0; y < y1; y++) {
                    output.Add((x, y, module.Z));
                }
            }
        }

        static void AppendExitFloors(List<CellShape> cells, StationSessionDocument document,
            StationWalkGraphOptions options, HashSet<string> authoredCoords) {
            var fp = new List<(int X, int Y, int Z)>(48);
            var added = new HashSet<string>(StringComparer.Ordinal);
            foreach (var module in document.Modules) {
                if (!HasHeadHouseShell(module)) continue;
                fp.Clear();
                ExitFootprintCellsFor(module, fp);
                for (int i = 0; i < fp.Count; i++) {
                    var (x, y, z) = fp[i];
                    string key = StationWalkGraph.CellKey(x, y, z);
                    if (authoredCoords.Contains(key) || !added.Add(key)) continue;
                    cells.Add(new CellShape {
                        X = x, Y = y, Z2 = z * 2, Solid = true,
                        Zone = ZoneOutside, Speed = options.UnknownFloorSpeed,
                    });
                }
            }
        }

        static List<ExitWallPlane> CollectExitWalls(StationSessionDocument document) {
            var walls = new List<ExitWallPlane>();
            foreach (var module in document.Modules) {
                if (HasHeadHouseShell(module)) ExitWallPlanesFor(module, walls);
            }
            return walls;
        }

        static bool CrossesExitWall(List<ExitWallPlane> walls, double x, double y, double nx, double ny, double z) {
            for (int i = 0; i < walls.Count; i++) {
                var w = walls[i];
                if (z < w.Z0 || z > w.Z1) continue;
                if (w.AxisX) {
                    if ((x - w.At) * (nx - w.At) >= 0) continue;
                    double cy = y + ((w.At - x) / (nx - x)) * (ny - y);
                    if (cy > w.Min && cy < w.Max) return true;
                } else {
                    if ((y - w.At) * (ny - w.At) >= 0) continue;
                    double cx = x + ((w.At - y) / (ny - y)) * (nx - x);
                    if (cx > w.Min && cx < w.Max) return true;
                }
            }
            return false;
        }

        sealed class EdgeList {
            public readonly List<int>[] To;
            public readonly List<double>[] Cost;
            public readonly List<int>[] Kind;
            public readonly List<int>[] Server;
            public EdgeList(int count) {
                To = new List<int>[count]; Cost = new List<double>[count];
                Kind = new List<int>[count]; Server = new List<int>[count];
                for (int i = 0; i < count; i++) {
                    To[i] = new List<int>(); Cost[i] = new List<double>();
                    Kind[i] = new List<int>(); Server[i] = new List<int>();
                }
            }
            public void Add(int from, int to, double cost, WalkEdgeKind kind, int server) {
                To[from].Add(to); Cost[from].Add(cost); Kind[from].Add((int)kind); Server[from].Add(server);
            }
        }
    }
}

using System;
using System.Collections.Generic;
using Metro.Sim;

namespace Metro.Build {
    /// <summary>Automatic station staff roles (port of <c>game/src/sim/stationStaff.ts:StaffRole</c>).</summary>
    public enum StaffRole {
        Security = 0,
        Ticketing = 1,
        Driver = 2,
        Store = 3,
        Office = 4,
        Mechanic = 5,
        Cleaner = 6,
    }

    /// <summary>Staff work tasks and animation clips (port of <c>StaffTask</c> + <c>StaffWorkClip</c>).</summary>
    public enum StaffTask {
        None = 0,
        ScreeningDesk = 1,
        Scanner = 2,
        Detector = 3,
        TicketBooth = 4,
        HelpDesk = 5,
        Checkout = 6,
        Counter = 7,
        Office = 8,
        Cabinet = 9,
        Inspection = 10,
        Driver = 11,
        ExpressDriver = 12,
        Bin = 13,
        Door = 14,
    }

    public static class StaffRoleNames {
        public static string Key(StaffRole role) {
            switch (role) {
                case StaffRole.Security: return "security";
                case StaffRole.Ticketing: return "ticketing";
                case StaffRole.Driver: return "driver";
                case StaffRole.Store: return "store";
                case StaffRole.Office: return "office";
                case StaffRole.Mechanic: return "mechanic";
                case StaffRole.Cleaner: return "cleaner";
                default: return "security";
            }
        }

        public static StaffTask DefaultClip(StaffRole role, bool seated = false) {
            if (role == StaffRole.Security && seated) return StaffTask.ScreeningDesk;
            switch (role) {
                case StaffRole.Security: return StaffTask.Detector;
                case StaffRole.Ticketing: return StaffTask.TicketBooth;
                case StaffRole.Driver: return StaffTask.Driver;
                case StaffRole.Store: return StaffTask.Checkout;
                case StaffRole.Office: return StaffTask.Office;
                case StaffRole.Mechanic: return StaffTask.Inspection;
                case StaffRole.Cleaner: return StaffTask.Bin;
                default: return StaffTask.Detector;
            }
        }

        public static string ClipName(StaffTask task) {
            switch (task) {
                case StaffTask.ScreeningDesk: return "screeningDesk";
                case StaffTask.Scanner: return "scanner";
                case StaffTask.Detector: return "detector";
                case StaffTask.TicketBooth: return "ticketBooth";
                case StaffTask.HelpDesk: return "helpDesk";
                case StaffTask.Checkout: return "checkout";
                case StaffTask.Counter: return "counter";
                case StaffTask.Office: return "office";
                case StaffTask.Cabinet: return "cabinet";
                case StaffTask.Inspection: return "inspection";
                case StaffTask.Driver: return "driver";
                case StaffTask.ExpressDriver: return "expressDriver";
                case StaffTask.Bin: return "bin";
                case StaffTask.Door: return "door";
                default: return "detector";
            }
        }

        public static double ClipDuration(StaffTask task) {
            switch (task) {
                case StaffTask.ScreeningDesk: return 8.0;
                case StaffTask.Scanner: return 7.0;
                case StaffTask.Detector: return 7.0;
                case StaffTask.TicketBooth: return 8.0;
                case StaffTask.HelpDesk: return 9.0;
                case StaffTask.Driver: return 9.0;
                case StaffTask.ExpressDriver: return 9.0;
                case StaffTask.Checkout: return 8.0;
                case StaffTask.Counter: return 8.0;
                case StaffTask.Office: return 8.0;
                case StaffTask.Cabinet: return 9.0;
                case StaffTask.Inspection: return 9.0;
                case StaffTask.Bin: return 5.0;
                case StaffTask.Door: return 0.9;
                default: return 7.0;
            }
        }

        public static bool IsSeatedClip(StaffTask task) =>
            task == StaffTask.ScreeningDesk || task == StaffTask.Driver ||
            task == StaffTask.ExpressDriver || task == StaffTask.Office ||
            task == StaffTask.TicketBooth || task == StaffTask.HelpDesk;
    }

    /// <summary>One document-space work or patrol waypoint (port of <c>StaffPoint</c>).</summary>
    public struct StaffPoint {
        public double X;
        public double Y;
        public double Z;
        /// <summary>Facing angle in radians; <c>double.NaN</c> marks a transit-only patrol waypoint.</summary>
        public double Yaw;
        public bool HasServiceWalk;
        public double ServiceWalk;
        public string DoorKey;
        public StaffTask Task;
    }

    /// <summary>One deterministic automatic staff assignment (port of <c>StaffPost</c>).</summary>
    public sealed class StaffPost {
        public string Id = "";
        public StaffRole Role;
        public StaffTask Task;
        public double X;
        public double Y;
        public double Z;
        public double Yaw;
        public bool Seated;
        public StaffPoint[] Patrol;
        public bool StaggerPatrol;

        public StaffPoint BasePoint => new StaffPoint {
            X = X,
            Y = Y,
            Z = Z,
            Yaw = Yaw,
            Task = Task,
        };
    }

    /// <summary>
    /// Port of <c>game/src/sim/stationStaff.ts</c>: derives deterministic automatic station
    /// staff posts and patrol loops from committed equipment, rooms, zones, and the walk graph.
    /// Pure C# (no UnityEngine references).
    /// </summary>
    public static class StationStaffPlanner {
        public const double OfficeShiftSeconds = 30.0 * 60.0;
        public const double MechanicInspectionSeconds = 12.0;
        const int DesksPerEmployee = 4;
        const int BinsPerCleaner = 20;
        const int MachinesPerMechanic = 20;
        const int MachineLinkSteps = 16;
        const int RailExclusionMargin = 3;
        const int ZoneNone = 0;
        const int ZoneUnpaid = 2;
        const int ZonePaid = 3;
        const int ZonePlatform = 4;
        const int ZoneRestricted = 5;

        static readonly (int Dx, int Dy)[] Cardinal = { (0, -1), (1, 0), (0, 1), (-1, 0) };

        sealed class ScreeningLane {
            public StationModuleRecord Base;
            public StationModuleRecord Scanner;
            public bool Detector;
        }

        struct WorkStop {
            public int Node;
            public StaffPoint Point;
        }

        struct RailExclusionBox {
            public int X0;
            public int X1;
            public int Y0;
            public int Y1;
            public int Z;
        }

        sealed class BodyEntry {
            public StationModuleRecord Module;
            public StationBox Envelope;
            public List<StationBox> Boxes;
        }

        sealed class StaffBodySpatialIndex {
            readonly Dictionary<(int X, int Y, int Z), List<BodyEntry>> buckets =
                new Dictionary<(int X, int Y, int Z), List<BodyEntry>>();
            readonly List<BodyEntry> broad = new List<BodyEntry>();

            public StaffBodySpatialIndex(StationIndex index) {
                if (index == null) return;
                foreach (var kv in index.ModulesByTypeMap) {
                    string type = kv.Key;
                    if (type == "shop" || type == "retail" || type == "sidewalk" || type == "lawn" ||
                        type == "tactile" || type == "floor-mark") {
                        continue;
                    }
                    var bucket = kv.Value;
                    for (int i = 0; i < bucket.Length; i++) {
                        var m = bucket[i];
                        if (m == null || StationFootprints.IsCeilingHung(m)) continue;
                        if (!StationFootprints.TryClearance(m, out var env, out _) || env.IsEmpty) continue;
                        // Match `sim/placement.ts:blockBodiesAt` (called by `equipmentIntersectsStaff`):
                        // hangers, canopy roofs, and non-block stairs use their multi-box bodies;
                        // escalators, walkways, and flat equipment reserve their full clearance envelope.
                        List<StationBox> boxes;
                        if (type == "hanger" || (type == "roof" && m.Config.Text("variant") == "canopy") ||
                            (type == "stair" && !m.Config.Bool("block"))) {
                            boxes = StationFootprints.CollisionBoxes(m, env);
                        } else {
                            boxes = new List<StationBox>(1) { env };
                        }
                        if (boxes == null || boxes.Count == 0) continue;
                        var bounds = StationFootprints.CollisionBounds(boxes);
                        var entry = new BodyEntry { Module = m, Envelope = bounds, Boxes = boxes };
                        int x0 = (int)Math.Floor(bounds.X0), x1 = (int)Math.Ceiling(bounds.X1) - 1;
                        int y0 = (int)Math.Floor(bounds.Y0), y1 = (int)Math.Ceiling(bounds.Y1) - 1;
                        int z0 = (int)Math.Floor(bounds.Z0), z1 = (int)Math.Ceiling(bounds.Z1) - 1;
                        long span = (long)(x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1);
                        if (span <= 0 || span > 64) {
                            broad.Add(entry);
                            continue;
                        }
                        for (int z = z0; z <= z1; z++) {
                            for (int y = y0; y <= y1; y++) {
                                for (int x = x0; x <= x1; x++) {
                                    var key = (x, y, z);
                                    if (!buckets.TryGetValue(key, out var list)) {
                                        list = new List<BodyEntry>(2);
                                        buckets[key] = list;
                                    }
                                    list.Add(entry);
                                }
                            }
                        }
                    }
                }
            }

            public bool Intersects(StationBox box, string ownId, bool allowAutoChair = false) {
                for (int i = 0; i < broad.Count; i++) {
                    if (EntryHits(broad[i], box, ownId, allowAutoChair)) return true;
                }
                int z0 = (int)Math.Floor(box.Z0);
                int y0 = (int)Math.Floor(box.Y0);
                int x0 = (int)Math.Floor(box.X0);
                for (int z = z0; z < box.Z1; z++) {
                    for (int y = y0; y < box.Y1; y++) {
                        for (int x = x0; x < box.X1; x++) {
                            if (!buckets.TryGetValue((x, y, z), out var list)) continue;
                            for (int i = 0; i < list.Count; i++) {
                                if (EntryHits(list[i], box, ownId, allowAutoChair)) return true;
                            }
                        }
                    }
                }
                return false;
            }

            static bool EntryHits(BodyEntry entry, StationBox box, string ownId, bool allowAutoChair) {
                if (!string.IsNullOrEmpty(ownId) && string.Equals(entry.Module.Id, ownId, StringComparison.Ordinal)) return false;
                if (allowAutoChair && entry.Module.Type == "bench" && entry.Module.Config.Bool("auto")) return false;
                if (!entry.Envelope.Overlaps(box)) return false;
                for (int i = 0; i < entry.Boxes.Count; i++) {
                    if (entry.Boxes[i].Overlaps(box)) return true;
                }
                return false;
            }
        }

        public static List<StaffPost> Build(StationDocument document, StationIndex index, StationWalkGraph graph) {
            var posts = new List<StaffPost>();
            if (document == null || graph == null) return posts;
            index ??= new StationIndex(document);

            var bodyIndex = new StaffBodySpatialIndex(index);
            var planIdx = StationCellPlans.ForIndex(index);
            HashSet<(int X, int Y)> groundHoles = null;
            bool VirtualSolidAt(int x, int y, int z) {
                if (z != StationFootprints.GroundZ) return false;
                var existing = index.GetCell(x, y, z);
                if (existing != null && existing.IsVoid) return false;
                if (groundHoles == null) {
                    groundHoles = new HashSet<(int X, int Y)>();
                    var tracks = index.ModulesOfType("track");
                    for (int i = 0; i < tracks.Count; i++) {
                        var tr = tracks[i];
                        if (tr != null && StationFootprints.TrackCutsGround(tr)) {
                            foreach (var cell in StationTunnelRules.Footprint(tr)) {
                                groundHoles.Add(((int)cell.X, (int)cell.Y));
                            }
                        }
                    }
                    var lifts = index.ModulesOfType("lift");
                    for (int i = 0; i < lifts.Count; i++) {
                        var lift = lifts[i];
                        if (lift == null) continue;
                        int lo = (int)Math.Round(Math.Min(lift.From?.Z ?? lift.Z, lift.To?.Z ?? lift.Z));
                        int hi = (int)Math.Round(Math.Max(lift.From?.Z ?? lift.Z, lift.To?.Z ?? lift.Z));
                        if (lo < StationFootprints.GroundZ && hi > StationFootprints.GroundZ) {
                            int size = StationFootprints.LiftSize(lift);
                            for (int dy = 0; dy < size; dy++) {
                                for (int dx = 0; dx < size; dx++) {
                                    groundHoles.Add((lift.X + dx, lift.Y + dy));
                                }
                            }
                        }
                    }
                }
                return !groundHoles.Contains((x, y));
            }

            bool HasClearance(StaffPoint point, string own = null, bool seated = false, StaffPoint? endPoint = null, bool allowAutoChair = false) {
                var end = endPoint ?? point;
                const double radius = 0.21;
                double height = seated ? 1.38 : 1.75;
                var box = new StationBox(
                    Math.Min(point.X, end.X) - radius,
                    Math.Min(point.Y, end.Y) - radius,
                    point.Z + 0.04,
                    Math.Max(point.X, end.X) + radius,
                    Math.Max(point.Y, end.Y) + radius,
                    point.Z + height);

                for (int y = (int)Math.Floor(box.Y0); y < box.Y1; y++) {
                    for (int x = (int)Math.Floor(box.X0); x < box.X1; x++) {
                        for (int z = (int)Math.Floor(box.Z0); z < box.Z1; z++) {
                            var cell = index.GetCell(x, y, z);
                            if (cell != null && cell.IsSolid) {
                                if (cell.HasPlan) continue;
                                var shape = StationCellRules.ShapeOf(cell.Tags);
                                if (shape.IsFull || shape.IsTriangle) return false;
                                var rects = shape.Kind == StationShapeKind.Cuts
                                    ? StationCellRules.CutRectangles(shape.Mask)
                                    : new List<StationCutRect> { StationCellRules.Bounds(shape) };
                                for (int r = 0; r < rects.Count; r++) {
                                    var part = rects[r];
                                    if (x + part.X0 < box.X1 && x + part.X1 > box.X0 &&
                                        y + part.Y0 < box.Y1 && y + part.Y1 > box.Y0) {
                                        return false;
                                    }
                                }
                            } else if (cell == null && z == 0 && VirtualSolidAt(x, y, z)) {
                                return false;
                            }
                        }
                    }
                }
                if (planIdx != null) {
                    double mx = (point.X + end.X) * 0.5, my = (point.Y + end.Y) * 0.5;
                    bool hasEnd = endPoint.HasValue;
                    for (int z = (int)Math.Floor(box.Z0); z < box.Z1; z++) {
                        var entries = planIdx.EntriesInBox(box.X0, box.Y0, box.X1, box.Y1, z);
                        for (int e = 0; e < entries.Count; e++) {
                            var entry = entries[e];
                            var shape = StationCellRules.ShapeOf(entry.Cell.Tags);
                            if (shape.IsTriangle && shape.Triangle != StationTriangleKind.Plan) continue;
                            for (int p = 0; p < entry.Polys.Length; p++) {
                                var poly = entry.Polys[p];
                                if (StationBlockPlans.CircleIntersectsPolygon(point.X, point.Y, radius, poly) ||
                                    StationBlockPlans.CircleIntersectsPolygon(end.X, end.Y, radius, poly) ||
                                    (hasEnd && StationBlockPlans.CircleIntersectsPolygon(mx, my, radius, poly))) {
                                    return false;
                                }
                            }
                        }
                    }
                }
                return !bodyIndex.Intersects(box, own, allowAutoChair);
            }

            bool StandsOnFloor(StaffPoint point) {
                int fx = (int)Math.Floor(point.X);
                int fy = (int)Math.Floor(point.Y);
                int fz = (int)Math.Floor(point.Z) - 1;
                if (planIdx != null) {
                    var hit = planIdx.EntryAt(point.X, point.Y, fz, 1e-4);
                    if (hit != null) return hit.Cell.IsSolid && StationZoneLimits.FloorSpeed(hit.Cell.FinishTop) > 0;
                }
                var floor = index.GetCell(fx, fy, fz);
                if (floor != null && !floor.HasPlan) {
                    return floor.IsSolid && StationZoneLimits.FloorSpeed(floor.FinishTop) > 0;
                }
                return VirtualSolidAt(fx, fy, fz);
            }

            // Collect and sort staff-attracting modules deterministically using type buckets.
            var modules = new List<StationModuleRecord>();
            var placedDoors = new HashSet<string>(StringComparer.Ordinal);
            var floorGlass = new List<StationModuleRecord>();
            foreach (var staffType in new[] { "desk", "booth", "checkout", "bin", "xray-scanner", "metal-detector", "electrical-cabinet", "ac-unit" }) {
                var list = index.ModulesOfType(staffType);
                for (int i = 0; i < list.Count; i++) {
                    var m = list[i];
                    if (m != null) modules.Add(m);
                }
            }
            var doorList = index.ModulesOfType("door");
            for (int i = 0; i < doorList.Count; i++) {
                var m = doorList[i];
                if (m != null && !string.IsNullOrEmpty(m.Id)) placedDoors.Add(m.Id);
            }
            var glassList = index.ModulesOfType("glass");
            for (int i = 0; i < glassList.Count; i++) {
                var m = glassList[i];
                if (m != null && StationFootprints.GlassStandsOnFloor(m.Config)) floorGlass.Add(m);
            }
            modules.Sort(ByLocation);

            // Build office room grouping (connected solid cells with room == "office" + shop kind=office).
            var rooms = new Dictionary<string, string>(StringComparer.Ordinal);
            var officeCells = new Dictionary<string, StationCellRecord>(StringComparer.Ordinal);
            var officeKeys = new List<string>();
            foreach (var c in document.Cells) {
                if (c == null) continue;
                if (c.IsSolid && c.Room == "office") {
                    string key = StationWalkGraph.CellKey(c.X, c.Y, c.Z);
                    if (!officeCells.ContainsKey(key)) {
                        officeCells[key] = c;
                        officeKeys.Add(key);
                    }
                }
            }
            var floodQueue = new List<StationCellRecord>();
            for (int i = 0; i < officeKeys.Count; i++) {
                string key = officeKeys[i];
                if (rooms.ContainsKey(key)) continue;
                floodQueue.Clear();
                floodQueue.Add(officeCells[key]);
                rooms[key] = key;
                for (int q = 0; q < floodQueue.Count; q++) {
                    var c = floodQueue[q];
                    for (int d = 0; d < Cardinal.Length; d++) {
                        string next = StationWalkGraph.CellKey(c.X + Cardinal[d].Dx, c.Y + Cardinal[d].Dy, c.Z);
                        if (officeCells.TryGetValue(next, out var neighbour) && !rooms.ContainsKey(next)) {
                            rooms[next] = key;
                            floodQueue.Add(neighbour);
                        }
                    }
                }
            }
            var shopList = index.ModulesOfType("shop");
            for (int i = 0; i < shopList.Count; i++) {
                var m = shopList[i];
                if (m == null || m.Config.Text("kind") != "office") continue;
                int mw = Math.Max(1, m.Width), mh = Math.Max(1, m.Depth);
                for (int y = m.Y; y < m.Y + mh; y++) {
                    for (int x = m.X; x < m.X + mw; x++) {
                        string key = StationWalkGraph.CellKey(x, y, m.Z);
                        if (!rooms.ContainsKey(key)) rooms[key] = m.Id;
                    }
                }
            }

            var desks = new Dictionary<string, List<StationModuleRecord>>(StringComparer.Ordinal);
            var deskRoomOrder = new List<string>();
            var screening = new List<ScreeningLane>();
            var occupied = new HashSet<string>(StringComparer.Ordinal);
            var bins = new List<StationModuleRecord>();
            var machines = new Dictionary<int, StaffPost>();
            var machineOrder = new List<int>();
            var railExclusion = BuildRailExclusion(document, index);
            bool NearRail(int x, int y, int z) {
                for (int r = 0; r < railExclusion.Count; r++) {
                    var box = railExclusion[r];
                    if (Math.Abs(box.Z - z) <= 2 && x >= box.X0 && x <= box.X1 && y >= box.Y0 && y <= box.Y1) {
                        return true;
                    }
                }
                return false;
            }
            bool NearRailNode(int node) =>
                NearRail((int)Math.Floor(graph.NodeX[node]), (int)Math.Floor(graph.NodeY[node]), (int)Math.Floor(graph.NodeZ[node]) - 1);

            StaffPost Add(StationModuleRecord m, StaffRole role, StaffTask task, StaffPoint point, bool seated = false, bool allowAutoChair = false) {
                if (!StandsOnFloor(point) || !HasClearance(point, m.Id, seated, null, allowAutoChair)) return null;
                var post = new StaffPost {
                    Id = m.Id ?? "",
                    Role = role,
                    Task = task,
                    X = point.X,
                    Y = point.Y,
                    Z = point.Z,
                    Yaw = point.Yaw,
                    Seated = seated,
                };
                posts.Add(post);
                return post;
            }

            for (int i = 0; i < modules.Count; i++) {
                var m = modules[i];
                switch (m.Type) {
                    case "desk":
                        if (m.Config.Text("variant") == "screening") {
                            if (Add(m, StaffRole.Security, StaffTask.ScreeningDesk, LocalPoint(m, 1.34, -0.10, Math.PI * 0.5), true) != null) {
                                screening.Add(new ScreeningLane { Base = m });
                            }
                        } else {
                            string deskCellKey = StationWalkGraph.CellKey(m.X, m.Y, m.Z);
                            occupied.Add(deskCellKey);
                            string room = rooms.TryGetValue(deskCellKey, out var foundRoom) ? foundRoom : ("open:" + m.Z);
                            if (!desks.TryGetValue(room, out var group)) {
                                group = new List<StationModuleRecord>();
                                desks[room] = group;
                                deskRoomOrder.Add(room);
                            }
                            group.Add(m);
                        }
                        break;

                    case "booth": {
                        int rot = ((int)Math.Round(m.Config.Number("front", 0)) % 4 + 4) % 4;
                        double w = Math.Max(1, m.Width);
                        double h = Math.Max(1, m.Depth);
                        double depth = (rot & 1) != 0 ? w : h;
                        double width = (rot & 1) != 0 ? h : w;
                        bool info = m.Config.Text("kind") == "info";
                        double counterDepth = Math.Min(0.55, Math.Min(width / 3.0, depth / 3.0));
                        bool hasFrontDesk = false;
                        double localU = 0.0;
                        if (width >= 3.0 && depth >= 3.0) {
                            var boothDesks = StationBoothLayout.Workstations(info, (float)width, (float)depth);
                            for (int d = 0; d < boothDesks.Count; d++) {
                                if (boothDesks[d].Turn == 0) {
                                    localU = boothDesks[d].X;
                                    hasFrontDesk = true;
                                    break;
                                }
                            }
                        }
                        double localV = hasFrontDesk
                            ? counterDepth + 0.43 - depth * 0.5
                            : Math.Min(depth - counterDepth - 0.18, counterDepth + 0.33) - depth * 0.5;
                        var (dx, dy) = StationStaffDoorways.RotateLocal(rot, localU, localV);
                        Add(m, StaffRole.Ticketing,
                            info ? StaffTask.HelpDesk : StaffTask.TicketBooth,
                            new StaffPoint {
                                X = m.X + w * 0.5 + dx,
                                Y = m.Y + h * 0.5 + dy,
                                Z = m.Z + 1,
                                Yaw = (rot - 1) * (Math.PI * 0.5),
                            }, seated: true, allowAutoChair: hasFrontDesk);
                        break;
                    }

                    case "checkout": {
                        string variant = CounterVariant(m.Config.Text("variant"));
                        double localU = variant.StartsWith("cafe", StringComparison.Ordinal) ? -0.12 : 0.0;
                        Add(m, StaffRole.Store,
                            variant == "checkout" ? StaffTask.Checkout : StaffTask.Counter,
                            LocalPoint(m, localU, 0.70, -Math.PI * 0.5));
                        break;
                    }

                    case "bin":
                        bins.Add(m);
                        occupied.Add(StationWalkGraph.CellKey(m.X, m.Y, m.Z));
                        break;

                    case "electrical-cabinet":
                    case "ac-unit": {
                        if (m.Type == "ac-unit" && StationFootprints.IsCompactAcUnit(m.Config)) break;
                        var point = LocalPoint(m, 1.0, -0.88, Math.PI * 0.5);
                        if (TryNodeForPoint(graph, point, out int node) &&
                            !NearRailNode(node) &&
                            !MachineNearRail(m, NearRail) &&
                            HasClearance(point, m.Id)) {
                            if (!machines.ContainsKey(node)) machineOrder.Add(node);
                            machines[node] = new StaffPost {
                                Id = m.Id ?? "",
                                Role = StaffRole.Mechanic,
                                Task = StaffTask.Cabinet,
                                X = point.X,
                                Y = point.Y,
                                Z = point.Z,
                                Yaw = point.Yaw,
                            };
                        }
                        break;
                    }
                }
            }

            for (int i = 0; i < posts.Count; i++) {
                var bp = posts[i].BasePoint;
                occupied.Add(TryNodeForPoint(graph, bp, out int pn) ? graph.NodeKey[pn] : PointKey(bp));
            }

            // Match xray-scanners then metal-detectors to nearby screening lanes (<= 3 m), or staff standalone units.
            for (int pass = 0; pass < 2; pass++) {
                bool isScanner = pass == 0;
                string targetType = isScanner ? "xray-scanner" : "metal-detector";
                for (int i = 0; i < modules.Count; i++) {
                    var m = modules[i];
                    if (m.Type != targetType) continue;
                    ScreeningLane nearest = null;
                    double nearestDistance = double.PositiveInfinity;
                    for (int s = 0; s < screening.Count; s++) {
                        var lane = screening[s];
                        if (lane.Base.Z != m.Z || (isScanner ? lane.Scanner != null : lane.Detector)) continue;
                        var anchor = lane.Scanner ?? lane.Base;
                        double distance = Hypot(anchor.X - m.X, anchor.Y - m.Y);
                        if (distance <= 3.0 && distance < nearestDistance) {
                            nearest = lane;
                            nearestDistance = distance;
                        }
                    }
                    if (nearest != null) {
                        if (isScanner) nearest.Scanner = m;
                        else nearest.Detector = true;
                        continue;
                    }
                    int[] bays = isScanner ? new[] { 2, 0, 1 } : new[] { 0 };
                    int[] sides = { 1, -1 };
                    bool placed = false;
                    for (int b = 0; b < bays.Length && !placed; b++) {
                        int bay = bays[b];
                        for (int s = 0; s < sides.Length && !placed; s++) {
                            int side = sides[s];
                            var candPoint = LocalPoint(
                                m,
                                isScanner ? bay : side,
                                isScanner ? side * 0.84 : 0.0,
                                isScanner ? -side * (Math.PI * 0.5) : (side > 0 ? Math.PI : 0.0));
                            var candTask = isScanner && bay != 1 ? StaffTask.Scanner : StaffTask.Detector;
                            if (!TryNodeForPoint(graph, candPoint, out int candNode) ||
                                occupied.Contains(graph.NodeKey[candNode]) ||
                                !HasClearance(candPoint, m.Id)) {
                                continue;
                            }
                            if (Add(m, StaffRole.Security, candTask, candPoint) != null) {
                                occupied.Add(graph.NodeKey[candNode]);
                                screening.Add(isScanner
                                    ? new ScreeningLane { Base = m, Scanner = m }
                                    : new ScreeningLane { Base = m, Detector = true });
                                placed = true;
                            }
                        }
                    }
                }
            }

            var aisleVerdicts = new Dictionary<int, bool>();
            bool AisleClear(int node) {
                if (occupied.Contains(graph.NodeKey[node]) ||
                    graph.ServerForNode.ContainsKey(node) ||
                    graph.IsScreeningNode(node)) {
                    return false;
                }
                if (!aisleVerdicts.TryGetValue(node, out bool clear)) {
                    string doorId = null;
                    if (graph.StaffDoorLinks.TryGetValue(node, out var links)) {
                        for (int l = 0; l < links.Count; l++) {
                            if (placedDoors.Contains(links[l].Key)) {
                                doorId = links[l].Key;
                                break;
                            }
                        }
                    }
                    clear = HasClearance(PointAt(graph, node), doorId);
                    aisleVerdicts[node] = clear;
                }
                return clear;
            }

            // Office desk groups: 1 employee per 4 desks per room (or open floor), patrolling between assigned desks.
            for (int r = 0; r < deskRoomOrder.Count; r++) {
                string room = deskRoomOrder[r];
                var group = desks[room];
                for (int start = 0; start < group.Count; start += DesksPerEmployee) {
                    int count = Math.Min(DesksPerEmployee, group.Count - start);
                    int middle = (count - 1) / 2;
                    var available = new List<(StationModuleRecord Desk, StaffPoint Point, int Node)>(count);
                    for (int k = 0; k < count; k++) {
                        var desk = group[start + ((middle + k) % count)];
                        var point = LocalPoint(desk, 0.0, -0.10, Math.PI * 0.5);
                        if (!StandsOnFloor(point) || !HasClearance(point, desk.Id, true)) continue;
                        point.Task = StaffTask.Office;
                        var aisle = LocalPoint(desk, 0.0, -1.0, 0.0);
                        int aisleNode = -1;
                        if (TryNodeForPoint(graph, aisle, out int candidateNode) &&
                            TryNodeForPoint(graph, point, out int seatNode)) {
                            bool reachable = false;
                            WalkNeighbours(graph, seatNode, next => { if (next == candidateNode) reachable = true; });
                            if (reachable && AisleClear(candidateNode) && HasClearance(point, desk.Id, false, aisle)) {
                                aisleNode = candidateNode;
                            }
                        }
                        available.Add((desk, point, aisleNode));
                    }
                    if (available.Count == 0) continue;
                    var first = available[0];
                    var post = Add(first.Desk, StaffRole.Office, StaffTask.Office, first.Point, true);
                    if (post == null || first.Node < 0 || available.Count < 2) continue;

                    var stops = new List<WorkStop>(available.Count);
                    var access = new HashSet<int>();
                    for (int a = 0; a < available.Count; a++) {
                        if (available[a].Node >= 0) {
                            stops.Add(new WorkStop { Node = available[a].Node, Point = available[a].Point });
                            access.Add(available[a].Node);
                        }
                    }
                    bool openRoom = room.StartsWith("open:", StringComparison.Ordinal);
                    var patrol = WorkLoop(graph, stops, node =>
                        AisleClear(node) && (access.Contains(node) ||
                            (openRoom
                                ? graph.NodeZone[node] != ZoneRestricted
                                : (rooms.TryGetValue(graph.NodeKey[node], out var rKey) && string.Equals(rKey, room, StringComparison.Ordinal)))),
                        approach: true);
                    if (patrol != null) {
                        post.Patrol = patrol;
                        post.StaggerPatrol = true;
                    }
                }
            }

            if (machines.Count > 0) {
                AddMechanics(graph, posts, machines, machineOrder, AisleClear, NearRailNode);
            }
            for (int i = 0; i < posts.Count; i++) {
                var bp = posts[i].BasePoint;
                occupied.Add(TryNodeForPoint(graph, bp, out int pn) ? graph.NodeKey[pn] : PointKey(bp));
            }
            if (bins.Count > 0) {
                AddCleaners(floorGlass, graph, bins, posts, AisleClear, (p, o, s, e) => HasClearance(p, o, s, e));
            }
            return posts;
        }

        static StaffPoint LocalPoint(StationModuleRecord mod, double u, double v, double yaw) =>
            LocalPoint(mod, u, v, yaw, mod.Rotation);

        static StaffPoint LocalPoint(StationModuleRecord mod, double u, double v, double yaw, int rot) {
            double fullRot = rot + mod.Axis / 90.0;
            double deltaY = StationModuleAlign.DeltaY(
                mod.Type,
                mod.Config.Text("variant"),
                mod.Config.Text("mount"),
                mod.Config.Text("style"),
                mod.Config.Has("curtainHeight"),
                mod.Config.Text("align"));
            StationModuleAlign.WorldOffset(fullRot, 0.0, deltaY, out double ax, out double ay);
            StationBlockAxis.RotateLocal(fullRot, u, v, out double dx, out double dy);
            return new StaffPoint {
                X = mod.X + 0.5 + mod.RailOffsetX + ax + dx,
                Y = mod.Y + 0.5 + mod.RailOffsetY + ay + dy,
                Z = mod.Z + 1,
                Yaw = yaw + fullRot * (Math.PI * 0.5),
            };
        }

        static StaffPoint PointAt(StationWalkGraph graph, int node, double yaw = 0.0) => new StaffPoint {
            X = graph.NodeX[node],
            Y = graph.NodeY[node],
            Z = graph.NodeZ[node],
            Yaw = yaw,
        };

        static string PointKey(StaffPoint point) =>
            StationWalkGraph.CellKey((int)Math.Floor(point.X), (int)Math.Floor(point.Y), (int)Math.Floor(point.Z) - 1);

        static bool TryNodeForPoint(StationWalkGraph graph, StaffPoint point, out int node) =>
            graph.TryNodeAtWorld(point.X, point.Y, (int)Math.Floor(point.Z) - 1, out node);

        static int ByLocation(StationModuleRecord a, StationModuleRecord b) {
            int cmp = a.Z.CompareTo(b.Z);
            if (cmp != 0) return cmp;
            cmp = a.Y.CompareTo(b.Y);
            if (cmp != 0) return cmp;
            cmp = a.X.CompareTo(b.X);
            if (cmp != 0) return cmp;
            return string.CompareOrdinal(a.Id ?? "", b.Id ?? "");
        }

        static string CounterVariant(string value) {
            if (value == "checkout" || value == "generic" || value == "cafe" || value == "cafe-pastry") return value;
            return "checkout";
        }

        static double Hypot(double dx, double dy) => Math.Sqrt(dx * dx + dy * dy);

        static void WalkNeighbours(StationWalkGraph graph, int node, Action<int> accept) {
            var adjTo = graph.AdjTo[node];
            var adjKind = graph.AdjKind[node];
            if (adjTo == null || adjKind == null) return;
            double z = graph.NodeZ[node];
            for (int e = 0; e < adjTo.Length; e++) {
                int next = adjTo[e];
                if (adjKind[e] == (int)WalkEdgeKind.Walk && Math.Abs(graph.NodeZ[next] - z) < 1e-6) {
                    accept(next);
                }
            }
        }

        static void StaffPatrolNeighbours(StationWalkGraph graph, int node, Func<int, bool> allow, Action<int> accept) {
            int x = (int)Math.Floor(graph.NodeX[node]);
            int y = (int)Math.Floor(graph.NodeY[node]);
            int z = (int)Math.Floor(graph.NodeZ[node]) - 1;
            WalkNeighbours(graph, node, next => {
                if (!allow(next)) return;
                if (graph.PlanNodeIndex == null) {
                    int nx = (int)Math.Floor(graph.NodeX[next]);
                    int ny = (int)Math.Floor(graph.NodeY[next]);
                    if (x != nx && y != ny) {
                        if (!graph.TryNode(nx, y, z, out int sideX) ||
                            !graph.TryNode(x, ny, z, out int sideY) ||
                            !allow(sideX) || !allow(sideY)) {
                            return;
                        }
                    }
                }
                accept(next);
            });
            if (graph.StaffDoorLinks.TryGetValue(node, out var links)) {
                for (int i = 0; i < links.Count; i++) {
                    int to = links[i].To;
                    if (allow(to)) accept(to);
                }
            }
        }

        static string FindDoorKey(StationWalkGraph graph, int from, int to) {
            if (!graph.StaffDoorLinks.TryGetValue(from, out var links)) return null;
            for (int i = 0; i < links.Count; i++) {
                if (links[i].To == to) return links[i].Key;
            }
            return null;
        }

        static StaffPoint[] WorkLoop(StationWalkGraph graph, List<WorkStop> stops, Func<int, bool> allow, bool approach) {
            if (stops.Count < 2) return null;

            List<int> PathBetween(int from, int to) {
                var parents = new Dictionary<int, int> { [from] = from };
                var queue = new List<int> { from };
                for (int q = 0; q < queue.Count; q++) {
                    int cur = queue[q];
                    if (parents.ContainsKey(to)) break;
                    StaffPatrolNeighbours(graph, cur, allow, next => {
                        if (parents.ContainsKey(next)) return;
                        parents[next] = cur;
                        queue.Add(next);
                    });
                }
                if (!parents.ContainsKey(to)) return null;
                var path = new List<int> { to };
                while (path[path.Count - 1] != from) {
                    path.Add(parents[path[path.Count - 1]]);
                }
                path.Reverse();
                return path;
            }

            var patrol = new List<StaffPoint>();
            void Append(WorkStop from, List<int> path) {
                if (approach) {
                    patrol.Add(from.Point);
                } else {
                    var p = from.Point;
                    if (path.Count > 1) p.DoorKey = FindDoorKey(graph, path[0], path[1]);
                    patrol.Add(p);
                }
                int startIdx = approach ? 0 : 1;
                int endIdx = approach ? path.Count : path.Count - 1;
                for (int i = startIdx; i < endIdx; i++) {
                    var wp = PointAt(graph, path[i], double.NaN);
                    if (i + 1 < path.Count) wp.DoorKey = FindDoorKey(graph, path[i], path[i + 1]);
                    patrol.Add(wp);
                }
            }

            var first = stops[0];
            var current = first;
            for (int s = 1; s < stops.Count; s++) {
                var stop = stops[s];
                var path = PathBetween(current.Node, stop.Node);
                if (path == null) continue;
                Append(current, path);
                current = stop;
            }
            if (current.Node == first.Node) return null;
            var returnPath = PathBetween(current.Node, first.Node);
            if (returnPath == null) return null;
            Append(current, returnPath);
            return patrol.ToArray();
        }

        static List<RailExclusionBox> BuildRailExclusion(StationDocument document, StationIndex index) {
            var boxes = new List<RailExclusionBox>();
            if (document == null) return boxes;
            var tracks = index != null ? index.ModulesOfType("track") : document.Modules;
            for (int i = 0; i < tracks.Count; i++) {
                var m = tracks[i];
                if (m == null || m.Type != "track") continue;
                var cells = StationTunnelRules.Footprint(m);
                int x0 = int.MaxValue, y0 = int.MaxValue, x1 = int.MinValue, y1 = int.MinValue;
                for (int c = 0; c < cells.Length; c++) {
                    int x = (int)Math.Round(cells[c].X), y = (int)Math.Round(cells[c].Y);
                    if (x < x0) x0 = x;
                    if (y < y0) y0 = y;
                    if (x > x1) x1 = x;
                    if (y > y1) y1 = y;
                }
                if (x0 <= x1) {
                    boxes.Add(new RailExclusionBox {
                        X0 = x0 - RailExclusionMargin,
                        X1 = x1 + RailExclusionMargin,
                        Y0 = y0 - RailExclusionMargin,
                        Y1 = y1 + RailExclusionMargin,
                        Z = m.Z,
                    });
                }
            }
            foreach (var c in document.Cells) {
                if (c != null && c.IsSolid && string.Equals(c.FinishTop, "floor.track", StringComparison.Ordinal)) {
                    boxes.Add(new RailExclusionBox {
                        X0 = c.X - RailExclusionMargin,
                        X1 = c.X + RailExclusionMargin,
                        Y0 = c.Y - RailExclusionMargin,
                        Y1 = c.Y + RailExclusionMargin,
                        Z = c.Z,
                    });
                }
            }
            return boxes;
        }

        static bool MachineNearRail(StationModuleRecord m, Func<int, int, int, bool> nearRail) {
            int w = 3;
            int d = m.Type == "ac-unit" ? 2 : 1;
            for (int u = 0; u < w; u++) {
                for (int v = 0; v < d; v++) {
                    var (dx, dy) = StationStaffDoorways.RotateLocal(m.Rotation, u, v);
                    StationBlockAxis.AxisStep(m.X, m.Y, m.Z, m.Axis, dx, dy, out int gx, out int gy);
                    if (nearRail(gx, gy, m.Z)) return true;
                }
            }
            return false;
        }

        static bool[] StationZoneAccessible(StationWalkGraph graph) {
            bool hasExplicitStationZone = false;
            for (int n = 0; n < graph.NodeCount; n++) {
                int z = graph.NodeZone[n];
                if (z == ZoneUnpaid || z == ZonePaid || z == ZonePlatform) {
                    hasExplicitStationZone = true;
                    break;
                }
            }
            bool IsStationZone(int z) => hasExplicitStationZone
                ? (z == ZoneUnpaid || z == ZonePaid || z == ZonePlatform)
                : z == ZoneNone;

            var revCount = new int[graph.NodeCount];
            for (int u = 0; u < graph.NodeCount; u++) {
                var adj = graph.AdjTo[u];
                if (adj == null) continue;
                for (int e = 0; e < adj.Length; e++) revCount[adj[e]]++;
            }
            var revStart = new int[graph.NodeCount + 1];
            for (int n = 0; n < graph.NodeCount; n++) revStart[n + 1] = revStart[n] + revCount[n];
            var revTo = new int[revStart[graph.NodeCount]];
            var revCursor = new int[graph.NodeCount];
            Array.Copy(revStart, revCursor, graph.NodeCount);
            for (int u = 0; u < graph.NodeCount; u++) {
                var adj = graph.AdjTo[u];
                if (adj == null) continue;
                for (int e = 0; e < adj.Length; e++) revTo[revCursor[adj[e]]++] = u;
            }

            var reachable = new bool[graph.NodeCount];
            var queue = new List<int>();
            for (int n = 0; n < graph.NodeCount; n++) {
                if (IsStationZone(graph.NodeZone[n])) {
                    reachable[n] = true;
                    queue.Add(n);
                }
            }
            for (int q = 0; q < queue.Count; q++) {
                int n = queue[q];
                var adj = graph.AdjTo[n];
                if (adj != null) {
                    for (int e = 0; e < adj.Length; e++) {
                        int to = adj[e];
                        if (!reachable[to]) { reachable[to] = true; queue.Add(to); }
                    }
                }
                for (int e = revStart[n]; e < revStart[n + 1]; e++) {
                    int to = revTo[e];
                    if (!reachable[to]) { reachable[to] = true; queue.Add(to); }
                }
                if (graph.StaffDoorLinks.TryGetValue(n, out var links)) {
                    for (int l = 0; l < links.Count; l++) {
                        int to = links[l].To;
                        if (!reachable[to]) { reachable[to] = true; queue.Add(to); }
                    }
                }
            }
            return reachable;
        }

        static void AddMechanics(
            StationWalkGraph graph,
            List<StaffPost> posts,
            Dictionary<int, StaffPost> machines,
            List<int> machineOrder,
            Func<int, bool> clear,
            Func<int, bool> nearRailNode) {
            var accessible = StationZoneAccessible(graph);
            bool MechanicAisle(int node) => clear(node) && !nearRailNode(node);
            bool RestrictedAisle(int node) => graph.NodeZone[node] == ZoneRestricted && MechanicAisle(node);

            var eligible = new Dictionary<int, StaffPost>();
            var eligibleOrder = new List<int>();
            for (int i = 0; i < machineOrder.Count; i++) {
                int node = machineOrder[i];
                if (accessible[node] && MechanicAisle(node) && machines.TryGetValue(node, out var post)) {
                    eligible[node] = post;
                    eligibleOrder.Add(node);
                }
            }
            if (eligible.Count == 0) return;

            var claimed = new HashSet<int>();
            var cluster = new List<int>();
            var bestDist = new Dictionary<int, int>();
            var queue = new List<int>();
            var room = new List<int>();
            var roomVisited = new HashSet<int>();

            for (int i = 0; i < eligibleOrder.Count; i++) {
                int seed = eligibleOrder[i];
                if (claimed.Contains(seed)) continue;
                claimed.Add(seed);
                cluster.Clear();
                cluster.Add(seed);
                bestDist.Clear();
                bestDist[seed] = 0;
                queue.Clear();
                queue.Add(seed);
                for (int q = 0; q < queue.Count; q++) {
                    int cur = queue[q];
                    int dist = bestDist[cur];
                    if (dist >= MachineLinkSteps) continue;
                    StaffPatrolNeighbours(graph, cur, MechanicAisle, next => {
                        int nextDist = dist + 1;
                        if (eligible.ContainsKey(next) && !claimed.Contains(next) && cluster.Count < MachinesPerMechanic) {
                            claimed.Add(next);
                            cluster.Add(next);
                            nextDist = 0;
                        }
                        if (!bestDist.TryGetValue(next, out int prev) || nextDist < prev) {
                            bestDist[next] = nextDist;
                            queue.Add(next);
                        }
                    });
                }

                var stops = new List<WorkStop>(cluster.Count + 1);
                for (int c = 0; c < cluster.Count; c++) {
                    int n = cluster[c];
                    stops.Add(new WorkStop { Node = n, Point = eligible[n].BasePoint });
                }
                if (stops.Count == 1 && graph.NodeZone[seed] == ZoneRestricted) {
                    room.Clear();
                    roomVisited.Clear();
                    room.Add(seed);
                    roomVisited.Add(seed);
                    for (int q = 0; q < room.Count; q++) {
                        StaffPatrolNeighbours(graph, room[q], RestrictedAisle, next => {
                            if (roomVisited.Add(next)) room.Add(next);
                        });
                    }
                    double farthest = -1.0;
                    int inspection = -1;
                    for (int q = 0; q < room.Count; q++) {
                        int cand = room[q];
                        if (cand == seed) continue;
                        double dist = Hypot(graph.NodeX[cand] - graph.NodeX[seed], graph.NodeY[cand] - graph.NodeY[seed]);
                        if (dist > farthest) {
                            farthest = dist;
                            inspection = cand;
                        }
                    }
                    if (inspection >= 0) {
                        var insp = PointAt(graph, inspection);
                        insp.Task = StaffTask.Inspection;
                        stops.Add(new WorkStop { Node = inspection, Point = insp });
                    }
                }

                bool allRestricted = true;
                for (int s = 0; s < stops.Count; s++) {
                    if (graph.NodeZone[stops[s].Node] != ZoneRestricted) { allRestricted = false; break; }
                }
                StaffPoint[] patrol = allRestricted ? WorkLoop(graph, stops, RestrictedAisle, approach: false) : null;
                if (patrol == null) patrol = WorkLoop(graph, stops, MechanicAisle, approach: false);

                var first = eligible[stops[0].Node];
                posts.Add(new StaffPost {
                    Id = first.Id,
                    Role = StaffRole.Mechanic,
                    Task = first.Task != StaffTask.None ? first.Task : StaffTask.Cabinet,
                    X = first.X,
                    Y = first.Y,
                    Z = first.Z,
                    Yaw = first.Yaw,
                    Patrol = patrol,
                    StaggerPatrol = true,
                });
            }
        }

        static void AddCleaners(
            List<StationModuleRecord> floorGlass,
            StationWalkGraph graph,
            List<StationModuleRecord> bins,
            List<StaffPost> posts,
            Func<int, bool> aisleClear,
            Func<StaffPoint, string, bool, StaffPoint?, bool> hasClearance) {
            var stops = new Dictionary<int, StaffPoint>();
            var stopOrder = new List<int>();
            for (int b = 0; b < bins.Count; b++) {
                var bin = bins[b];
                int rot = bin.Rotation;
                double fullRot = bin.EffectiveRotation;
                bool hasBinNode = graph.TryNode(bin.X, bin.Y, bin.Z, out int binNode);
                var centre = LocalPoint(bin, 0.0, 0.5 - 0.436 * 0.5, 0.0);
                BinCurtainOffset(floorGlass, bin, out double sx, out double sy);
                centre.X += sx;
                centre.Y += sy;

                for (int d = 0; d < Cardinal.Length; d++) {
                    var point = LocalPoint(bin, Cardinal[d].Dx, Cardinal[d].Dy, 0.0, rot);
                    if (!TryNodeForPoint(graph, point, out int node) ||
                        !aisleClear(node) || stops.ContainsKey(node) ||
                        graph.NodeZone[node] == ZoneRestricted) {
                        continue;
                    }
                    if (hasBinNode && FindDoorKey(graph, node, binNode) != null) continue;
                    point.Yaw = Math.Atan2(centre.Y - point.Y, centre.X - point.X);
                    double distance = Hypot(centre.X - point.X, centre.Y - point.Y);
                    var (u, v) = StationStaffDoorways.RotateLocal(-fullRot, centre.X - point.X, centre.Y - point.Y);
                    double rimU = Math.Abs(u) > 1e-9 ? 0.44 / Math.Abs(u) : double.PositiveInfinity;
                    double rimV = Math.Abs(v) > 1e-9 ? 0.21 / Math.Abs(v) : double.PositiveInfinity;
                    double rim = distance * Math.Min(rimU, rimV);
                    double walk = Math.Max(0.0, distance - rim - 0.51);
                    point.HasServiceWalk = true;
                    point.ServiceWalk = walk;
                    var end = new StaffPoint {
                        X = point.X + Math.Cos(point.Yaw) * walk,
                        Y = point.Y + Math.Sin(point.Yaw) * walk,
                        Z = point.Z,
                        Yaw = point.Yaw,
                    };
                    if (!hasClearance(point, bin.Id, false, end)) continue;
                    stops[node] = point;
                    stopOrder.Add(node);
                    break;
                }
            }

            if (stopOrder.Count == 0) return;

            var parents = new int[graph.NodeCount];
            for (int i = 0; i < parents.Length; i++) parents[i] = -1;
            var depths = new int[graph.NodeCount];
            var components = new List<List<int>>();
            bool CanPatrol(int node) => aisleClear(node) && graph.NodeZone[node] != ZoneRestricted;
            var queue = new List<int>();
            for (int s = 0; s < stopOrder.Count; s++) {
                int startNode = stopOrder[s];
                if (parents[startNode] != -1) continue;
                queue.Clear();
                queue.Add(startNode);
                var targets = new List<int>();
                parents[startNode] = startNode;
                for (int q = 0; q < queue.Count; q++) {
                    int next = queue[q];
                    if (stops.ContainsKey(next)) targets.Add(next);
                    StaffPatrolNeighbours(graph, next, CanPatrol, neighbour => {
                        if (parents[neighbour] != -1) return;
                        parents[neighbour] = next;
                        depths[neighbour] = depths[next] + 1;
                        queue.Add(neighbour);
                    });
                }
                components.Add(targets);
            }
            components.Sort((a, b) => b.Count.CompareTo(a.Count));

            int remaining = (bins.Count + BinsPerCleaner - 1) / BinsPerCleaner;
            bool anyCleaner = false;
            var tail = new List<int>();
            for (int c = 0; c < components.Count && remaining > 0; c++) {
                var targets = components[c];
                for (int i = 0; i < targets.Count && remaining > 0; i += BinsPerCleaner, remaining--) {
                    int groupLen = Math.Min(BinsPerCleaner, targets.Count - i);
                    int first = targets[i];
                    var patrol = new List<StaffPoint>();
                    for (int j = 0; j < groupLen; j++) {
                        int from = targets[i + j];
                        int to = targets[i + ((j + 1) % groupLen)];
                        patrol.Add(stops[from]);
                        if (from == to) continue;
                        int a = from, b = to;
                        tail.Clear();
                        while (a != b) {
                            if (depths[a] >= depths[b]) {
                                a = parents[a];
                                if (a != to) patrol.Add(PointAt(graph, a, double.NaN));
                            } else {
                                b = parents[b];
                                if (b != from) tail.Add(b);
                            }
                        }
                        if (tail.Count > 0 && tail[tail.Count - 1] == a) tail.RemoveAt(tail.Count - 1);
                        for (int k = tail.Count - 1; k >= 0; k--) {
                            patrol.Add(PointAt(graph, tail[k], double.NaN));
                        }
                    }
                    var route = new StaffPoint[patrol.Count];
                    for (int p = 0; p < patrol.Count; p++) {
                        var pt = patrol[p];
                        if (TryNodeForPoint(graph, pt, out int fromNode) &&
                            TryNodeForPoint(graph, patrol[(p + 1) % patrol.Count], out int toNode)) {
                            string dk = FindDoorKey(graph, fromNode, toNode);
                            if (dk != null) pt.DoorKey = dk;
                        }
                        route[p] = pt;
                    }
                    var firstStop = stops[first];
                    posts.Add(new StaffPost {
                        Id = "cleaner:" + graph.NodeKey[first],
                        Role = StaffRole.Cleaner,
                        Task = StaffTask.Bin,
                        X = firstStop.X,
                        Y = firstStop.Y,
                        Z = firstStop.Z,
                        Yaw = firstStop.Yaw,
                        Patrol = route,
                        StaggerPatrol = remaining > 1 || anyCleaner,
                    });
                    anyCleaner = true;
                }
            }
        }

        static void BinCurtainOffset(List<StationModuleRecord> floorGlass, StationModuleRecord bin, out double cx, out double cy) {
            cx = 0.0;
            cy = 0.0;
            if (floorGlass == null || floorGlass.Count == 0) return;
            StationBlockAxis.RotateLocal(bin.EffectiveRotation, 0, -1, out double wdx, out double wdy);
            for (int i = 0; i < floorGlass.Count; i++) {
                var g = floorGlass[i];
                if (g.Z != bin.Z || g.Axis != bin.Axis) continue;
                int run = Math.Max(1, g.Width);
                bool covers = false;
                for (int s = 0; s < run; s++) {
                    var (rx, ry) = StationStaffDoorways.RotateLocal(g.Rotation, s, 0);
                    StationBlockAxis.AxisStep(g.X, g.Y, g.Z, g.Axis, rx, ry, out int gx, out int gy);
                    if (gx == bin.X && gy == bin.Y) { covers = true; break; }
                }
                if (!covers) continue;
                StationBlockAxis.RotateLocal(g.EffectiveRotation, 0, -1, out double gdx, out double gdy);
                if (Hypot(gdx - wdx, gdy - wdy) <= 1e-3) {
                    cx = wdx * StationActivityStops.EdgeDecorCurtainShift;
                    cy = wdy * StationActivityStops.EdgeDecorCurtainShift;
                    return;
                }
            }
        }
    }
}

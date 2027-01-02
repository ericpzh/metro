using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace Metro.Sim {
    /// <summary>Signal phase from <c>sim/roadNetwork.ts</c>; values match the build enum.</summary>
    public enum RoadTrafficSignalPhase { Red = 0, Amber = 1, Green = 2 }

    public enum RoadVehicleKind { Car, Bus, Scooter }

    public enum RoadTrafficLaneKind { Motor = 0, Bike = 1 }

    public readonly struct MovingTrafficSpec {
        public readonly string Variant;
        public readonly RoadVehicleKind Kind;
        public readonly double Size;
        public readonly double Speed;
        public readonly bool Heavy;

        public MovingTrafficSpec(string variant, RoadVehicleKind kind, double size, double speed, bool heavy) {
            Variant = variant;
            Kind = kind;
            Size = size;
            Speed = speed;
            Heavy = heavy;
        }
    }

    public static class RoadTrafficSpecs {
        public const double CarSpeed = 6.2;
        public const double HeavySpeed = 5.2;
        public const double MopedSpeed = 4.8;
        public const double BikeSpeed = 3.4;

        /// <summary>All 26 Blender street-fleet variants active in moving traffic (1:1 with <c>MOVING_TRAFFIC_SPECS</c>).</summary>
        public static readonly MovingTrafficSpec[] All = {
            // Passenger cars (12)
            new MovingTrafficSpec("sedan",                RoadVehicleKind.Car,     5.00,  CarSpeed,   false),
            new MovingTrafficSpec("sedan-red",            RoadVehicleKind.Car,     5.00,  CarSpeed,   false),
            new MovingTrafficSpec("suv",                  RoadVehicleKind.Car,     5.00,  CarSpeed,   false),
            new MovingTrafficSpec("suv-blue",             RoadVehicleKind.Car,     5.00,  CarSpeed,   false),
            new MovingTrafficSpec("taxi",                 RoadVehicleKind.Car,     4.95,  CarSpeed,   false),
            new MovingTrafficSpec("taxi-yellow",          RoadVehicleKind.Car,     4.95,  CarSpeed,   false),
            new MovingTrafficSpec("mpv",                  RoadVehicleKind.Car,     5.00,  CarSpeed,   false),
            new MovingTrafficSpec("mpv-black",            RoadVehicleKind.Car,     5.00,  CarSpeed,   false),
            new MovingTrafficSpec("offroad",              RoadVehicleKind.Car,     4.95,  CarSpeed,   false),
            new MovingTrafficSpec("offroad-green",        RoadVehicleKind.Car,     4.95,  CarSpeed,   false),
            new MovingTrafficSpec("minivan",              RoadVehicleKind.Car,     4.90,  CarSpeed,   false),
            new MovingTrafficSpec("minivan-blue",         RoadVehicleKind.Car,     4.90,  CarSpeed,   false),
            // City transit buses (3)
            new MovingTrafficSpec("bus-orange",           RoadVehicleKind.Bus,     10.15, HeavySpeed, true),
            new MovingTrafficSpec("bus-red",              RoadVehicleKind.Bus,     10.15, HeavySpeed, true),
            new MovingTrafficSpec("bus-mosaic",           RoadVehicleKind.Bus,     10.15, HeavySpeed, true),
            // Commercial trucks (5)
            new MovingTrafficSpec("box-truck",            RoadVehicleKind.Car,     6.00,  HeavySpeed, false),
            new MovingTrafficSpec("box-truck-orange",     RoadVehicleKind.Car,     6.00,  HeavySpeed, false),
            new MovingTrafficSpec("flatbed",              RoadVehicleKind.Car,     6.00,  HeavySpeed, true),
            new MovingTrafficSpec("flatbed-blue",         RoadVehicleKind.Car,     6.00,  HeavySpeed, true),
            new MovingTrafficSpec("mixer",                RoadVehicleKind.Car,     8.65,  HeavySpeed, true),
            // Two-wheelers with riders (6)
            new MovingTrafficSpec("moped-rider",          RoadVehicleKind.Scooter, 1.90,  MopedSpeed, false),
            new MovingTrafficSpec("moped-yellow-rider",   RoadVehicleKind.Scooter, 1.90,  MopedSpeed, false),
            new MovingTrafficSpec("moped-mint-rider",     RoadVehicleKind.Scooter, 1.90,  MopedSpeed, false),
            new MovingTrafficSpec("bicycle-rider",        RoadVehicleKind.Scooter, 1.90,  BikeSpeed,  false),
            new MovingTrafficSpec("bicycle-red-rider",    RoadVehicleKind.Scooter, 1.90,  BikeSpeed,  false),
            new MovingTrafficSpec("bicycle-yellow-rider", RoadVehicleKind.Scooter, 1.90,  BikeSpeed,  false),
        };

        public static readonly string[] Variants = All.Select(s => s.Variant).ToArray();

        static readonly Dictionary<string, MovingTrafficSpec> ByVariant =
            All.ToDictionary(s => s.Variant, StringComparer.Ordinal);

        public static MovingTrafficSpec Get(string variant) =>
            !string.IsNullOrEmpty(variant) && ByVariant.TryGetValue(variant, out var spec) ? spec : All[0];

        public static bool IsTwoWheeler(string variant) =>
            !string.IsNullOrEmpty(variant) &&
            (variant.StartsWith("bicycle", StringComparison.Ordinal) || variant.StartsWith("moped", StringComparison.Ordinal));
    }

    public sealed class RoadTrafficTail {
        public int Junction;
        public double Remaining;
    }

    /// <summary>Plain derived lane network: no document records, no engine types.</summary>
    public sealed class RoadTrafficEdge {
        public string RoadId = "";
        public double RoadZ;
        public int Lane;
        public int Sign;
        public bool Axis;
        public double StartX, StartY, EndX, EndY;
        public double Length;
        public int[] Next = Array.Empty<int>();
        public int Junction = -1;
        public bool HasControl;
        public double ControlX, ControlY;
        public RoadTrafficLaneKind LaneKind = RoadTrafficLaneKind.Motor;
        public bool OuterLane;
        public bool InnerFastLane;
        public int LanesPerDir = 1;
        public string Roadside = "none";
        public double CarriageWidth = 6;
    }

    public sealed class RoadTrafficJunction {
        public string Id = "";
        public bool Uncontrolled;
        public double X0, Y0, X1, Y1, Z;
        public int VerticalGreen, HorizontalGreen;
    }

    public sealed class RoadTrafficNetwork {
        public readonly List<RoadTrafficEdge> Edges = new List<RoadTrafficEdge>();
        public readonly List<RoadTrafficJunction> Junctions = new List<RoadTrafficJunction>();
        public readonly List<int> Entries = new List<int>();
    }

    /// <summary>Live Chinese GB 14886 / GA/T 508 signal phase, flashing green and countdown state.</summary>
    public readonly struct RoadTrafficSignalDisplay {
        public readonly RoadTrafficSignalPhase Phase;
        public readonly bool Lit;
        public readonly bool Flashing;
        public readonly int? Countdown;

        public RoadTrafficSignalDisplay(RoadTrafficSignalPhase phase, bool lit, bool flashing, int? countdown) {
            Phase = phase;
            Lit = lit;
            Flashing = flashing;
            Countdown = countdown;
        }
    }

    /// <summary>
    /// FNV-1a plus the source's avalanche. Used for traffic choices, appearance
    /// and signal offsets; it must match the JS <c>Math.imul</c> arithmetic bit for
    /// bit (see the oracle hash rows).
    /// </summary>
    public static class RoadTrafficSignals {
        public const int GreenSeconds = 12;
        public const int AmberSeconds = 3;
        public const int ClearSeconds = 5;
        public const int VehicleGreenFlashSeconds = 3;
        public const int PedestrianGreenFlashSeconds = 4;

        // Match the web game's two-lane baseline and per-lane adjustment.
        public static int GreenForLanes(int lanes) => GreenSeconds + (lanes - 2) * 4;

        /// <summary>Port of <c>roadApproachTrafficLightVariant</c>: GB 14886 cantilever outreach by approach width.</summary>
        public static string ApproachVariant(double approachWidth) {
            if (approachWidth <= 3.5) return "arm-3";
            if (approachWidth <= 6.5) return "arm-6";
            if (approachWidth <= 9.5) return "arm-9";
            return "arm-12";
        }

        public static uint Hash(string text) {
            unchecked {
                uint h = 2166136261;
                if (text != null)
                    for (int i = 0; i < text.Length; i++) h = (h ^ text[i]) * 16777619u;
                h = (h ^ (h >> 16)) * 0x85ebca6bu;
                h = (h ^ (h >> 13)) * 0xc2b2ae35u;
                return h ^ (h >> 16);
            }
        }

        public static RoadTrafficSignalPhase Phase(bool uncontrolled, string junctionId,
            int verticalGreen, int horizontalGreen, bool axis, double time) {
            if (uncontrolled) return RoadTrafficSignalPhase.Green;
            int green = axis ? verticalGreen : horizontalGreen;
            if (green == 0) return RoadTrafficSignalPhase.Red;
            if (verticalGreen == 0 || horizontalGreen == 0) return RoadTrafficSignalPhase.Green;
            const int changeover = AmberSeconds + ClearSeconds;
            int verticalPhase = verticalGreen + changeover;
            int cycle = verticalPhase + horizontalGreen + changeover;
            double phase = ((time + Hash(junctionId) % (uint)verticalPhase) % cycle + cycle) % cycle;
            double local = phase - (axis ? 0 : verticalPhase);
            if (local < 0) return RoadTrafficSignalPhase.Red;
            if (local < green) return RoadTrafficSignalPhase.Green;
            return local < green + AmberSeconds ? RoadTrafficSignalPhase.Amber : RoadTrafficSignalPhase.Red;
        }

        /// <summary>Port of <c>roadSignalDisplay</c>: active aspect, 1 Hz 绿闪 blink and 1..99 countdown.</summary>
        public static RoadTrafficSignalDisplay Display(bool uncontrolled, string junctionId,
            int verticalGreen, int horizontalGreen, bool axis, double time,
            bool pedestrian = false, bool useHashOffset = true) {
            if (uncontrolled) {
                return new RoadTrafficSignalDisplay(
                    pedestrian ? RoadTrafficSignalPhase.Red : RoadTrafficSignalPhase.Green, true, false, null);
            }
            int green = axis ? verticalGreen : horizontalGreen;
            if (green == 0) return new RoadTrafficSignalDisplay(RoadTrafficSignalPhase.Red, true, false, null);
            if (verticalGreen == 0 || horizontalGreen == 0) {
                return new RoadTrafficSignalDisplay(RoadTrafficSignalPhase.Green, true, false, null);
            }
            const int changeover = AmberSeconds + ClearSeconds;
            int verticalPhase = verticalGreen + changeover;
            int cycle = verticalPhase + horizontalGreen + changeover;
            double offset = useHashOffset ? (double)(Hash(junctionId) % (uint)verticalPhase) : 0.0;
            double phase = ((time + offset) % cycle + cycle) % cycle;
            double local = ((phase - (axis ? 0 : verticalPhase)) % cycle + cycle) % cycle;
            if (local < green) {
                double remaining = green - local;
                int countdown = Math.Min(99, Math.Max(1, (int)Math.Ceiling(remaining)));
                int flashWindow = pedestrian
                    ? Math.Min(PedestrianGreenFlashSeconds, Math.Max(2, green / 2))
                    : Math.Min(VehicleGreenFlashSeconds, Math.Max(1, green / 2));
                bool flashing = remaining <= flashWindow;
                bool lit = !flashing || ((long)Math.Floor(local * 2.0) % 2 == 0);
                return new RoadTrafficSignalDisplay(RoadTrafficSignalPhase.Green, lit, flashing, countdown);
            }
            if (!pedestrian && local < green + AmberSeconds) {
                double remaining = green + AmberSeconds - local;
                int countdown = Math.Min(99, Math.Max(1, (int)Math.Ceiling(remaining)));
                return new RoadTrafficSignalDisplay(RoadTrafficSignalPhase.Amber, true, false, countdown);
            }
            double redRemaining = cycle - local;
            int redCountdown = Math.Min(99, Math.Max(1, (int)Math.Ceiling(redRemaining)));
            return new RoadTrafficSignalDisplay(RoadTrafficSignalPhase.Red, true, false, redCountdown);
        }

        public static string Number(double value) => value.ToString("R", CultureInfo.InvariantCulture);
        public static string Number(int value) => value.ToString(CultureInfo.InvariantCulture);
    }

    public sealed class RoadTrafficCar {
        public int Id;
        public int Edge;
        public double Odometer;
        public double Distance;
        public int PreviousEdge;
        public double PreviousDistance;
        public RoadVehicleKind Kind;
        public string Variant;
        public double Size;
        public double Speed = RoadTrafficSpecs.CarSpeed;
        /// <summary>Perpendicular lateral offset in metres (+ toward driver's right curb, - toward left).</summary>
        public double LateralOffset;
        /// <summary>Independent sub-stream within a dedicated bike lane (0 = left/inner, 1 = right/outer; always 0 on motor lanes).</summary>
        public int SubStream;
        public int Held = -1;
        public readonly List<RoadTrafficTail> Tails = new List<RoadTrafficTail>();

        public override string ToString() => $"{Id} {Variant} edge{Edge} d{Distance:R}";
    }

    /// <summary>One interpolated vehicle pose in document axes (x plan, y plan, z elevation).</summary>
    public struct RoadVehiclePose {
        public int Id;
        public int Edge;
        public int PreviousEdge;
        public RoadVehicleKind Kind;
        public string Variant;
        /// <summary>The source road the pose is on (`road.id`), so a view can apply its level.</summary>
        public string RoadId;
        /// <summary>The source road's saved elevation (`road.z`), the pose's own storey.</summary>
        public double RoadZ;
        public double X, Y, Z;
        public double LateralOffset;
        /// <summary>Document-plane heading: atan2(-dx, dy), as the source model faces +Y.</summary>
        public double Odometer;
        public double Heading;
    }

    /// <summary>
    /// Exact C# port of <c>game/src/sim/roadTraffic.ts</c>. Deterministic across ticks and
    /// seeks; the only clock input is the station sim time. Supports dedicated non-motorized
    /// <c>bike-lane</c> edges, tight two-wheeler separation and lateral staggering, and all 26
    /// moving Blender street-fleet variants.
    /// </summary>
    public sealed class StationRoadTraffic {
        public const double Step = .1;
        public const double MaxCatchup = 60;
        public const double Spacing = 20;
        public const double Density = .5;
        public const double Speed = 6;
        public const int Capacity = 320;
        public const double FollowGap = 2.2;
        public const double FollowGapMotor = 2.2;
        public const double FollowGapHeavy = 2.5;
        public const double FollowGapMixed = 1.4;
        public const double FollowGapBike = 0.75;
        public const double BikeTrafficSpacing = 4.5;
        public const double BikeTrafficDensity = 0.68;
        public const long BikeSpawnPeriod = 14;
        public const double CarSpeed = RoadTrafficSpecs.CarSpeed;
        public const double HeavySpeed = RoadTrafficSpecs.HeavySpeed;
        public const double MopedSpeed = RoadTrafficSpecs.MopedSpeed;
        public const double BikeSpeed = RoadTrafficSpecs.BikeSpeed;
        public const double CrosswalkDepth = 2;
        const double BusLength = 10.15;

        // 100-weight deterministic tables matching game/src/sim/roadTraffic.ts 1:1.
        static readonly (string Variant, int Weight)[] TwoWheelerWeights = {
            ("moped-rider", 22),
            ("moped-mint-rider", 22),
            ("moped-yellow-rider", 18),
            ("bicycle-rider", 15),
            ("bicycle-yellow-rider", 13),
            ("bicycle-red-rider", 10),
        };

        static readonly (string Variant, int Weight)[] MotorStandardWeights = {
            ("sedan", 16),
            ("sedan-red", 7),
            ("suv", 14),
            ("suv-blue", 7),
            ("taxi", 8),
            ("taxi-yellow", 6),
            ("mpv", 6),
            ("mpv-black", 4),
            ("offroad", 3),
            ("offroad-green", 2),
            ("minivan", 2),
            ("minivan-blue", 1),
            ("bus-orange", 6),
            ("bus-mosaic", 4),
            ("bus-red", 3),
            ("box-truck", 5),
            ("box-truck-orange", 2),
            ("flatbed", 2),
            ("flatbed-blue", 1),
            ("mixer", 1),
        };

        static readonly (string Variant, int Weight)[] MotorFastWeights = {
            ("sedan", 20),
            ("sedan-red", 10),
            ("suv", 17),
            ("suv-blue", 9),
            ("taxi", 10),
            ("taxi-yellow", 7),
            ("mpv", 7),
            ("mpv-black", 4),
            ("offroad", 3),
            ("offroad-green", 2),
            ("minivan", 1),
            ("box-truck", 5),
            ("box-truck-orange", 2),
            ("flatbed", 2),
            ("flatbed-blue", 1),
        };

        static readonly (string Variant, int Weight)[] MotorNarrowWeights = {
            ("sedan", 19),
            ("sedan-red", 9),
            ("suv", 16),
            ("suv-blue", 8),
            ("taxi", 10),
            ("taxi-yellow", 7),
            ("mpv", 6),
            ("mpv-black", 4),
            ("offroad", 3),
            ("offroad-green", 2),
            ("minivan", 2),
            ("minivan-blue", 1),
            ("bus-orange", 2),
            ("bus-mosaic", 2),
            ("bus-red", 1),
            ("box-truck", 5),
            ("box-truck-orange", 3),
        };

        static string PickWeighted((string Variant, int Weight)[] table, uint roll100) {
            int acc = 0;
            for (int i = 0; i < table.Length; i++) {
                acc += table[i].Weight;
                if (roll100 < (uint)acc) return table[i].Variant;
            }
            return table[table.Length - 1].Variant;
        }

        /// <summary>Deterministic lane- and road-aware traffic variant selection (1:1 with <c>pickTrafficVariant</c>).</summary>
        public static string PickTrafficVariant(RoadTrafficEdge edge, int id, int seed) {
            string seedStr = seed.ToString(CultureInfo.InvariantCulture);
            uint roll = RoadTrafficSignals.Hash(seedStr + ":variant:" + id) % 100u;
            if (edge.LaneKind == RoadTrafficLaneKind.Bike) {
                return PickWeighted(TwoWheelerWeights, roll);
            }
            if (!string.Equals(edge.Roadside, "bike-lane", StringComparison.Ordinal) && edge.OuterLane) {
                uint twoWheelerPct = string.Equals(edge.Roadside, "parking", StringComparison.Ordinal) ? 10u : 16u;
                if (RoadTrafficSignals.Hash(seedStr + ":twowheel:" + id) % 100u < twoWheelerPct) {
                    return PickWeighted(TwoWheelerWeights, roll);
                }
            }
            if (edge.CarriageWidth < 6.0) {
                return PickWeighted(MotorNarrowWeights, roll);
            }
            if (edge.InnerFastLane) {
                return PickWeighted(MotorFastWeights, roll);
            }
            return PickWeighted(MotorStandardWeights, roll);
        }

        /// <summary>Pair-aware bumper-to-bumper following gap in metres (1:1 with <c>roadFollowGap</c>).</summary>
        public static double FollowGapFor(RoadTrafficCar leader, RoadTrafficCar follower) {
            bool lBike = leader.Kind == RoadVehicleKind.Scooter;
            bool fBike = follower.Kind == RoadVehicleKind.Scooter;
            if (lBike && fBike) return FollowGapBike;
            if (lBike || fBike) return FollowGapMixed;
            if (RoadTrafficSpecs.Get(leader.Variant).Heavy || RoadTrafficSpecs.Get(follower.Variant).Heavy) {
                return FollowGapHeavy;
            }
            return FollowGapMotor;
        }

        /// <summary>Perpendicular lateral offset in metres (+ toward right curb, - toward left).</summary>
        public static double TrafficLateralOffset(RoadTrafficEdge edge, RoadVehicleKind kind, int id, int seed, int subStream = -1) {
            if (edge.LaneKind == RoadTrafficLaneKind.Bike) {
                int s = subStream >= 0 ? subStream : (id % 2);
                int side = s == 0 ? -1 : 1;
                string seedStr = seed.ToString(CultureInfo.InvariantCulture);
                double jitter = ((int)(RoadTrafficSignals.Hash(seedStr + ":lat:" + id) % 11u) - 5) * 0.01;
                return Math.Floor((side * 0.44 + jitter) * 1000.0 + 0.5) / 1000.0;
            }
            if (kind == RoadVehicleKind.Scooter) return 0.72;
            return 0.0;
        }

        readonly List<RoadTrafficCar> cars = new List<RoadTrafficCar>();
        readonly Dictionary<int, int> locks = new Dictionary<int, int>();
        readonly List<RoadTrafficCar>[] buckets;
        readonly (long Period, long Offset)[] spawnSchedule;
        readonly double[] seedSpacing;
        int serial;
        long tick;

        public StationRoadTraffic(RoadTrafficNetwork network, int seed) {
            Network = network ?? throw new ArgumentNullException(nameof(network));
            Seed = seed;
            buckets = new List<RoadTrafficCar>[network.Edges.Count];
            for (int i = 0; i < buckets.Length; i++) buckets[i] = new List<RoadTrafficCar>();
            (spawnSchedule, seedSpacing) = TrafficSchedule(network);
            Time = double.NaN;
        }

        static ((long Period, long Offset)[] Spawns, double[] SeedSpacing) TrafficSchedule(RoadTrafficNetwork network) {
            var feeders = new int[network.Junctions.Count * 2];
            var longest = new double[feeders.Length];
            var routes = new List<HashSet<int>>();
            int ApproachIndex(RoadTrafficEdge edge) =>
                edge.Junction * 2 + (edge.Axis && !network.Junctions[edge.Junction].Uncontrolled ? 1 : 0);
            foreach (int entry in network.Entries) {
                var reachable = new HashSet<int>();
                if (network.Edges[entry].LaneKind == RoadTrafficLaneKind.Bike) {
                    routes.Add(reachable);
                    continue;
                }
                var visited = new HashSet<int>();
                var pending = new Stack<int>();
                pending.Push(entry);
                while (pending.Count > 0) {
                    int index = pending.Pop();
                    if (!visited.Add(index)) continue;
                    var edge = network.Edges[index];
                    if (edge.LaneKind == RoadTrafficLaneKind.Bike) continue;
                    if (edge.Junction >= 0) {
                        int approach = ApproachIndex(edge);
                        reachable.Add(approach);
                        longest[approach] = Math.Max(longest[approach], edge.Length);
                    }
                    foreach (int next in edge.Next) pending.Push(next);
                }
                foreach (int approach in reachable) feeders[approach]++;
                routes.Add(reachable);
            }

            var periods = new long[feeders.Length];
            for (int i = 0; i < periods.Length; i++) {
                var junction = network.Junctions[i / 2];
                // One motor reservation serves the crossing from the stop line until the rear clears.
                double heavyHeadway = (longest[i] + BusLength + CrosswalkDepth + 1.5 + FollowGapHeavy) / HeavySpeed + 2 * Step;
                double bikeHeadway = (longest[i] + 1.9 + CrosswalkDepth + 1.5 + FollowGapMixed) / BikeSpeed + 2 * Step;
                double headway = Math.Max(heavyHeadway, bikeHeadway);
                int green = i % 2 == 1 ? junction.VerticalGreen : junction.HorizontalGreen;
                bool continuous = junction.Uncontrolled || junction.VerticalGreen == 0 || junction.HorizontalGreen == 0;
                int cycle = junction.VerticalGreen + junction.HorizontalGreen + 2 * (RoadTrafficSignals.AmberSeconds + RoadTrafficSignals.ClearSeconds);
                double secondsPerVehicle = continuous ? headway : cycle / Math.Max(1, Math.Floor(green / headway));
                periods[i] = (long)Math.Ceiling(1.25 * feeders[i] * secondsPerVehicle / Step);
            }

            long defaultPeriod = (long)Math.Floor(Spacing / (Speed * Step) / Density + 0.5);
            var groups = new Dictionary<long, List<int>>();
            for (int index = 0; index < routes.Count; index++) {
                var entryEdge = network.Edges[network.Entries[index]];
                long period = entryEdge.LaneKind == RoadTrafficLaneKind.Bike ? BikeSpawnPeriod : defaultPeriod;
                if (entryEdge.LaneKind != RoadTrafficLaneKind.Bike) {
                    foreach (int approach in routes[index]) period = Math.Max(period, periods[approach]);
                }
                if (!groups.TryGetValue(period, out var group)) groups.Add(period, group = new List<int>());
                group.Add(index);
            }
            var schedule = new (long Period, long Offset)[routes.Count];
            foreach (var pair in groups) {
                long period = pair.Key;
                var group = pair.Value;
                long stagger = Math.Max(1, period / group.Count);
                for (int order = 0; order < group.Count; order++) schedule[group[order]] = (period, order * stagger % period);
            }
            var seedSpacing = new double[network.Edges.Count];
            for (int i = 0; i < network.Edges.Count; i++) {
                if (network.Edges[i].LaneKind == RoadTrafficLaneKind.Bike) {
                    seedSpacing[i] = BikeTrafficSpacing;
                    continue;
                }
                long period = defaultPeriod;
                foreach (int next in network.Edges[i].Next) {
                    var connector = network.Edges[next];
                    if (connector.Junction >= 0) period = Math.Max(period, periods[ApproachIndex(connector)]);
                }
                seedSpacing[i] = Spacing * period / defaultPeriod;
            }
            return (schedule, seedSpacing);
        }

        public RoadTrafficNetwork Network { get; }
        public int Seed { get; }
        /// <summary>Stepped simulation time; NaN before the first advance (source contract).</summary>
        public double Time { get; private set; }
        /// <summary>The caller's elapsed clock from the last advance; diagnostic only.</summary>
        public double ElapsedSeconds { get; private set; }
        /// <summary>Deterministic step index, equals <c>Math.floor(Time/Step)</c>.</summary>
        public long Tick => tick;
        public IReadOnlyList<RoadTrafficCar> Cars => cars;

        RoadTrafficCar MakeCar(int edgeIndex, double distance, int forcedSubStream = -1) {
            int id = serial++;
            var e = Network.Edges[edgeIndex];
            string variant = PickTrafficVariant(e, id, Seed);
            var spec = RoadTrafficSpecs.Get(variant);
            int subStream = e.LaneKind == RoadTrafficLaneKind.Bike ? (forcedSubStream >= 0 ? forcedSubStream : id % 2) : 0;
            double lateralOffset = TrafficLateralOffset(e, spec.Kind, id, Seed, subStream);
            return new RoadTrafficCar {
                Id = id,
                Edge = edgeIndex,
                Distance = distance,
                PreviousEdge = edgeIndex,
                PreviousDistance = distance,
                Kind = spec.Kind,
                Variant = variant,
                Size = spec.Size,
                Speed = spec.Speed,
                LateralOffset = lateralOffset,
                SubStream = subStream,
                Held = -1,
            };
        }

        string SeedString => Seed.ToString(CultureInfo.InvariantCulture);

        /// <summary>Source <c>RoadTraffic.advance</c>; the elapsed clock only records the host tick.</summary>
        public void Advance(double elapsedSeconds, double simTimeSeconds) {
            ElapsedSeconds = elapsedSeconds;
            Advance(simTimeSeconds);
        }

        public void Advance(double simTimeSeconds) {
            if (!IsFinite(Time) || simTimeSeconds < Time - Step || simTimeSeconds - Time > MaxCatchup)
                Reset(simTimeSeconds);
            long target = (long)Math.Floor((simTimeSeconds + 1e-7) / Step);
            while (tick < target) {
                StepOnce();
                tick++;
                Time = tick * Step;
            }
        }

        /// <summary>Packet C's clock is the authoritative time source when it is installed.</summary>
        public void Advance(StationClock clock) {
            if (clock == null) throw new ArgumentNullException(nameof(clock));
            Advance(clock.SimTime);
        }

        static bool IsFinite(double value) => !double.IsNaN(value) && !double.IsInfinity(value);

        void Reset(double time) {
            cars.Clear();
            locks.Clear();
            serial = 0;
            tick = (long)Math.Floor(time / Step);
            Time = tick * Step;
            bool hasBikeEdges = false;
            for (int i = 0; i < Network.Edges.Count; i++) {
                var e = Network.Edges[i];
                if (e.Junction < 0 && e.LaneKind == RoadTrafficLaneKind.Bike) { hasBikeEdges = true; break; }
            }
            int motorCap = hasBikeEdges ? (int)Math.Floor(Capacity * 0.7) : Capacity;

            // Pass 1: seed motor carriageways so dense bike lanes never starve car/bus lanes.
            for (int i = 0; i < Network.Edges.Count && cars.Count < motorCap; i++) {
                var e = Network.Edges[i];
                if (e.Junction >= 0 || e.LaneKind == RoadTrafficLaneKind.Bike) continue;
                double laneOffset = e.Lane * 2;
                for (double d = Spacing / 2 + laneOffset; d < e.Length - 5 && cars.Count < motorCap; d += seedSpacing[i]) {
                    var c = MakeCar(i, d);
                    if (RoadTrafficSignals.Hash(SeedString + ":spawn:" + c.Id) % 100 < Density * 100) cars.Add(c);
                }
            }

            // Pass 2: seed dedicated bike lanes across 2 parallel sub-streams (true 2-abreast riding & overtaking).
            if (hasBikeEdges) {
                for (int i = 0; i < Network.Edges.Count && cars.Count < Capacity; i++) {
                    var e = Network.Edges[i];
                    if (e.Junction >= 0 || e.LaneKind != RoadTrafficLaneKind.Bike) continue;
                    double laneOffset = (e.Lane < 0 ? 0 : 1) * 1.4;
                    double step = seedSpacing[i] * 1.4;
                    for (double d = 2.2 + laneOffset; d < e.Length - 2.5 && cars.Count < Capacity; d += step) {
                        int dKey = (int)Math.Floor(d * 10.0 + 0.5);
                        for (int sub = 0; sub < 2 && cars.Count < Capacity; sub++) {
                            double jitter = ((int)(RoadTrafficSignals.Hash(SeedString + ":bpos:" + i + ":" + dKey + ":" + sub) % 15u) - 7) * 0.1;
                            double pos = Math.Max(1.2, Math.Min(e.Length - 1.2, d + sub * 0.6 + jitter));
                            var c = MakeCar(i, pos, sub);
                            if (RoadTrafficSignals.Hash(SeedString + ":spawn:" + c.Id) % 100 < BikeTrafficDensity * 100) cars.Add(c);
                        }
                    }
                }
            }
        }

        void StepOnce() {
            foreach (var bucket in buckets) bucket.Clear();
            foreach (var c in cars) {
                c.PreviousEdge = c.Edge;
                c.PreviousDistance = c.Distance;
                buckets[c.Edge].Add(c);
            }
            foreach (var bucket in buckets) {
                if (bucket.Count <= 1) continue;
                var sorted = bucket.OrderByDescending(c => c.Distance).ToList();
                bucket.Clear();
                bucket.AddRange(sorted);
            }
            var dead = new HashSet<RoadTrafficCar>();
            var processed = new HashSet<int>();
            foreach (var bucket in buckets) {
                RoadTrafficCar leader = null;
                RoadTrafficCar bikeLeader0 = null, bikeLeader1 = null;
                // Cars arriving during this bucket's turn are appended; visit the same
                // original range without copying the lane queue.
                for (int i = 0, count = bucket.Count; i < count; i++) {
                    var c = bucket[i];
                    if (processed.Contains(c.Id)) continue;
                    processed.Add(c.Id);
                    var e = Network.Edges[c.Edge];
                    bool isBikeEdge = e.LaneKind == RoadTrafficLaneKind.Bike;
                    var activeLeader = isBikeEdge ? (c.SubStream == 0 ? bikeLeader0 : bikeLeader1) : leader;
                    double old = c.Distance;
                    double limit = e.Length - c.Size / 2;
                    int choice = e.Next.Length > 0
                        ? e.Next[(int)(RoadTrafficSignals.Hash(SeedString + ":" + c.Id + ":" + c.Edge) % (uint)e.Next.Length)]
                        : -1;
                    var next = choice >= 0 ? Network.Edges[choice] : null;
                    bool canLeave = next == null;
                    if (next != null) {
                        RoadTrafficCar tail = null;
                        bool matchStream = isBikeEdge && next.LaneKind == RoadTrafficLaneKind.Bike;
                        foreach (var car in buckets[choice]) {
                            if (car.Edge != choice || dead.Contains(car)) continue;
                            if (matchStream && car.SubStream != c.SubStream) continue;
                            if (tail == null || car.Distance < tail.Distance) tail = car;
                        }
                        double nextGap = tail != null ? FollowGapFor(tail, c) : FollowGapBike;
                        bool room = tail == null || tail.Distance - tail.Size / 2 > c.Size / 2 + nextGap;
                        int j = next.Junction;
                        bool nextIsBike = next.LaneKind == RoadTrafficLaneKind.Bike;
                        if (j >= 0) limit -= CrosswalkDepth + 1.5;
                        var junction = j >= 0 ? Network.Junctions[j] : null;
                        bool signal = j < 0 || c.Held == j ||
                            RoadTrafficSignals.Phase(junction.Uncontrolled, junction.Id,
                                junction.VerticalGreen, junction.HorizontalGreen, e.Axis, Time) == RoadTrafficSignalPhase.Green;
                        // Dedicated bike lanes obey signals cleanly without locking or starving motor intersections.
                        bool reserved = j < 0 || isBikeEdge || nextIsBike || !locks.ContainsKey(j) || locks[j] == c.Id;
                        canLeave = room && signal && reserved;
                        if (canLeave) limit = e.Length;
                    } else {
                        limit = e.Length + c.Size / 2;
                    }
                    if (activeLeader != null)
                        limit = Math.Min(limit, activeLeader.Distance - (activeLeader.Size + c.Size) / 2 - FollowGapFor(activeLeader, c));
                    c.Distance = Math.Max(old, Math.Min(old + c.Speed * Step, limit));
                    if (next != null && next.Junction >= 0 && !isBikeEdge && next.LaneKind != RoadTrafficLaneKind.Bike && canLeave &&
                        c.Distance > e.Length - c.Size / 2 - CrosswalkDepth - 1.5) {
                        locks[next.Junction] = c.Id;
                        c.Held = next.Junction;
                    }
                    double moved = c.Distance - old;
                    c.Odometer += moved;
                    for (int t = c.Tails.Count - 1; t >= 0; t--) {
                        var tail = c.Tails[t];
                        tail.Remaining -= moved;
                        if (tail.Remaining <= 0 && locks.TryGetValue(tail.Junction, out var holder) && holder == c.Id)
                            locks.Remove(tail.Junction);
                    }
                    if (c.Tails.Count > 0) c.Tails.RemoveAll(t => t.Remaining <= 0);
                    if (c.Distance >= e.Length && canLeave) {
                        if (next == null) {
                            dead.Add(c);
                            if (c.Held >= 0) locks.Remove(c.Held);
                            foreach (var tail in c.Tails) locks.Remove(tail.Junction);
                        } else {
                            c.Distance -= e.Length;
                            c.Edge = choice;
                            if (e.Junction >= 0 && next.Junction < 0 && !isBikeEdge) {
                                c.Tails.Add(new RoadTrafficTail { Junction = e.Junction, Remaining = c.Size / 2 + FollowGapMotor });
                                c.Held = -1;
                            }
                            if (next.Junction >= 0 && !isBikeEdge && next.LaneKind != RoadTrafficLaneKind.Bike) {
                                locks[next.Junction] = c.Id;
                                c.Held = next.Junction;
                            }
                            buckets[choice].Add(c);
                        }
                    } else if (isBikeEdge) {
                        if (c.SubStream == 0) bikeLeader0 = c; else bikeLeader1 = c;
                    } else {
                        leader = c;
                    }
                }
            }
            if (dead.Count > 0) cars.RemoveAll(dead.Contains);
            // Spawns occur at network boundaries only; interior road seams never emit cars.
            for (int ei = 0; ei < Network.Entries.Count; ei++) {
                int entry = Network.Entries[ei];
                var (period, offset) = spawnSchedule[ei];
                if (tick % period != offset) continue;
                if (cars.Count >= Capacity) break;
                var e = Network.Edges[entry];
                bool isBike = e.LaneKind == RoadTrafficLaneKind.Bike;
                double spawnDist = isBike ? 1.8 : 5;
                var c = MakeCar(entry, spawnDist);
                if (e.Length < c.Size + (isBike ? 1.0 : 0)) continue;
                double entryPad = isBike ? 0.8 : 5;
                bool blocked = cars.Any(a => a.Edge == entry && (!isBike || a.SubStream == c.SubStream) && a.Distance < (a.Size + c.Size) / 2 + FollowGapFor(a, c) + entryPad);
                if (blocked) continue;
                cars.Add(c);
            }
        }

        /// <summary>Stable Blender fleet variant for <paramref name="car"/>.</summary>
        public string VariantOf(RoadTrafficCar car) {
            if (car == null) return "sedan";
            if (!string.IsNullOrEmpty(car.Variant)) {
                // Honour explicit moving variant assigned during MakeCar; fall back only if a bare test car left default "sedan" with Bus/Scooter kind.
                if (car.Kind == RoadVehicleKind.Car ||
                    (car.Kind == RoadVehicleKind.Bus && car.Variant.StartsWith("bus-", StringComparison.Ordinal)) ||
                    (car.Kind == RoadVehicleKind.Scooter && RoadTrafficSpecs.IsTwoWheeler(car.Variant))) {
                    return car.Variant;
                }
            }
            bool alternate = RoadTrafficSignals.Hash(SeedString + ":vehicle:" + car.Id) % 2 == 1;
            switch (car.Kind) {
                case RoadVehicleKind.Car: return alternate ? "sedan" : "suv";
                case RoadVehicleKind.Bus: return alternate ? "bus-mosaic" : "bus-orange";
                default: return alternate ? "bicycle-rider" : "moped-rider";
            }
        }

        /// <summary>
        /// Interpolated poses at <paramref name="simTimeSeconds"/>, exactly the
        /// renderer's previous/current blend including perpendicular lateral staggering.
        /// </summary>
        public void Sample(double simTimeSeconds, List<RoadVehiclePose> output) {
            if (output == null) throw new ArgumentNullException(nameof(output));
            output.Clear();
            double fraction = Math.Min(1, Math.Max(0, (simTimeSeconds - Time) / Step));
            foreach (var c in cars) {
                var previous = Network.Edges[c.PreviousEdge];
                int edge = c.Edge;
                double distance = c.Distance;
                if (c.PreviousEdge == c.Edge) {
                    distance = c.PreviousDistance + (c.Distance - c.PreviousDistance) * fraction;
                } else {
                    double travelled = (previous.Length - c.PreviousDistance + c.Distance) * fraction;
                    if (c.PreviousDistance + travelled < previous.Length) {
                        edge = c.PreviousEdge;
                        distance = c.PreviousDistance + travelled;
                    } else {
                        distance = c.PreviousDistance + travelled - previous.Length;
                    }
                }
                var e = Network.Edges[edge];
                double t = Math.Max(0, Math.Min(1, distance / e.Length));
                var p = EdgePoint(e, t);
                double dx = e.HasControl
                    ? 2 * ((1 - t) * (e.ControlX - e.StartX) + t * (e.EndX - e.ControlX))
                    : e.EndX - e.StartX;
                double dy = e.HasControl
                    ? 2 * ((1 - t) * (e.ControlY - e.StartY) + t * (e.EndY - e.ControlY))
                    : e.EndY - e.StartY;
                double dLen = Math.Sqrt(dx * dx + dy * dy);
                double latX = dLen > 1e-9 && c.LateralOffset != 0 ? (dy / dLen) * c.LateralOffset : 0;
                double latY = dLen > 1e-9 && c.LateralOffset != 0 ? (-dx / dLen) * c.LateralOffset : 0;
                output.Add(new RoadVehiclePose {
                    Id = c.Id, Edge = edge, PreviousEdge = c.PreviousEdge, Kind = c.Kind,
                    Variant = VariantOf(c),
                    X = p.X + latX, Y = p.Y + latY, Z = e.RoadZ + 1.05,
                    LateralOffset = c.LateralOffset,
                    RoadId = e.RoadId ?? "", RoadZ = e.RoadZ,
                    Odometer = c.Odometer - (1 - fraction) * (c.Distance - c.PreviousDistance +
                        (c.Edge == c.PreviousEdge ? 0 : previous.Length)),
                    Heading = Math.Atan2(-dx, dy),
                });
            }
        }

        /// <summary>Source <c>roadEdgePoint</c> over the traffic edge shape.</summary>
        public static (double X, double Y) EdgePoint(RoadTrafficEdge e, double t) {
            double u = 1 - t;
            if (e.HasControl)
                return (u * u * e.StartX + 2 * u * t * e.ControlX + t * t * e.EndX,
                    u * u * e.StartY + 2 * u * t * e.ControlY + t * t * e.EndY);
            return (e.StartX + (e.EndX - e.StartX) * t, e.StartY + (e.EndY - e.StartY) * t);
        }
    }
}

using System;
using System.Collections.Generic;
using System.Globalization;
using Metro.Sim;

namespace Metro.Build {
    public enum StationWalkTransportKind {
        None = 0,
        Stair = 1,
        EscalatorUp = 2,
        EscalatorDown = 3,
        Walkway = 4,
        Lift = 5,
        Train = 6,
    }

    public readonly struct StationWalkTrainDoor {
        public readonly double Offset;
        public readonly double HalfWidth;

        public StationWalkTrainDoor(double offset, double halfWidth) {
            Offset = offset;
            HalfWidth = halfWidth;
        }
    }

    public sealed class StationWalkTrain {
        public string Id = "";
        public double X, Y, FloorZ;
        public double Fx, Fy;
        public double DoorOpenPlus, DoorOpenMinus;
        public double InteriorHalfLength, InteriorHalfWidth, BodyHalfWidth;
        public int Cars;
        public double CarLength, GangwayHalfWidth;
        public StationWalkTrainDoor[] Doors = Array.Empty<StationWalkTrainDoor>();

        const double CabinFloorZ = 0.62;
        const double DoorEndInset = 2.8;
        const double CabEndExtension = 1.8;

        public static StationWalkTrain Create(
            string id,
            double x, double y, double z,
            double fx, double fy,
            string stock,
            int cars,
            double scale,
            double doorOpenPlus,
            double doorOpenMinus) {
            string cls = (stock ?? "B").ToUpperInvariant();
            double width, length, doorWidth, cabLength = 2.0, cabExt = CabEndExtension, singleEndDoorWidth = 0.0;
            int doorsPerSide, cabDoorsPerSide;
            switch (cls) {
                case "A":
                    width = 3.0; length = 22.0; doorsPerSide = 5; cabDoorsPerSide = 5; doorWidth = 1.4;
                    break;
                case "C":
                    width = 2.6; length = 19.0; doorsPerSide = 4; cabDoorsPerSide = 4; doorWidth = 1.2;
                    break;
                case "L":
                    width = 2.8; length = 16.8; doorsPerSide = 3; cabDoorsPerSide = 3; doorWidth = 1.4;
                    break;
                case "D":
                    width = 3.3; length = 20.1; doorsPerSide = 4; cabDoorsPerSide = 4; doorWidth = 1.4;
                    cabLength = 4.6; cabExt = 0.0; singleEndDoorWidth = 0.8;
                    break;
                default:
                    width = 2.8; length = 19.5; doorsPerSide = 4; cabDoorsPerSide = 4; doorWidth = 1.3;
                    break;
            }
            double sc = scale > 0.0 ? scale : 0.98;
            int carCount = Math.Max(1, cars);
            double totalLen = length * carCount;
            double cabEnd = cls == "D" ? 5.95 : cabLength - cabExt;
            double interiorHalfLength = Math.Max(0.5, (totalLen * 0.5 - cabEnd - 0.35) * sc);
            double bodyHalfWidth = width * 0.5 * sc;
            double interiorHalfWidth = Math.Max(0.45, (width * 0.5 - 0.32) * sc);
            double carLength = length * sc;
            double gangwayHalfWidth = 0.52 * sc;

            var doors = new List<StationWalkTrainDoor>(carCount * doorsPerSide);
            double fullTrainLenUnscaled = totalLen + 2.0 * cabExt;
            for (int c = 0; c < carCount; c++) {
                double carStart = c * length;
                bool cabLeft = c == 0;
                bool cabRight = c == carCount - 1;
                int count = (cabLeft || cabRight) ? cabDoorsPerSide : doorsPerSide;
                double cabInset = singleEndDoorWidth > 0.0 ? cabLength + singleEndDoorWidth * 0.5 + 0.3 : DoorEndInset;
                double first = cabLeft ? cabInset : DoorEndInset;
                double last = length - (cabRight ? cabInset : DoorEndInset);
                double pitch = count > 1 ? (last - first) / (count - 1) : 0.0;
                for (int d = 0; d < count; d++) {
                    double v = carStart + (count > 1 ? first + d * pitch : length * 0.5);
                    double off = v - totalLen * 0.5;
                    double rounded = Math.Sign(off) * (Math.Round(Math.Abs(off) * 10.0 + 1e-9) / 10.0) * sc;
                    double dw = doorWidth * sc;
                    if (singleEndDoorWidth > 0.0) {
                        double fromEnd = (fullTrainLenUnscaled * 0.5 * sc - Math.Abs(rounded)) / sc;
                        if (Math.Abs(fromEnd - cabInset) < 0.06) continue; // Driver access only.
                    }
                    doors.Add(new StationWalkTrainDoor(rounded, dw * 0.5));
                }
            }

            return new StationWalkTrain {
                Id = id ?? "",
                X = x,
                Y = y,
                FloorZ = z + CabinFloorZ * sc,
                Fx = fx,
                Fy = fy,
                DoorOpenPlus = doorOpenPlus,
                DoorOpenMinus = doorOpenMinus,
                InteriorHalfLength = interiorHalfLength,
                InteriorHalfWidth = interiorHalfWidth,
                BodyHalfWidth = bodyHalfWidth,
                Cars = carCount,
                CarLength = carLength,
                GangwayHalfWidth = gangwayHalfWidth,
                Doors = doors.ToArray(),
            };
        }
    }

    public enum StationWalkLiftPhase {
        None = 0,
        Calling = 1,
        Open = 2,
        Closing = 3,
        Riding = 4,
        Selecting = 5,
    }

    public readonly struct StationWalkDropTarget {
        public readonly bool Valid;
        public readonly double X, Y, FootZ;
        public readonly int FloorZ;
        public readonly string FloorLabel;

        public StationWalkDropTarget(bool valid, double x, double y, double footZ, int floorZ, string floorLabel) {
            Valid = valid;
            X = x;
            Y = y;
            FootZ = footZ;
            FloorZ = floorZ;
            FloorLabel = floorLabel ?? "";
        }
    }

    public readonly struct StationWalkLiftOverride {
        public readonly string ModuleId;
        public readonly double CabinZ;
        public readonly float DoorFraction;
        public readonly int SideMask;
        public readonly int DirectionSign;

        public StationWalkLiftOverride(string moduleId, double cabinZ, float doorFraction, int sideMask, int directionSign) {
            ModuleId = moduleId ?? "";
            CabinZ = cabinZ;
            DoorFraction = doorFraction;
            SideMask = sideMask;
            DirectionSign = directionSign;
        }
    }

    public sealed class StationWalkLiftLevel {
        public int CellZ;
        public double SurfaceZ;
        public string Label;
        public bool Front;
        public bool Back;
        public int DoorMask;
    }

    public sealed class StationWalkHudLiftLevel {
        public int Index;
        public int CellZ;
        public string Label;
        public bool Current;
        public bool Target;
    }

    public sealed class StationWalkHudState {
        public double X, Y, FootZ;
        public int FloorZ;
        public string FloorLabel = "";
        public StationWalkTransportKind Transport;
        public string NearbyLiftId;
        public int NearbyLiftCurrentLevelIndex = -1;
        public readonly List<StationWalkHudLiftLevel> NearbyLiftLevels = new List<StationWalkHudLiftLevel>();
        public string NearbyDoorId;
        public bool NearbyDoorOpen;
        public string ActiveLiftId;
        public StationWalkLiftPhase ActiveLiftPhase;
        public bool ActiveLiftInside;
        public int ActiveLiftDir;
        public int ActiveLiftCurrentLevelIndex = -1;
        public int ActiveLiftTargetLevelIndex = -1;
        public int ActiveLiftSelectedLevelIndex = -1;
        public readonly List<StationWalkHudLiftLevel> ActiveLiftLevels = new List<StationWalkHudLiftLevel>();
    }

    /// <summary>
    /// Pure C# mirror of <c>game/src/sim/walkMode.ts</c> (zero <c>UnityEngine</c>, zero JSON).
    /// Handles Pegman drop validation, floor/wall/obstacle collision, straight/turning/block stairs,
    /// automatic escalator and moving-walkway riding, and interactive multi-floor elevator riding.
    /// </summary>
    public sealed class StationWalkWorld {
        public const double EyeHeight = 1.62;
        public const double PlayerRadius = 0.28;
        public const double SpeedNormal = 2.4;
        public const double SpeedSprint = 5.4;
        public const double MaxStepUp = 0.58;
        public const double MaxStepDown = 0.68;
        public const double BeltSpeed = 0.65;
        public const double LiftSpeed = 2.4;
        public const double LiftDoorTime = 0.45;
        public const double LiftPromptDist = 1.55;
        public const double DoorSpeed = 2.6;
        public const double DoorPromptDist = 2.0;
        public const double TrainDoorOpenThreshold = 0.35;
        public const double TrainGapBridge = 0.85;
        const double ExitBaseHeight = 0.45;
        const double EscalatorTransitionLength = 0.3;
        const int BucketShift = 4;

        internal sealed class StairFlight {
            public string Id;
            public double FromX, FromY, FromZ;
            public double ToX, ToY, ToZ;
            public double DirX, DirY, RightX, RightY;
            public double Len, HalfWidth, Trim;
            public bool IsBlock;
        }

        internal sealed class LandingBox {
            public double X0, X1, Y0, Y1, SurfaceZ;
            public bool Oriented;
            public double Cx, Cy, HalfW, HalfD, Cos, Sin;
            public bool Contains(double x, double y, double pad = 0.0) {
                if (x < X0 - pad || x > X1 + pad || y < Y0 - pad || y > Y1 + pad) return false;
                if (!Oriented) return true;
                double dx = x - Cx, dy = y - Cy;
                double lx = dx * Cos + dy * Sin;
                double ly = -dx * Sin + dy * Cos;
                return Math.Abs(lx) <= HalfW + pad && Math.Abs(ly) <= HalfD + pad;
            }
        }

        internal sealed class BeltRun {
            public string Id;
            public bool IsWalkway;
            public double FromX, FromY, FromZ;
            public double ToX, ToY, ToZ;
            public double DirX, DirY, RightX, RightY;
            public double Len, HalfWidth;
            public double InclineInset, InclineLen, RisePerM, HorizontalPerM;
            public int Dir; // 1 up, -1 down, 0 flat
        }

        internal sealed class LiftShaft {
            public string Id;
            public int X, Y, Size, Rot, Axis;
            public bool Oriented;
            public double Cos, Sin;
            public double Cx, Cy, Half;
            public double DoorDirX, DoorDirY;
            public double MinZ, MaxZ;
            public readonly List<StationWalkLiftLevel> Levels = new List<StationWalkLiftLevel>();
        }

        internal sealed class DoorLeaf {
            public string Id;
            public double X0, Y0, X1, Y1, Z0, Z1, Cx, Cy;
        }

        internal sealed class Obstacle {
            public double X0, Y0, X1, Y1, Z0, Z1;
            public string LiftId;
            public string DoorId;
            public bool HasObb;
            public double Cx, Cy, HalfW, HalfD, Cos, Sin;
        }

        readonly StationIndex index;
        readonly StationPlanIndex planIndex;
        readonly IReadOnlyList<StationFloorDef> floors;
        readonly int levelBase;
        readonly int storeyHeight;
        readonly HashSet<StationCellKey> exitPads = new HashSet<StationCellKey>();
        readonly Dictionary<StationCellKey, double> surfaceLifts = new Dictionary<StationCellKey, double>();
        readonly HashSet<int> liftZs = new HashSet<int>();
        readonly HashSet<(int, int)> groundHoles = new HashSet<(int, int)>();
        readonly Dictionary<int, List<WalkHighlightRect>> highlightRectCache = new Dictionary<int, List<WalkHighlightRect>>();
        internal readonly List<StairFlight> Stairs = new List<StairFlight>();
        internal readonly List<LandingBox> StairLandings = new List<LandingBox>();
        internal readonly List<BeltRun> Belts = new List<BeltRun>();
        internal readonly List<LiftShaft> Lifts = new List<LiftShaft>();
        internal readonly Dictionary<string, LiftShaft> LiftsById = new Dictionary<string, LiftShaft>(StringComparer.Ordinal);
        internal readonly List<DoorLeaf> Doors = new List<DoorLeaf>();
        internal readonly Dictionary<string, DoorLeaf> DoorsById = new Dictionary<string, DoorLeaf>(StringComparer.Ordinal);
        readonly Dictionary<long, List<Obstacle>> obstaclesByBucket = new Dictionary<long, List<Obstacle>>();
        readonly List<StationModuleRecord> exits = new List<StationModuleRecord>();

        StationWalkWorld(StationDocument doc, StationIndex index) {
            this.index = index;
            planIndex = index != null ? StationCellPlans.ForIndex(index) : null;
            storeyHeight = doc != null && doc.StoreyHeight > 0 ? doc.StoreyHeight : 5;
            levelBase = doc?.LevelBase ?? 0;
            floors = StationFloors.Normalize(doc?.Floors, levelBase, null, storeyHeight);
            BuildFromDocument(doc);
        }

        public static StationWalkWorld Build(StationDocument doc, StationIndex index) =>
            new StationWalkWorld(doc, index);

        static long BucketKey(int bx, int by) => ((long)(bx + 4096) << 20) | (uint)(by + 4096);

        Obstacle AddOrientedObstacle(
            double cx, double cy, double halfW, double halfD, double z0, double z1,
            double rotQuarterTurns, string liftId = null, string doorId = null) {
            double angle = rotQuarterTurns * (Math.PI * 0.5);
            double cos = Math.Cos(angle);
            double sin = Math.Sin(angle);
            double extX = Math.Abs(cos) * halfW + Math.Abs(sin) * halfD;
            double extY = Math.Abs(sin) * halfW + Math.Abs(cos) * halfD;
            bool angled = Math.Abs(Math.Sin(angle * 2.0)) > 1e-4;
            var obs = new Obstacle {
                X0 = cx - extX,
                Y0 = cy - extY,
                X1 = cx + extX,
                Y1 = cy + extY,
                Z0 = z0,
                Z1 = z1,
                LiftId = liftId,
                DoorId = doorId,
                HasObb = angled,
                Cx = cx,
                Cy = cy,
                HalfW = halfW,
                HalfD = halfD,
                Cos = cos,
                Sin = sin,
            };
            AddObstacle(obs);
            return obs;
        }

        void AddObstacle(Obstacle obs) {
            int bx0 = (int)Math.Floor(obs.X0 / BucketShift);
            int bx1 = (int)Math.Floor(obs.X1 / BucketShift);
            int by0 = (int)Math.Floor(obs.Y0 / BucketShift);
            int by1 = (int)Math.Floor(obs.Y1 / BucketShift);
            for (int bx = bx0; bx <= bx1; bx++) {
                for (int by = by0; by <= by1; by++) {
                    long k = BucketKey(bx, by);
                    if (!obstaclesByBucket.TryGetValue(k, out var list)) {
                        list = new List<Obstacle>();
                        obstaclesByBucket[k] = list;
                    }
                    list.Add(obs);
                }
            }
        }

        static void RotateLocal(int rot, double lx, double ly, out double wx, out double wy) {
            switch (((rot % 4) + 4) % 4) {
                case 1: wx = -ly; wy = lx; break;
                case 2: wx = -lx; wy = -ly; break;
                case 3: wx = ly; wy = -lx; break;
                default: wx = lx; wy = ly; break;
            }
        }

        static void StairFacing(int rot, out int dx, out int dy) {
            switch (((rot % 4) + 4) % 4) {
                case 1: dx = 1; dy = 0; break;
                case 2: dx = 0; dy = -1; break;
                case 3: dx = -1; dy = 0; break;
                default: dx = 0; dy = 1; break;
            }
        }

        double ExitLandingHeight(double x, double y, double z) {
            int ix = (int)Math.Floor(x);
            int iy = (int)Math.Floor(y);
            int iz = (int)Math.Round(z);
            return exitPads.Contains(new StationCellKey(ix, iy, iz)) ? ExitBaseHeight : 0.0;
        }

        void BuildFromDocument(StationDocument doc) {
            if (doc == null || index == null) return;

            // Collect grade void holes
            foreach (var cell in doc.Cells) {
                if (cell != null && cell.Z == 0 && cell.IsVoid) {
                    groundHoles.Add((cell.X, cell.Y));
                }
            }

            // Collect head-house exits and door-occupied cells first so ramps and glass curtain walls see them
            var doorCellKeys = new HashSet<StationCellKey>();
            foreach (var m in doc.Modules) {
                if (m == null) continue;
                if (string.Equals(m.Type, "door", StringComparison.Ordinal)) {
                    int rot = ((m.Rotation % 4) + 4) % 4;
                    int span = Math.Max(1, m.Width);
                    for (int i = 0; i < span; i++) {
                        int dx = rot == 0 ? i : rot == 2 ? -i : 0;
                        int dy = rot == 1 ? i : rot == 3 ? -i : 0;
                        StationBlockAxis.AxisStep(m.X, m.Y, m.Z, m.Axis, dx, dy, out int gx, out int gy);
                        doorCellKeys.Add(new StationCellKey(gx, gy, m.Z));
                    }
                }
                if (string.Equals(m.Type, "exit", StringComparison.Ordinal) && StationExitSnapping.IsHeadHouse(m)) {
                    exits.Add(m);
                    var foot = StationFootprints.ExitFootprint(m);
                    for (int i = 0; i < foot.Length; i++) {
                        var c = foot[i];
                        var key = new StationCellKey((int)Math.Floor(c.X), (int)Math.Floor(c.Y), (int)Math.Round(c.Z));
                        exitPads.Add(key);
                        if (!surfaceLifts.TryGetValue(key, out var prev) || ExitBaseHeight > prev) {
                            surfaceLifts[key] = ExitBaseHeight;
                            liftZs.Add(key.Z);
                        }
                    }
                }
            }

            // Collect non-tunnel track ground cuts at z = 0 or z = 1
            foreach (var m in doc.Modules) {
                if (m == null) continue;
                if (string.Equals(m.Type, "track", StringComparison.Ordinal)) {
                    bool tunnel = m.Config.Bool("tunnel");
                    string lining = m.Config.Text("lining");
                    if ((!tunnel || string.Equals(lining, "none", StringComparison.Ordinal)) && (m.Z == 0 || m.Z == 1)) {
                        var cells = StationFootprints.TrackCells(m);
                        for (int i = 0; i < cells.Length; i++) {
                            groundHoles.Add(((int)Math.Floor(cells[i].X), (int)Math.Floor(cells[i].Y)));
                        }
                    }
                    continue;
                }

                if (string.Equals(m.Type, "exit", StringComparison.Ordinal) && StationExitSnapping.IsHeadHouse(m)) {
                    continue;
                }

                if (StationSurfaceRules.IsSurface(m.Type)) {
                    if (!StationSurfaceRules.IsFlat(m)) {
                        var key = new StationCellKey(m.X, m.Y, m.Z);
                        if (!surfaceLifts.TryGetValue(key, out var prev) || 0.10 > prev) {
                            surfaceLifts[key] = 0.10;
                            liftZs.Add(m.Z);
                        }
                    }
                    continue;
                }

                if (string.Equals(m.Type, "stair", StringComparison.Ordinal)) {
                    if (m.Config.Bool("block") && Math.Abs(m.Config.Number("blockHeight", 1.0) - 0.5) < 1e-3) {
                        continue;
                    }

                    var flights = StationRampRules.FlightsOf(m);
                    var slides = StationStairSlides.Slides(m);
                    double halfWidth = Math.Max(0.42, StationRampRules.StairTreadWidth(m) * 0.5);
                    bool addedFlight = false;
                    for (int i = 0; i < flights.Count; i++) {
                        var f = flights[i];
                        double sx = i < slides.Count ? slides[i].Dx : 0.0;
                        double sy = i < slides.Count ? slides[i].Dy : 0.0;
                        double fromX = f.From.X + 0.5 + sx;
                        double fromY = f.From.Y + 0.5 + sy;
                        double toX = f.To.X + 0.5 + sx;
                        double toY = f.To.Y + 0.5 + sy;
                        if (m.Axis != 0 || m.HasRailOffset) {
                            StationBlockAxis.OrientedModulePoint(m.X, m.Y, m.Axis, m.RailOffsetX, m.RailOffsetY, fromX, fromY, out fromX, out fromY);
                            StationBlockAxis.OrientedModulePoint(m.X, m.Y, m.Axis, m.RailOffsetX, m.RailOffsetY, toX, toY, out toX, out toY);
                        }
                        double dx = toX - fromX;
                        double dy = toY - fromY;
                        double len = Math.Sqrt(dx * dx + dy * dy);
                        if (len < 1e-4) continue;
                        addedFlight = true;
                        double dirX = dx / len;
                        double dirY = dy / len;
                        double fromZ = f.From.Z + 1.0 + ExitLandingHeight(f.From.X, f.From.Y, f.From.Z);
                        double toZ = f.To.Z + 1.0 + ExitLandingHeight(f.To.X, f.To.Y, f.To.Z);
                        Stairs.Add(new StairFlight {
                            Id = m.Id,
                            FromX = fromX,
                            FromY = fromY,
                            FromZ = fromZ,
                            ToX = toX,
                            ToY = toY,
                            ToZ = toZ,
                            DirX = dirX,
                            DirY = dirY,
                            RightX = dirY,
                            RightY = -dirX,
                            Len = len,
                            HalfWidth = halfWidth,
                            Trim = StationRampRules.StairTreadTrim(len),
                            IsBlock = false,
                        });
                    }
                    if (!addedFlight && m.Config.Bool("block")) {
                        StairFacing(m.Rotation, out int bfx, out int bfy);
                        StationBlockAxis.RotateAxisVector(m.Axis, bfx, bfy, out double fx, out double fy);
                        double cx = m.X + 0.5, cy = m.Y + 0.5;
                        if (m.Axis != 0 || m.HasRailOffset) {
                            StationBlockAxis.OrientedModulePoint(m.X, m.Y, m.Axis, m.RailOffsetX, m.RailOffsetY, cx, cy, out cx, out cy);
                        }
                        Stairs.Add(new StairFlight {
                            Id = m.Id,
                            FromX = cx - fx * 0.5,
                            FromY = cy - fy * 0.5,
                            FromZ = m.Z + 1.0,
                            ToX = cx + fx * 0.5,
                            ToY = cy + fy * 0.5,
                            ToZ = m.Z + 2.0,
                            DirX = fx,
                            DirY = fy,
                            RightX = fy,
                            RightY = -fx,
                            Len = 1.0,
                            HalfWidth = 0.48,
                            Trim = 0.0,
                            IsBlock = true,
                        });
                        continue;
                    }
                    // Cover intermediate landings for turning / multi-flight stairs
                    if (flights.Count > 1) {
                        for (int i = 0; i < flights.Count - 1; i++) {
                            var a = flights[i].To;
                            var b = flights[i + 1].From;
                            double sxA = i < slides.Count ? slides[i].Dx : 0.0;
                            double syA = i < slides.Count ? slides[i].Dy : 0.0;
                            double sxB = i + 1 < slides.Count ? slides[i + 1].Dx : 0.0;
                            double syB = i + 1 < slides.Count ? slides[i + 1].Dy : 0.0;
                            double pad = halfWidth + 0.35;
                            double x0 = Math.Min(a.X + 0.5 + sxA, b.X + 0.5 + sxB) - pad;
                            double x1 = Math.Max(a.X + 0.5 + sxA, b.X + 0.5 + sxB) + pad;
                            double y0 = Math.Min(a.Y + 0.5 + syA, b.Y + 0.5 + syB) - pad;
                            double y1 = Math.Max(a.Y + 0.5 + syA, b.Y + 0.5 + syB) + pad;
                            if (m.Axis == 0 && !m.HasRailOffset) {
                                StairLandings.Add(new LandingBox {
                                    X0 = x0, X1 = x1, Y0 = y0, Y1 = y1, SurfaceZ = a.Z + 1.0,
                                });
                            } else {
                                double halfW = (x1 - x0) * 0.5, halfD = (y1 - y0) * 0.5;
                                StationBlockAxis.OrientedModulePoint(m.X, m.Y, m.Axis, m.RailOffsetX, m.RailOffsetY, (x0 + x1) * 0.5, (y0 + y1) * 0.5, out double lcx, out double lcy);
                                double ang = m.Axis * StationBlockAxis.DegToRad;
                                double lc = Math.Cos(ang), ls = Math.Sin(ang);
                                double extX = Math.Abs(lc) * halfW + Math.Abs(ls) * halfD;
                                double extY = Math.Abs(ls) * halfW + Math.Abs(lc) * halfD;
                                StairLandings.Add(new LandingBox {
                                    X0 = lcx - extX, X1 = lcx + extX, Y0 = lcy - extY, Y1 = lcy + extY, SurfaceZ = a.Z + 1.0,
                                    Oriented = m.Axis != 0, Cx = lcx, Cy = lcy, HalfW = halfW, HalfD = halfD, Cos = lc, Sin = ls,
                                });
                            }
                        }
                    }
                    continue;
                }

                if (string.Equals(m.Type, "escalator", StringComparison.Ordinal) ||
                    string.Equals(m.Type, "walkway", StringComparison.Ordinal)) {
                    if (!m.From.HasValue || !m.To.HasValue) continue;
                    bool isWalkway = string.Equals(m.Type, "walkway", StringComparison.Ordinal);
                    int width = StationRampRules.Width(m);
                    var rawFrom = m.From.Value;
                    var rawTo = m.To.Value;
                    bool lowerFirst = Math.Abs(rawFrom.Z - rawTo.Z) > 1e-6
                        ? rawFrom.Z < rawTo.Z
                        : Math.Abs(rawFrom.X - rawTo.X) > 1e-6 ? rawFrom.X < rawTo.X : rawFrom.Y < rawTo.Y;
                    var lower = lowerFirst ? rawFrom : rawTo;
                    var upper = lowerFirst ? rawTo : rawFrom;
                    double rawLen = Math.Sqrt(Math.Pow(upper.X - lower.X, 2) + Math.Pow(upper.Y - lower.Y, 2));
                    double shiftHalf = rawLen > 1e-6 ? (width - 1) * 0.5 / rawLen : 0.0;
                    double sdx = (upper.Y - lower.Y) * shiftHalf;
                    double sdy = -(upper.X - lower.X) * shiftHalf;

                    double fromX = rawFrom.X + 0.5 + sdx;
                    double fromY = rawFrom.Y + 0.5 + sdy;
                    double toX = rawTo.X + 0.5 + sdx;
                    double toY = rawTo.Y + 0.5 + sdy;
                    if (m.Axis != 0 || m.HasRailOffset) {
                        StationBlockAxis.OrientedModulePoint(m.X, m.Y, m.Axis, m.RailOffsetX, m.RailOffsetY, fromX, fromY, out fromX, out fromY);
                        StationBlockAxis.OrientedModulePoint(m.X, m.Y, m.Axis, m.RailOffsetX, m.RailOffsetY, toX, toY, out toX, out toY);
                    }
                    double dx = toX - fromX;
                    double dy = toY - fromY;
                    double len = Math.Sqrt(dx * dx + dy * dy);
                    if (len < 1e-4) continue;
                    double dirX = dx / len;
                    double dirY = dy / len;
                    double fromLift = ExitLandingHeight(rawFrom.X, rawFrom.Y, rawFrom.Z);
                    double toLift = ExitLandingHeight(rawTo.X, rawTo.Y, rawTo.Z);
                    double fromZ = rawFrom.Z + 1.0 + fromLift;
                    double toZ = rawTo.Z + 1.0 + toLift;
                    double dz = toZ - fromZ;
                    double angleDeg = isWalkway ? 0.0 : m.Config.Number("incline", 30.0);
                    double inset = 0.0;
                    if (!isWalkway && angleDeg > 1.0) {
                        double inclineRun = Math.Abs(dz) / Math.Tan(angleDeg * Math.PI / 180.0);
                        inset = Math.Max(0.0, (len - inclineRun) * 0.5);
                    }
                    double incHoriz = Math.Max(0.0, len - 2.0 * inset);
                    double incLen = Math.Sqrt(incHoriz * incHoriz + dz * dz);
                    double halfWidth = Math.Max(0.34, StationRampRules.EscalatorBandWidth(width, !isWalkway) * 0.5);

                    Belts.Add(new BeltRun {
                        Id = m.Id,
                        IsWalkway = isWalkway,
                        FromX = fromX,
                        FromY = fromY,
                        FromZ = fromZ,
                        ToX = toX,
                        ToY = toY,
                        ToZ = toZ,
                        DirX = dirX,
                        DirY = dirY,
                        RightX = dirY,
                        RightY = -dirX,
                        Len = len,
                        HalfWidth = halfWidth,
                        InclineInset = inset,
                        InclineLen = incLen,
                        RisePerM = incLen > 1e-4 ? Math.Abs(dz) / incLen : 0.0,
                        HorizontalPerM = incLen > 1e-4 ? incHoriz / incLen : 1.0,
                        Dir = isWalkway ? 0 : (dz >= 0 ? 1 : -1),
                    });
                    continue;
                }

                if (string.Equals(m.Type, "lift", StringComparison.Ordinal)) {
                    int size = StationFootprints.LiftSize(m);
                    double half = size * 0.5;
                    int lo = (int)Math.Round(Math.Min(m.From?.Z ?? m.Z, m.To?.Z ?? m.Z));
                    int hi = (int)Math.Round(Math.Max(m.From?.Z ?? m.Z, m.To?.Z ?? m.Z));
                    StationBlockAxis.RotateLocal(m.EffectiveRotation, 0.0, -1.0, out double doorX, out double doorY);
                    double lcx = m.X + half, lcy = m.Y + half;
                    if (m.Axis != 0 || m.HasRailOffset) {
                        StationBlockAxis.OrientedModulePoint(m.X, m.Y, m.Axis, m.RailOffsetX, m.RailOffsetY, lcx, lcy, out lcx, out lcy);
                    }
                    double liftRad = m.Axis * StationBlockAxis.DegToRad;
                    var shaft = new LiftShaft {
                        Id = m.Id,
                        X = m.X,
                        Y = m.Y,
                        Size = size,
                        Rot = m.Rotation,
                        Axis = m.Axis,
                        Oriented = m.Axis != 0,
                        Cos = Math.Cos(liftRad),
                        Sin = Math.Sin(liftRad),
                        Cx = lcx,
                        Cy = lcy,
                        Half = half,
                        DoorDirX = doorX,
                        DoorDirY = doorY,
                        MinZ = lo + 1.0,
                        MaxZ = hi + 1.0,
                    };
                    var rises = StationLiftRules.Rises(m);
                    var levelZs = new List<int> { lo };
                    int zCursor = lo;
                    for (int i = 0; i < rises.Count - 1; i++) {
                        zCursor += rises[i];
                        levelZs.Add(zCursor);
                    }
                    for (int i = 0; i < levelZs.Count; i++) {
                        int lz = levelZs[i];
                        string side = LiftDoorSide(m, lz);
                        bool front = side == "front" || side == "both";
                        bool back = side == "back" || side == "both";
                        if (!front && !back) continue;
                        int mask = (front ? 1 : 0) | (back ? 2 : 0);
                        shaft.Levels.Add(new StationWalkLiftLevel {
                            CellZ = lz,
                            SurfaceZ = lz + 1.0 + ExitLandingHeight(m.X, m.Y, lz),
                            Label = StationFloors.LabelAt(lz, floors, levelBase, storeyHeight),
                            Front = front,
                            Back = back,
                            DoorMask = mask,
                        });
                    }
                    Lifts.Add(shaft);
                    LiftsById[shaft.Id] = shaft;
                    if (m.Axis != 0 || m.HasRailOffset) {
                        AddOrientedObstacle(lcx, lcy, half, half, lo + 1.0, hi + 1.0, m.Axis / 90.0, liftId: shaft.Id);
                    } else {
                        AddObstacle(new Obstacle {
                            X0 = m.X,
                            Y0 = m.Y,
                            X1 = m.X + size,
                            Y1 = m.Y + size,
                            Z0 = lo + 1.0,
                            Z1 = hi + 1.0,
                            LiftId = shaft.Id,
                        });
                    }
                    continue;
                }

                if (string.Equals(m.Type, "pillar", StringComparison.Ordinal)) {
                    bool slim = string.Equals(m.Config.Text("size"), "slim", StringComparison.Ordinal);
                    double half = slim ? 0.22 : 0.45;
                    double h = m.Config.Number("height", storeyHeight);
                    AddOrientedObstacle(m.X + 0.5 + m.RailOffsetX, m.Y + 0.5 + m.RailOffsetY, half, half, m.Z + 1.0, m.Z + 1.0 + h, m.EffectiveRotation);
                    continue;
                }

                if (string.Equals(m.Type, "booth", StringComparison.Ordinal)) {
                    int w = Math.Max(1, m.Width);
                    int h = Math.Max(1, m.Height);
                    int rot = ((m.Rotation % 4) + 4) % 4;
                    int sx = rot % 2 == 1 ? h : w;
                    int sy = rot % 2 == 1 ? w : h;
                    if (m.Axis != 0 || m.HasRailOffset) {
                        StationBlockAxis.OrientedModulePoint(m.X, m.Y, m.Axis, m.RailOffsetX, m.RailOffsetY, m.X + sx * 0.5, m.Y + sy * 0.5, out double bcx, out double bcy);
                        AddOrientedObstacle(bcx, bcy, sx * 0.5, sy * 0.5, m.Z + 1.0, m.Z + 3.6, m.Axis / 90.0);
                    } else {
                        AddObstacle(new Obstacle {
                            X0 = m.X,
                            Y0 = m.Y,
                            X1 = m.X + sx,
                            Y1 = m.Y + sy,
                            Z0 = m.Z + 1.0,
                            Z1 = m.Z + 3.6,
                        });
                    }
                    continue;
                }

                if (string.Equals(m.Type, "door", StringComparison.Ordinal) ||
                    (string.Equals(m.Type, "fence", StringComparison.Ordinal) &&
                     string.Equals(m.Config.Text("variant"), "gate", StringComparison.Ordinal))) {
                    double fullRot = m.EffectiveRotation;
                    int span = string.Equals(m.Type, "door", StringComparison.Ordinal) ? Math.Max(1, m.Width) : 1;
                    StationBlockAxis.RotateLocal(fullRot, (span - 1) * 0.5, 0.0, out double sdx, out double sdy);
                    double cx = m.X + 0.5 + m.RailOffsetX + sdx;
                    double cy = m.Y + 0.5 + m.RailOffsetY + sdy;
                    double halfT = 0.08;
                    double height = string.Equals(m.Type, "door", StringComparison.Ordinal) ? 2.4 : 1.4;
                    var obs = AddOrientedObstacle(cx, cy, span * 0.5, halfT, m.Z + 1.0, m.Z + 1.0 + height, fullRot, doorId: m.Id);
                    var door = new DoorLeaf {
                        Id = m.Id,
                        X0 = obs.X0,
                        Y0 = obs.Y0,
                        X1 = obs.X1,
                        Y1 = obs.Y1,
                        Z0 = obs.Z0,
                        Z1 = obs.Z1,
                        Cx = cx,
                        Cy = cy,
                    };
                    Doors.Add(door);
                    DoorsById[door.Id] = door;
                    continue;
                }

                if (string.Equals(m.Type, "fence", StringComparison.Ordinal) ||
                    string.Equals(m.Type, "glass", StringComparison.Ordinal)) {
                    int rot = ((m.Rotation % 4) + 4) % 4;
                    double fullRot = m.EffectiveRotation;
                    int span = string.Equals(m.Type, "glass", StringComparison.Ordinal) ? Math.Max(1, m.Width) : 1;
                    double halfT = 0.08;
                    double height = string.Equals(m.Type, "glass", StringComparison.Ordinal)
                        ? m.Config.Number("curtainHeight", 3.0)
                        : 1.4;
                    bool isGlass = string.Equals(m.Type, "glass", StringComparison.Ordinal);
                    for (int i = 0; i < span; i++) {
                        int dx = rot == 0 ? i : rot == 2 ? -i : 0;
                        int dy = rot == 1 ? i : rot == 3 ? -i : 0;
                        StationBlockAxis.AxisStep(m.X, m.Y, m.Z, m.Axis, dx, dy, out int gx, out int gy);
                        if (isGlass && doorCellKeys.Contains(new StationCellKey(gx, gy, m.Z))) continue;
                        StationBlockAxis.RotateLocal(fullRot, i, 0.0, out double wrx, out double wry);
                        double cx = m.X + 0.5 + m.RailOffsetX + wrx;
                        double cy = m.Y + 0.5 + m.RailOffsetY + wry;
                        AddOrientedObstacle(cx, cy, 0.5, halfT, m.Z + 1.0, m.Z + 1.0 + height, fullRot);
                    }
                }
            }
        }

        static string LiftDoorSide(StationModuleRecord m, int z) {
            string raw = m.Config.Text("doors");
            if (string.IsNullOrEmpty(raw)) return "front";
            if (raw is "front" or "back" or "both" or "none") return raw;
            string key = "\"" + z.ToString(CultureInfo.InvariantCulture) + "\"";
            int idx = raw.IndexOf(key, StringComparison.Ordinal);
            if (idx < 0) return "front";
            int colon = raw.IndexOf(':', idx + key.Length);
            if (colon < 0) return "front";
            int q1 = raw.IndexOf('"', colon + 1);
            if (q1 < 0) return "front";
            int q2 = raw.IndexOf('"', q1 + 1);
            if (q2 <= q1) return "front";
            string val = raw.Substring(q1 + 1, q2 - q1 - 1);
            return val is "back" or "both" or "none" ? val : "front";
        }

        static bool IsCellFullSolid(StationCellRecord cell) {
            if (cell == null || cell.IsVoid) return false;
            if (cell.HasTag("suspended-ceiling") || cell.HasTag("opening-ceiling")) return false;
            for (int i = 0; i < cell.Tags.Count; i++) {
                string t = cell.Tags[i];
                if (t.StartsWith("half-wall:", StringComparison.Ordinal) ||
                    t.StartsWith("half-corner:", StringComparison.Ordinal) ||
                    t.StartsWith("cuts:", StringComparison.Ordinal) ||
                    t.StartsWith("tri-", StringComparison.Ordinal)) {
                    return false;
                }
            }
            return true;
        }

        static bool IsSolidFloorCellDirect(StationCellRecord cell) {
            if (cell == null || cell.IsVoid) return false;
            if (cell.HasTag("suspended-ceiling")) return false;
            for (int i = 0; i < cell.Tags.Count; i++) {
                string t = cell.Tags[i];
                if (t.StartsWith("half-wall:", StringComparison.Ordinal) ||
                    t.StartsWith("half-corner:", StringComparison.Ordinal) ||
                    t.StartsWith("cuts:", StringComparison.Ordinal) ||
                    t.StartsWith("tri-upper:", StringComparison.Ordinal) ||
                    t.StartsWith("tri-plan:", StringComparison.Ordinal)) {
                    return false;
                }
            }
            string top = cell.FinishTop;
            if (string.Equals(top, "floor.track", StringComparison.Ordinal) ||
                string.Equals(top, "floor.soil", StringComparison.Ordinal)) {
                return false;
            }
            return true;
        }

        bool IsSolidFloorCell(int x, int y, int z) {
            var key = new StationCellKey(x, y, z);
            if (index != null && index.TryGetCell(key, out var cell)) {
                return IsSolidFloorCellDirect(cell);
            }
            if (exitPads.Contains(key)) return true;
            if (z == 0) {
                return !groundHoles.Contains((x, y));
            }
            return false;
        }

        static bool CellBlocksAtPoint(StationCellRecord cell, double px, double py, double footZ) {
            if (cell == null || cell.IsVoid) return false;
            if (cell.HasTag("suspended-ceiling") || cell.HasTag("opening-ceiling")) return false;
            double cellTop = cell.Z + 1.0;
            if (cellTop <= footZ + MaxStepUp || cell.Z >= footZ + 1.68) return false;
            double lx = px - cell.X;
            double ly = py - cell.Y;
            for (int i = 0; i < cell.Tags.Count; i++) {
                string t = cell.Tags[i];
                if (t.StartsWith("half-wall:", StringComparison.Ordinal)) {
                    string s = t.Substring("half-wall:".Length);
                    if (s == "cx") return ly >= 0.25 - PlayerRadius && ly <= 0.75 + PlayerRadius;
                    if (s == "cy") return lx >= 0.25 - PlayerRadius && lx <= 0.75 + PlayerRadius;
                    if (s == "w") return lx <= 0.5 + PlayerRadius;
                    if (s == "e") return lx >= 0.5 - PlayerRadius;
                    if (s == "s") return ly <= 0.5 + PlayerRadius;
                    return ly >= 0.5 - PlayerRadius;
                }
                if (t.StartsWith("half-corner:", StringComparison.Ordinal)) {
                    string s = t.Substring("half-corner:".Length);
                    if (s == "c") return lx >= 0.25 - PlayerRadius && lx <= 0.75 + PlayerRadius && ly >= 0.25 - PlayerRadius && ly <= 0.75 + PlayerRadius;
                    bool inW = lx <= 0.5 + PlayerRadius;
                    bool inE = lx >= 0.5 - PlayerRadius;
                    bool inS = ly <= 0.5 + PlayerRadius;
                    bool inN = ly >= 0.5 - PlayerRadius;
                    if (s == "w") return inW && inN;
                    if (s == "n") return inE && inN;
                    if (s == "e") return inE && inS;
                    return inW && inS;
                }
                if (t.StartsWith("tri-lower:", StringComparison.Ordinal) ||
                    t.StartsWith("tri-upper:", StringComparison.Ordinal)) {
                    return false;
                }
                if (t.StartsWith("tri-plan:", StringComparison.Ordinal)) {
                    return true;
                }
            }
            return true;
        }

        bool IsCellCarvedByRamp(int gx, int gy, int z) {
            double cx = gx + 0.5;
            double cy = gy + 0.5;
            for (int i = 0; i < Belts.Count; i++) {
                var belt = Belts[i];
                double rx = cx - belt.FromX;
                double ry = cy - belt.FromY;
                double u = rx * belt.DirX + ry * belt.DirY;
                if (u < -0.55 || u > belt.Len + 0.55) continue;
                double v = rx * belt.RightX + ry * belt.RightY;
                if (Math.Abs(v) > belt.HalfWidth + 0.18) continue;
                double rampZ = belt.FromZ;
                if (!belt.IsWalkway && Math.Abs(belt.ToZ - belt.FromZ) >= 1e-4) {
                    double uClamped = Math.Max(0.0, Math.Min(belt.Len, u));
                    double uIncline = Math.Max(0.0, Math.Min(belt.Len - 2.0 * belt.InclineInset, uClamped - belt.InclineInset));
                    double along = belt.HorizontalPerM > 1e-4 ? uIncline / belt.HorizontalPerM : 0.0;
                    double rise = EscalatorStepHeight(along, belt.InclineLen, belt.RisePerM, belt.HorizontalPerM);
                    rampZ = belt.ToZ >= belt.FromZ ? belt.FromZ + rise : belt.FromZ - rise;
                }
                if (z + 1.0 > rampZ - 0.15 && z < rampZ + 2.45) return true;
            }
            for (int i = 0; i < Stairs.Count; i++) {
                var flight = Stairs[i];
                double rx = cx - flight.FromX;
                double ry = cy - flight.FromY;
                double u = rx * flight.DirX + ry * flight.DirY;
                double endPad = flight.IsBlock ? 0.2 : 0.55;
                if (u < -endPad || u > flight.Len + endPad) continue;
                double v = rx * flight.RightX + ry * flight.RightY;
                if (Math.Abs(v) > flight.HalfWidth + 0.18) continue;
                double rampZ;
                if (flight.IsBlock) {
                    double t = Math.Max(0.0, Math.Min(1.0, u / flight.Len));
                    rampZ = flight.FromZ + (flight.ToZ - flight.FromZ) * t;
                } else if (u <= flight.Trim) {
                    rampZ = flight.FromZ;
                } else if (u >= flight.Len - flight.Trim) {
                    rampZ = flight.ToZ;
                } else {
                    double span = Math.Max(1e-4, flight.Len - 2.0 * flight.Trim);
                    rampZ = flight.FromZ + (flight.ToZ - flight.FromZ) * ((u - flight.Trim) / span);
                }
                if (z + 1.0 > rampZ - 0.15 && z < rampZ + 2.45) return true;
            }
            for (int i = 0; i < StairLandings.Count; i++) {
                var box = StairLandings[i];
                if (box.Contains(cx, cy, 0.18)) {
                    if (z + 1.0 > box.SurfaceZ - 0.15 && z < box.SurfaceZ + 2.45) return true;
                }
            }
            return false;
        }

        internal bool HasClearHeadroom(double x, double y, double footZ, string activeLiftId, bool onRamp = false,
            Dictionary<string, float> openDoors = null) {
            int cx = (int)Math.Floor(x);
            int cy = (int)Math.Floor(y);
            int zMin = (int)Math.Floor(footZ + MaxStepUp);
            int zMax = (int)Math.Floor(footZ + 1.55);
            for (int dx = -1; dx <= 1; dx++) {
                for (int dy = -1; dy <= 1; dy++) {
                    int gx = cx + dx;
                    int gy = cy + dy;
                    double nearX = Math.Max(gx, Math.Min(x, gx + 1.0));
                    double nearY = Math.Max(gy, Math.Min(y, gy + 1.0));
                    double d2 = (x - nearX) * (x - nearX) + (y - nearY) * (y - nearY);
                    if (d2 > PlayerRadius * PlayerRadius) continue;
                    for (int z = zMin; z <= zMax; z++) {
                        if (onRamp && IsCellCarvedByRamp(gx, gy, z)) continue;
                        if (index != null && index.TryGetCell(gx, gy, z, out var cell)) {
                            if (!cell.HasPlan && CellBlocksAtPoint(cell, x, y, footZ)) return false;
                        } else if (z == 0 && !groundHoles.Contains((gx, gy))) {
                            if (1.0 > footZ + MaxStepUp && 0.0 < footZ + 1.65) return false;
                        }
                    }
                }
            }

            // Check oriented `plan` solid cells via exact circle-vs-convex-polygon collision.
            if (planIndex != null) {
                for (int z = zMin; z <= zMax; z++) {
                    var entries = planIndex.EntriesInBox(
                        x - PlayerRadius, y - PlayerRadius,
                        x + PlayerRadius, y + PlayerRadius,
                        z);
                    for (int e = 0; e < entries.Count; e++) {
                        var entry = entries[e];
                        var cell = entry.Cell;
                        if (cell == null || cell.IsVoid) continue;
                        if (cell.HasTag("suspended-ceiling") || cell.HasTag("opening-ceiling")) continue;
                        if (cell.Z + 1.0 <= footZ + MaxStepUp || cell.Z >= footZ + 1.68) continue;
                        if (onRamp && IsCellCarvedByRamp(cell.X, cell.Y, z)) continue;
                        var shape = StationCellRules.ShapeOf(cell.Tags);
                        if (shape.IsTriangle && shape.Triangle != StationTriangleKind.Plan) continue;
                        for (int p = 0; p < entry.Polys.Length; p++) {
                            if (StationBlockPlans.CircleIntersectsPolygon(x, y, PlayerRadius, entry.Polys[p])) return false;
                        }
                    }
                }
            }

            int bx0 = (int)Math.Floor((x - PlayerRadius) / BucketShift);
            int bx1 = (int)Math.Floor((x + PlayerRadius) / BucketShift);
            int by0 = (int)Math.Floor((y - PlayerRadius) / BucketShift);
            int by1 = (int)Math.Floor((y + PlayerRadius) / BucketShift);
            for (int bx = bx0; bx <= bx1; bx++) {
                for (int by = by0; by <= by1; by++) {
                    if (!obstaclesByBucket.TryGetValue(BucketKey(bx, by), out var list)) continue;
                    for (int i = 0; i < list.Count; i++) {
                        var obs = list[i];
                        if (!string.IsNullOrEmpty(obs.LiftId) && string.Equals(obs.LiftId, activeLiftId, StringComparison.Ordinal)) continue;
                        if (!string.IsNullOrEmpty(obs.DoorId) && openDoors != null &&
                            openDoors.TryGetValue(obs.DoorId, out float doorFrac) && doorFrac >= 0.45f) continue;
                        if (obs.Z1 <= footZ + 0.15 || obs.Z0 >= footZ + 1.68) continue;
                        if (obs.HasObb) {
                            double odx = x - obs.Cx, ody = y - obs.Cy;
                            double lx = odx * obs.Cos + ody * obs.Sin;
                            double ly = -odx * obs.Sin + ody * obs.Cos;
                            double nearX = Math.Max(-obs.HalfW, Math.Min(lx, obs.HalfW));
                            double nearY = Math.Max(-obs.HalfD, Math.Min(ly, obs.HalfD));
                            double d2 = (lx - nearX) * (lx - nearX) + (ly - nearY) * (ly - nearY);
                            if (d2 < PlayerRadius * PlayerRadius) return false;
                        } else {
                            double nearX = Math.Max(obs.X0, Math.Min(x, obs.X1));
                            double nearY = Math.Max(obs.Y0, Math.Min(y, obs.Y1));
                            double d2 = (x - nearX) * (x - nearX) + (y - nearY) * (y - nearY);
                            if (d2 < PlayerRadius * PlayerRadius) return false;
                        }
                    }
                }
            }
            return true;
        }

        static double EscalatorStepHeight(double along, double len, double risePerM, double horizontalPerM) {
            double bend = Math.Min(EscalatorTransitionLength / Math.Max(1e-4, horizontalPerM), len * 0.25);
            double Bottom(double u) => u <= -bend ? 0.0 : (u < bend ? risePerM * (u + bend) * (u + bend) / (4.0 * bend) : risePerM * u);
            return along <= len * 0.5 ? Bottom(along) : len * risePerM - Bottom(len - along);
        }

        static bool TrySampleStair(StairFlight flight, double x, double y, out double z, out bool insideCore) {
            z = 0.0;
            insideCore = false;
            double rx = x - flight.FromX;
            double ry = y - flight.FromY;
            double u = rx * flight.DirX + ry * flight.DirY;
            double v = rx * flight.RightX + ry * flight.RightY;
            double endPad = flight.IsBlock ? 0.15 : 0.55;
            if (u < -endPad || u > flight.Len + endPad) return false;
            if (Math.Abs(v) > flight.HalfWidth + 0.08) return false;
            insideCore = u >= -0.05 && u <= flight.Len + 0.05 && Math.Abs(v) <= flight.HalfWidth + 0.04;
            if (flight.IsBlock) {
                double t = Math.Max(0.0, Math.Min(1.0, u / flight.Len));
                z = flight.FromZ + (flight.ToZ - flight.FromZ) * t;
                return true;
            }
            if (u <= flight.Trim) { z = flight.FromZ; return true; }
            if (u >= flight.Len - flight.Trim) { z = flight.ToZ; return true; }
            double span = Math.Max(1e-4, flight.Len - 2.0 * flight.Trim);
            double frac = (u - flight.Trim) / span;
            z = flight.FromZ + (flight.ToZ - flight.FromZ) * frac;
            return true;
        }

        static bool TrySampleBelt(BeltRun belt, double x, double y, out double z, out bool insideCore) {
            z = 0.0;
            insideCore = false;
            double rx = x - belt.FromX;
            double ry = y - belt.FromY;
            double u = rx * belt.DirX + ry * belt.DirY;
            double v = rx * belt.RightX + ry * belt.RightY;
            if (u < -0.55 || u > belt.Len + 0.55) return false;
            if (Math.Abs(v) > belt.HalfWidth + 0.12) return false;
            insideCore = u >= -0.05 && u <= belt.Len + 0.05 && Math.Abs(v) <= belt.HalfWidth + 0.06;
            if (belt.IsWalkway || Math.Abs(belt.ToZ - belt.FromZ) < 1e-4) {
                z = belt.FromZ;
                return true;
            }
            double uClamped = Math.Max(0.0, Math.Min(belt.Len, u));
            double uIncline = Math.Max(0.0, Math.Min(belt.Len - 2.0 * belt.InclineInset, uClamped - belt.InclineInset));
            double along = belt.HorizontalPerM > 1e-4 ? uIncline / belt.HorizontalPerM : 0.0;
            double rise = EscalatorStepHeight(along, belt.InclineLen, belt.RisePerM, belt.HorizontalPerM);
            z = belt.ToZ >= belt.FromZ ? belt.FromZ + rise : belt.FromZ - rise;
            return true;
        }

        static bool TrySampleTrain(StationWalkTrain train, double x, double y, bool ridingThisTrain,
            out double z, out bool insideBody) {
            z = 0.0;
            insideBody = false;
            double dx = x - train.X;
            double dy = y - train.Y;
            double lx = dx * train.Fx + dy * train.Fy;
            double ly = -dx * train.Fy + dy * train.Fx;
            if (Math.Abs(lx) > train.InteriorHalfLength) return false;
            double absLy = Math.Abs(ly);
            if (absLy > train.BodyHalfWidth + TrainGapBridge) return false;

            if (train.Cars > 1 && train.CarLength > 1e-4) {
                double carIdxFloat = lx / train.CarLength + train.Cars * 0.5;
                int nearestJointIdx = (int)Math.Round(carIdxFloat);
                if (nearestJointIdx >= 1 && nearestJointIdx <= train.Cars - 1) {
                    double jointX = (nearestJointIdx - train.Cars * 0.5) * train.CarLength;
                    if (Math.Abs(lx - jointX) < 0.30 && absLy > train.GangwayHalfWidth) {
                        return false;
                    }
                }
            }

            double doorOpen = ly >= 0.0 ? train.DoorOpenPlus : train.DoorOpenMinus;
            bool inOpenDoorway = false;
            if (doorOpen >= TrainDoorOpenThreshold && train.Doors != null) {
                for (int i = 0; i < train.Doors.Length; i++) {
                    double clearHalf = Math.Max(0.24, train.Doors[i].HalfWidth - 0.14);
                    if (Math.Abs(lx - train.Doors[i].Offset) <= clearHalf) {
                        inOpenDoorway = true;
                        break;
                    }
                }
            }

            if (absLy <= train.InteriorHalfWidth) {
                if (!ridingThisTrain && !inOpenDoorway) return false;
                z = train.FloorZ;
                insideBody = true;
                return true;
            }
            if (!inOpenDoorway) return false;
            z = train.FloorZ;
            insideBody = absLy <= train.BodyHalfWidth;
            return true;
        }

        internal bool TrySampleSurface(double x, double y, double refZ, double maxUp, double maxDown,
            out double surfaceZ, out StationWalkTransportKind kind, out BeltRun hitBelt) =>
            TrySampleSurface(x, y, refZ, maxUp, maxDown, null, null, out surfaceZ, out kind, out hitBelt, out _, out _);

        internal bool TrySampleSurface(double x, double y, double refZ, double maxUp, double maxDown,
            IReadOnlyList<StationWalkTrain> trains, string ridingTrainId,
            out double surfaceZ, out StationWalkTransportKind kind, out BeltRun hitBelt,
            out StationWalkTrain hitTrain, out bool trainInsideBody) {
            double bestZ = 0.0;
            var bestKind = StationWalkTransportKind.None;
            BeltRun bestBelt = null;
            StationWalkTrain bestTrain = null;
            bool bestTrainInsideBody = false;
            bool found = false;
            double bestDist = double.PositiveInfinity;
            int bestPriority = -2;

            void Consider(double z, StationWalkTransportKind k, int priority, BeltRun b, StationWalkTrain tr = null, bool inBody = false) {
                if (z > refZ + maxUp || z < refZ - maxDown) return;
                double d = Math.Abs(z - refZ);
                if (!found || priority > bestPriority ||
                    (priority == bestPriority && (d < bestDist - 1e-4 || (Math.Abs(d - bestDist) <= 1e-4 && k != StationWalkTransportKind.None && bestKind == StationWalkTransportKind.None)))) {
                    found = true;
                    bestPriority = priority;
                    bestDist = d;
                    bestZ = z;
                    bestKind = k;
                    bestBelt = b;
                    bestTrain = tr;
                    bestTrainInsideBody = inBody;
                }
            }

            if (trains != null) {
                for (int i = 0; i < trains.Count; i++) {
                    var tr = trains[i];
                    if (tr == null) continue;
                    bool ridingThis = !string.IsNullOrEmpty(ridingTrainId) && string.Equals(ridingTrainId, tr.Id, StringComparison.Ordinal);
                    if (!TrySampleTrain(tr, x, y, ridingThis, out double tz, out bool inBody)) continue;
                    Consider(tz, StationWalkTransportKind.Train, inBody ? 2 : -1, null, tr, inBody);
                }
            }

            for (int i = 0; i < Belts.Count; i++) {
                var belt = Belts[i];
                if (!TrySampleBelt(belt, x, y, out double bz, out bool beltCore)) continue;
                var k = belt.Dir > 0 ? StationWalkTransportKind.EscalatorUp
                    : belt.Dir < 0 ? StationWalkTransportKind.EscalatorDown
                    : StationWalkTransportKind.Walkway;
                Consider(bz, k, beltCore ? 2 : 1, beltCore ? belt : null);
            }

            for (int i = 0; i < Stairs.Count; i++) {
                if (TrySampleStair(Stairs[i], x, y, out double sz, out bool stairCore)) {
                    Consider(sz, StationWalkTransportKind.Stair, stairCore ? 2 : 1, null);
                }
            }

            for (int i = 0; i < StairLandings.Count; i++) {
                var box = StairLandings[i];
                if (box.Contains(x, y, 0.0)) {
                    Consider(box.SurfaceZ, StationWalkTransportKind.Stair, 2, null);
                }
            }

            int gx = (int)Math.Floor(x);
            int gy = (int)Math.Floor(y);
            int zLo = (int)Math.Floor(refZ - maxDown - 1.5);
            int zHi = (int)Math.Ceiling(refZ + maxUp);
            bool IsBuriedAbove(int cz) {
                int aboveZ = cz + 1;
                if (planIndex != null) {
                    var abovePlan = planIndex.EntryAt(x, y, aboveZ, 1e-4);
                    if (abovePlan != null && IsCellFullSolid(abovePlan.Cell)) return true;
                }
                if (index != null && index.TryGetCell(gx, gy, aboveZ, out var above) && !above.HasPlan && IsCellFullSolid(above)) {
                    return true;
                }
                return false;
            }
            for (int cz = zLo; cz <= zHi; cz++) {
                if (planIndex != null) {
                    var planHit = planIndex.EntryAt(x, y, cz, 1e-4);
                    if (planHit != null) {
                        if (!IsSolidFloorCellDirect(planHit.Cell) || IsBuriedAbove(cz)) continue;
                        double planLift = surfaceLifts.TryGetValue(planHit.Cell.Key, out var pl) ? pl : 0.0;
                        Consider(cz + 1.0 + planLift, StationWalkTransportKind.None, 0, null);
                        continue;
                    }
                }
                var key = new StationCellKey(gx, gy, cz);
                bool walkable;
                if (index != null && index.TryGetCell(key, out var cell)) {
                    walkable = cell.HasPlan ? (cz == 0 && !groundHoles.Contains((gx, gy))) : IsSolidFloorCellDirect(cell);
                } else {
                    walkable = IsSolidFloorCell(gx, gy, cz);
                }
                if (!walkable || IsBuriedAbove(cz)) continue;
                double lift = surfaceLifts.TryGetValue(key, out var l) ? l : 0.0;
                Consider(cz + 1.0 + lift, StationWalkTransportKind.None, 0, null);
            }

            surfaceZ = bestZ;
            kind = bestKind;
            hitBelt = bestBelt;
            hitTrain = bestTrain;
            trainInsideBody = bestTrainInsideBody;
            return found;
        }

        internal void NearestFloorMeta(double cellZ, out int floorZ, out string floorLabel) {
            floorZ = StationFloors.NearestLevel(cellZ, floors, levelBase, storeyHeight);
            floorLabel = StationFloors.LabelAt(floorZ, floors, levelBase, storeyHeight);
        }

        public StationWalkDropTarget ValidateDrop(double x, double y, double hitZ) {
            if (!TrySampleSurface(x, y, hitZ, 1.25, 1.5, out double footZ, out var surfKind, out _)) {
                NearestFloorMeta(hitZ - 1.0, out int fz, out string fl);
                return new StationWalkDropTarget(false, x, y, hitZ, fz, fl);
            }
            bool clear = HasClearHeadroom(x, y, footZ, null, surfKind != StationWalkTransportKind.None);
            NearestFloorMeta(footZ - 1.0, out int floorZ, out string floorLabel);
            return new StationWalkDropTarget(clear, x, y, footZ, floorZ, floorLabel);
        }

        bool IsWalkableHighlightHeadroomBlocked(int x, int y, int z) {
            for (int dz = 1; dz <= 2; dz++) {
                int cz = z + dz;
                if (index != null && index.TryGetCell(x, y, cz, out var above)) {
                    if (IsCellFullSolid(above)) return true;
                    continue;
                }
                if (cz == 0 && !groundHoles.Contains((x, y))) {
                    return true;
                }
            }
            return false;
        }

        static bool SkipGroundHighlightModule(string type) =>
            type == "track" || type == "building" || type == "roof" ||
            type == "stair" || type == "escalator" || type == "walkway" ||
            type == "lift" || type == "exit" || type == "tunnel-fixture";

        public List<StationPoint> WalkableHighlightCells(StationDocument doc, int activeZ, bool allFloors = false) {
            var outList = new List<StationPoint>();
            if (doc == null) return outList;
            var seen = new HashSet<StationCellKey>();
            int activeBand = StationFloors.Band(activeZ, floors, levelBase, storeyHeight);
            void TryEmit(int x, int y, int z, StationCellRecord cell = null) {
                var key = new StationCellKey(x, y, z);
                if (seen.Contains(key)) return;
                if (!IsSolidFloorCell(x, y, z)) return;
                if (IsWalkableHighlightHeadroomBlocked(x, y, z)) return;
                seen.Add(key);
                double lift = surfaceLifts.TryGetValue(key, out var l) ? l : 0.0;
                if (cell != null && cell.HasPlan) {
                    var c = StationCellPlans.CellWorldCentroid(cell);
                    outList.Add(new StationPoint(c.X, c.Y, z + 1.03 + lift));
                } else {
                    outList.Add(new StationPoint(x + 0.5, y + 0.5, z + 1.03 + lift));
                }
            }
            foreach (var cell in doc.Cells) {
                if (cell == null || cell.IsVoid) continue;
                if (!allFloors && StationFloors.BandOrGround(cell.Z, floors, levelBase, storeyHeight) != activeBand) continue;
                if (cell.Z != 0 && StationCellRules.IsWallBlock(cell.Tags)) continue;
                TryEmit(cell.X, cell.Y, cell.Z, cell);
            }
            foreach (var key in exitPads) {
                if ((!allFloors && StationFloors.BandOrGround(key.Z, floors, levelBase, storeyHeight) != activeBand) || !seen.Add(key)) continue;
                double lift = surfaceLifts.TryGetValue(key, out var l) ? l : 0.0;
                outList.Add(new StationPoint(key.X + 0.5, key.Y + 0.5, key.Z + 1.03 + lift));
            }
            if (allFloors || StationFloors.BandOrGround(0, floors, levelBase, storeyHeight) == activeBand) {
                foreach (var m in doc.Modules) {
                    if (m == null || m.Z != 0 || SkipGroundHighlightModule(m.Type)) continue;
                    if (StationSurfaceRules.IsSurface(m.Type)) {
                        TryEmit(m.X, m.Y, 0);
                        continue;
                    }
                    if (string.Equals(m.Type, "road", StringComparison.Ordinal)) {
                        for (int dx = 0; dx < m.Width; dx++) {
                            for (int dy = 0; dy < m.Depth; dy++) {
                                TryEmit(m.X + dx, m.Y + dy, 0);
                            }
                        }
                        continue;
                    }
                    if (StationFootprints.TryFootprint(m, out var fp, out _)) {
                        for (int i = 0; i < fp.Length; i++) {
                            TryEmit((int)Math.Floor(fp[i].X), (int)Math.Floor(fp[i].Y), 0);
                        }
                    } else {
                        TryEmit(m.X, m.Y, 0);
                    }
                }
            }
            return outList;
        }

        public readonly struct WalkHighlightRect {
            public readonly int X;
            public readonly int Y;
            public readonly int W;
            public readonly int D;
            public readonly double Z;

            public WalkHighlightRect(int x, int y, int w, int d, double z) {
                X = x; Y = y; W = w; D = d; Z = z;
            }
        }

        const int MaxDenseHighlightGrid = 4000000;

        static long PackXY(int x, int y) => ((long)(y + 32768) << 16) | (uint)(x + 32768);

        sealed class HighlightPlaneBuf {
            public double Z;
            public int[] Xs = new int[256];
            public int[] Ys = new int[256];
            public int Len;
            public int MinX, MaxX, MinY, MaxY;

            public void Add(int x, int y) {
                if (Len == 0) {
                    MinX = MaxX = x;
                    MinY = MaxY = y;
                } else {
                    if (x < MinX) MinX = x;
                    else if (x > MaxX) MaxX = x;
                    if (y < MinY) MinY = y;
                    else if (y > MaxY) MaxY = y;
                }
                if (Len == Xs.Length) {
                    int nextCap = Len * 2;
                    Array.Resize(ref Xs, nextCap);
                    Array.Resize(ref Ys, nextCap);
                }
                Xs[Len] = x;
                Ys[Len] = y;
                Len++;
            }
        }

        static void PushPlanePoint(Dictionary<int, HighlightPlaneBuf> planes, int x, int y, double topZ) {
            int zKey = (int)Math.Round(topZ * 100.0);
            if (!planes.TryGetValue(zKey, out var plane)) {
                plane = new HighlightPlaneBuf { Z = topZ };
                planes[zKey] = plane;
            }
            plane.Add(x, y);
        }

        static List<WalkHighlightRect> MergePlanesToRects(Dictionary<int, HighlightPlaneBuf> planes) {
            var outList = new List<WalkHighlightRect>();
            foreach (var p in planes.Values) {
                if (p.Len == 0) continue;
                int gridW = p.MaxX - p.MinX + 1;
                int gridH = p.MaxY - p.MinY + 1;
                if (gridW > 0 && gridH > 0 && (long)gridW * gridH <= MaxDenseHighlightGrid) {
                    var grid = new byte[gridW * gridH];
                    int minX = p.MinX, minY = p.MinY;
                    for (int i = 0; i < p.Len; i++) {
                        grid[(p.Ys[i] - minY) * gridW + (p.Xs[i] - minX)] = 1;
                    }
                    for (int y = 0; y < gridH; y++) {
                        int rowOff = y * gridW;
                        for (int x = 0; x < gridW; x++) {
                            if (grid[rowOff + x] == 0) continue;
                            int w = 1;
                            while (x + w < gridW && grid[rowOff + x + w] == 1) w++;
                            int d = 1;
                            while (y + d < gridH) {
                                int nextOff = (y + d) * gridW + x;
                                bool rowFull = true;
                                for (int dx = 0; dx < w; dx++) {
                                    if (grid[nextOff + dx] == 0) { rowFull = false; break; }
                                }
                                if (!rowFull) break;
                                d++;
                            }
                            for (int dy = 0; dy < d; dy++) {
                                Array.Clear(grid, (y + dy) * gridW + x, w);
                            }
                            outList.Add(new WalkHighlightRect(minX + x, minY + y, w, d, p.Z));
                            x += w - 1;
                        }
                    }
                    continue;
                }
                var remaining = new HashSet<long>();
                var coords = new List<(int X, int Y)>(p.Len);
                for (int i = 0; i < p.Len; i++) {
                    long pk = PackXY(p.Xs[i], p.Ys[i]);
                    if (remaining.Add(pk)) coords.Add((p.Xs[i], p.Ys[i]));
                }
                coords.Sort((a, b) => a.Y != b.Y ? a.Y.CompareTo(b.Y) : a.X.CompareTo(b.X));
                for (int i = 0; i < coords.Count; i++) {
                    var (x0, y0) = coords[i];
                    if (!remaining.Contains(PackXY(x0, y0))) continue;
                    int w = 1;
                    while (remaining.Contains(PackXY(x0 + w, y0))) w++;
                    int d = 1;
                    while (true) {
                        int ny = y0 + d;
                        bool rowFull = true;
                        for (int dx = 0; dx < w; dx++) {
                            if (!remaining.Contains(PackXY(x0 + dx, ny))) { rowFull = false; break; }
                        }
                        if (!rowFull) break;
                        d++;
                    }
                    for (int dy = 0; dy < d; dy++) {
                        int py = y0 + dy;
                        for (int dx = 0; dx < w; dx++) remaining.Remove(PackXY(x0 + dx, py));
                    }
                    outList.Add(new WalkHighlightRect(x0, y0, w, d, p.Z));
                }
            }
            return outList;
        }

        public static List<WalkHighlightRect> MergeHighlightRects(IReadOnlyList<StationPoint> cells) {
            if (cells == null || cells.Count == 0) return new List<WalkHighlightRect>();
            var planes = new Dictionary<int, HighlightPlaneBuf>();
            for (int i = 0; i < cells.Count; i++) {
                var c = cells[i];
                PushPlanePoint(planes, (int)Math.Floor(c.X), (int)Math.Floor(c.Y), c.Z);
            }
            return MergePlanesToRects(planes);
        }

        public List<WalkHighlightRect> WalkableHighlightRects(StationDocument doc, int activeZ, bool allFloors = false) {
            if (doc == null) return new List<WalkHighlightRect>();
            int activeBand = StationFloors.Band(activeZ, floors, levelBase, storeyHeight);
            int cacheKey = allFloors ? int.MaxValue : activeBand;
            if (highlightRectCache.TryGetValue(cacheKey, out var cached)) return cached;

            var planes = new Dictionary<int, HighlightPlaneBuf>();
            bool hasLifts = surfaceLifts.Count > 0;
            int minX = int.MaxValue, maxX = int.MinValue, minY = int.MaxValue, maxY = int.MinValue;
            for (int i = 0; i < doc.Cells.Count; i++) {
                var c = doc.Cells[i];
                if (c == null) continue;
                if (c.X < minX) minX = c.X;
                if (c.X > maxX) maxX = c.X;
                if (c.Y < minY) minY = c.Y;
                if (c.Y > maxY) maxY = c.Y;
            }
            int gw = minX <= maxX ? (maxX - minX + 1) : 0;
            int gh = minY <= maxY ? (maxY - minY + 1) : 0;
            bool useDenseHeadroom = gw > 0 && gh > 0 && (long)gw * gh <= MaxDenseHighlightGrid;
            Dictionary<int, byte[]> fullSolidByZ = null;
            byte[] hasCellZ0 = null;
            byte[] holeZ0 = null;
            byte[] exitPadZ0 = null;
            if (useDenseHeadroom) {
                fullSolidByZ = new Dictionary<int, byte[]>();
                int gridSize = gw * gh;
                for (int i = 0; i < doc.Cells.Count; i++) {
                    var c = doc.Cells[i];
                    if (c == null) continue;
                    int idx = (c.Y - minY) * gw + (c.X - minX);
                    if (c.Z == 0) {
                        if (hasCellZ0 == null) hasCellZ0 = new byte[gridSize];
                        hasCellZ0[idx] = 1;
                    }
                    if (IsCellFullSolid(c)) {
                        if (!fullSolidByZ.TryGetValue(c.Z, out var layer)) {
                            layer = new byte[gridSize];
                            fullSolidByZ[c.Z] = layer;
                        }
                        layer[idx] = 1;
                    }
                }
                if (groundHoles.Count > 0) {
                    holeZ0 = new byte[gridSize];
                    foreach (var (hx, hy) in groundHoles) {
                        if (hx >= minX && hx <= maxX && hy >= minY && hy <= maxY) {
                            holeZ0[(hy - minY) * gw + (hx - minX)] = 1;
                        }
                    }
                }
            }
            bool HeadroomBlocked(int x, int y, int z) {
                if (fullSolidByZ != null && x >= minX && x <= maxX && y >= minY && y <= maxY) {
                    int idx = (y - minY) * gw + (x - minX);
                    int z1 = z + 1;
                    if (fullSolidByZ.TryGetValue(z1, out var l1) && l1[idx] != 0) return true;
                    if (z1 == 0 && (hasCellZ0 == null || hasCellZ0[idx] == 0) && (holeZ0 == null || holeZ0[idx] == 0)) return true;
                    int z2 = z + 2;
                    if (fullSolidByZ.TryGetValue(z2, out var l2) && l2[idx] != 0) return true;
                    if (z2 == 0 && (hasCellZ0 == null || hasCellZ0[idx] == 0) && (holeZ0 == null || holeZ0[idx] == 0)) return true;
                    return false;
                }
                return IsWalkableHighlightHeadroomBlocked(x, y, z);
            }
            for (int i = 0; i < doc.Cells.Count; i++) {
                var cell = doc.Cells[i];
                if (cell == null || cell.IsVoid) continue;
                if (!allFloors && StationFloors.BandOrGround(cell.Z, floors, levelBase, storeyHeight) != activeBand) continue;
                if (cell.Z != 0 && StationCellRules.IsWallBlock(cell.Tags)) continue;
                if (!IsSolidFloorCellDirect(cell)) continue;
                if (HeadroomBlocked(cell.X, cell.Y, cell.Z)) continue;
                double lift = hasLifts && liftZs.Contains(cell.Z) && surfaceLifts.TryGetValue(new StationCellKey(cell.X, cell.Y, cell.Z), out var l) ? l : 0.0;
                PushPlanePoint(planes, cell.X, cell.Y, cell.Z + 1.03 + lift);
            }
            if (exitPads.Count > 0) {
                if (useDenseHeadroom) exitPadZ0 = new byte[gw * gh];
                foreach (var key in exitPads) {
                    if (!allFloors && StationFloors.BandOrGround(key.Z, floors, levelBase, storeyHeight) != activeBand) continue;
                    if (exitPadZ0 != null && key.Z == 0 && key.X >= minX && key.X <= maxX && key.Y >= minY && key.Y <= maxY) {
                        exitPadZ0[(key.Y - minY) * gw + (key.X - minX)] = 1;
                    }
                    double lift = hasLifts && surfaceLifts.TryGetValue(key, out var l) ? l : 0.0;
                    PushPlanePoint(planes, key.X, key.Y, key.Z + 1.03 + lift);
                }
            }
            if (allFloors || StationFloors.BandOrGround(0, floors, levelBase, storeyHeight) == activeBand) {
                byte[] layer1 = fullSolidByZ != null && fullSolidByZ.TryGetValue(1, out var l1) ? l1 : null;
                byte[] layer2 = fullSolidByZ != null && fullSolidByZ.TryGetValue(2, out var l2) ? l2 : null;
                bool hasHoles = groundHoles.Count > 0;
                void TryGround(int x, int y, double knownLift) {
                    if (useDenseHeadroom && x >= minX && x <= maxX && y >= minY && y <= maxY) {
                        int idx = (y - minY) * gw + (x - minX);
                        if (hasCellZ0 != null && hasCellZ0[idx] != 0) return;
                        if (exitPadZ0 != null && exitPadZ0[idx] != 0) return;
                        if (layer1 != null && layer1[idx] != 0) return;
                        if (layer2 != null && layer2[idx] != 0) return;
                        if (holeZ0 != null && holeZ0[idx] != 0) return;
                        double lift = !double.IsNaN(knownLift)
                            ? knownLift
                            : (hasLifts && liftZs.Contains(0) && surfaceLifts.TryGetValue(new StationCellKey(x, y, 0), out var groundLift) ? groundLift : 0.0);
                        PushPlanePoint(planes, x, y, 1.03 + lift);
                        return;
                    }
                    var key = new StationCellKey(x, y, 0);
                    if (index != null && index.TryGetCell(key, out _)) return;
                    if (hasHoles && groundHoles.Contains((x, y))) return;
                    if (IsWalkableHighlightHeadroomBlocked(x, y, 0)) return;
                    double fallbackLift = !double.IsNaN(knownLift)
                        ? knownLift
                        : (hasLifts && surfaceLifts.TryGetValue(key, out var fallbackLiftVal) ? fallbackLiftVal : 0.0);
                    PushPlanePoint(planes, x, y, 1.03 + fallbackLift);
                }
                for (int i = 0; i < doc.Modules.Count; i++) {
                    var m = doc.Modules[i];
                    if (m == null || m.Z != 0 || SkipGroundHighlightModule(m.Type)) continue;
                    if (StationSurfaceRules.IsSurface(m.Type)) {
                        TryGround(m.X, m.Y, StationSurfaceRules.IsFlat(m) ? 0.0 : 0.10);
                        continue;
                    }
                    if (string.Equals(m.Type, "road", StringComparison.Ordinal)) {
                        for (int dx = 0; dx < m.Width; dx++) {
                            for (int dy = 0; dy < m.Depth; dy++) {
                                TryGround(m.X + dx, m.Y + dy, 0.0);
                            }
                        }
                        continue;
                    }
                    if (StationFootprints.TryFootprint(m, out var fp, out _)) {
                        for (int j = 0; j < fp.Length; j++) {
                            TryGround((int)Math.Floor(fp[j].X), (int)Math.Floor(fp[j].Y), double.NaN);
                        }
                    } else {
                        TryGround(m.X, m.Y, double.NaN);
                    }
                }
            }
            var rects = MergePlanesToRects(planes);
            highlightRectCache[cacheKey] = rects;
            return rects;
        }

        static bool RayHitsBox(
            double ox, double oy, double oz,
            double dx, double dy, double dz,
            double x0, double y0, double z0,
            double x1, double y1, double z1,
            double maxDist) {
            double tMin = 0.0;
            double tMax = maxDist;
            bool Slab(double o, double d, double mn, double mx) {
                if (Math.Abs(d) < 1e-8) return o >= mn && o <= mx;
                double t1 = (mn - o) / d;
                double t2 = (mx - o) / d;
                if (t1 > t2) { double tmp = t1; t1 = t2; t2 = tmp; }
                if (t1 > tMin) tMin = t1;
                if (t2 < tMax) tMax = t2;
                return tMin <= tMax;
            }
            return Slab(ox, dx, x0, x1) && Slab(oy, dy, y0, y1) && Slab(oz, dz, z0, z1) && tMax >= 0.0;
        }

        internal bool TryFindNearbyLift(double x, double y, double footZ, double yaw, double pitch,
            out LiftShaft foundLift, out int levelIndex, out int sideMask) {
            foundLift = null;
            levelIndex = -1;
            sideMask = 1;
            double cosP = Math.Cos(pitch);
            double lookX = cosP * Math.Cos(yaw);
            double lookY = cosP * Math.Sin(yaw);
            double lookZ = Math.Sin(pitch);
            double eyeZ = footZ + EyeHeight;
            double bestDist = double.PositiveInfinity;
            for (int i = 0; i < Lifts.Count; i++) {
                var lift = Lifts[i];
                if (lift.Levels.Count < 2) continue;
                int matchedIdx = -1;
                for (int li = 0; li < lift.Levels.Count; li++) {
                    if (Math.Abs(lift.Levels[li].SurfaceZ - footZ) <= 0.65) {
                        matchedIdx = li;
                        break;
                    }
                }
                if (matchedIdx < 0) continue;
                var lvl = lift.Levels[matchedIdx];
                if (!lvl.Front && !lvl.Back) continue;
                double relX = x - lift.Cx;
                double relY = y - lift.Cy;
                double along = relX * lift.DoorDirX + relY * lift.DoorDirY;
                double across = Math.Abs(relX * lift.DoorDirY - relY * lift.DoorDirX);
                if (across > lift.Half + 0.45) continue;

                bool nearFront = lvl.Front && along >= lift.Half - 0.15 && along <= lift.Half + LiftPromptDist;
                bool nearBack = lvl.Back && along <= -(lift.Half - 0.15) && along >= -(lift.Half + LiftPromptDist);
                if (!nearFront && !nearBack) continue;

                double maxDist = LiftPromptDist + lift.Size + 0.6;
                if (!RayHitsBox(
                        x, y, eyeZ,
                        lookX, lookY, lookZ,
                        lift.X - 0.18, lift.Y - 0.18, lvl.SurfaceZ,
                        lift.X + lift.Size + 0.18, lift.Y + lift.Size + 0.18, lvl.SurfaceZ + 2.6,
                        maxDist)) {
                    continue;
                }

                double dist = Math.Abs(Math.Abs(along) - lift.Half);
                if (dist < bestDist) {
                    bestDist = dist;
                    foundLift = lift;
                    levelIndex = matchedIdx;
                    sideMask = nearFront ? 1 : 2;
                }
            }
            return foundLift != null;
        }

        internal bool TryFindNearbyDoor(double x, double y, double footZ, double yaw, double pitch, out DoorLeaf foundDoor) {
            foundDoor = null;
            if (Doors.Count == 0) return false;
            double cosP = Math.Cos(pitch);
            double lookX = cosP * Math.Cos(yaw);
            double lookY = cosP * Math.Sin(yaw);
            double lookZ = Math.Sin(pitch);
            double eyeZ = footZ + EyeHeight;
            double bestDist = double.PositiveInfinity;
            for (int i = 0; i < Doors.Count; i++) {
                var door = Doors[i];
                if (Math.Abs(footZ - door.Z0) > 0.75) continue;
                double nearX = Math.Max(door.X0, Math.Min(x, door.X1));
                double nearY = Math.Max(door.Y0, Math.Min(y, door.Y1));
                double dist = Math.Sqrt((x - nearX) * (x - nearX) + (y - nearY) * (y - nearY));
                if (dist > DoorPromptDist) continue;
                if (!RayHitsBox(
                        x, y, eyeZ,
                        lookX, lookY, lookZ,
                        door.X0 - 0.28, door.Y0 - 0.28, door.Z0,
                        door.X1 + 0.28, door.Y1 + 0.28, door.Z1,
                        DoorPromptDist + 1.0)) {
                    continue;
                }
                if (dist < bestDist) {
                    bestDist = dist;
                    foundDoor = door;
                }
            }
            return foundDoor != null;
        }
    }

    public sealed class StationWalkSession {
        public StationWalkWorld World { get; }
        public double X { get; private set; }
        public double Y { get; private set; }
        public double FootZ { get; private set; }
        public double Yaw { get; private set; }
        public double Pitch { get; private set; }
        public StationWalkTransportKind Transport { get; private set; }
        public string RidingTrainId { get; private set; }

        double bobPhase;
        double bobOffset;
        double lastTrainX, lastTrainY, lastTrainFloorZ;
        double lastSafeX, lastSafeY, lastSafeFootZ;

        string activeLiftId;
        StationWalkLiftPhase liftPhase = StationWalkLiftPhase.None;
        double liftSurfaceZ;
        int liftCurrentLevelIndex = -1;
        int liftTargetLevelIndex = -1;
        int liftSelectedLevelIndex = -1;
        float liftDoor;
        int liftSideMask = 1;
        bool liftInside;
        int liftDir;
        readonly Dictionary<string, float> doorTargets = new Dictionary<string, float>(StringComparer.Ordinal);
        readonly Dictionary<string, float> doorOpen = new Dictionary<string, float>(StringComparer.Ordinal);
        readonly List<string> doorKeysScratch = new List<string>();

        public bool IsLiftSelecting => !string.IsNullOrEmpty(activeLiftId) && liftPhase == StationWalkLiftPhase.Selecting;
        public IReadOnlyDictionary<string, float> DoorOverrides => doorOpen;

        public bool TryGetDoorOverride(string moduleId, out float openFraction) {
            if (!string.IsNullOrEmpty(moduleId) && doorOpen.TryGetValue(moduleId, out openFraction)) return true;
            openFraction = 0f;
            return false;
        }

        public bool InteractDoor() {
            if (!string.IsNullOrEmpty(activeLiftId)) return false;
            if (!World.TryFindNearbyDoor(X, Y, FootZ, Yaw, Pitch, out var door)) return false;
            float cur = doorTargets.TryGetValue(door.Id, out float t) ? t : 0f;
            float next = cur > 0.5f ? 0f : 1f;
            doorTargets[door.Id] = next;
            if (!doorOpen.ContainsKey(door.Id)) doorOpen[door.Id] = 0f;
            return true;
        }

        public bool Interact() {
            if (InteractElevator()) return true;
            return InteractDoor();
        }

        public StationWalkSession(StationWalkWorld world, double x, double y, double footZ, double yaw = 0.0, double pitch = 0.0) {
            World = world ?? throw new ArgumentNullException(nameof(world));
            X = x;
            Y = y;
            FootZ = footZ;
            lastSafeX = x;
            lastSafeY = y;
            lastSafeFootZ = footZ;
            Yaw = yaw;
            Pitch = pitch;
        }

        public StationPoint EyePosition => new StationPoint(X, Y, FootZ + StationWalkWorld.EyeHeight + bobOffset);

        public void LookBy(double dx, double dy, double sensitivity = 0.0026) {
            if (double.IsNaN(dx) || double.IsInfinity(dx) || double.IsNaN(dy) || double.IsInfinity(dy)) return;
            Yaw -= dx * sensitivity;
            double limit = Math.PI * 0.47;
            Pitch = Math.Max(-limit, Math.Min(limit, Pitch - dy * sensitivity));
        }

        public bool InteractElevator() {
            if (!string.IsNullOrEmpty(activeLiftId)) {
                if (!World.LiftsById.TryGetValue(activeLiftId, out var curLift)) return false;
                if (liftPhase == StationWalkLiftPhase.Selecting) {
                    return ConfirmLiftSelection();
                }
                if (liftPhase == StationWalkLiftPhase.Open) {
                    liftSelectedLevelIndex = liftCurrentLevelIndex + 1 < curLift.Levels.Count
                        ? liftCurrentLevelIndex + 1
                        : Math.Max(0, liftCurrentLevelIndex - 1);
                    liftPhase = StationWalkLiftPhase.Selecting;
                    return true;
                }
                return false;
            }
            if (!World.TryFindNearbyLift(X, Y, FootZ, Yaw, Pitch, out var lift, out int lvlIdx, out int sideMask)) return false;
            var lvl = lift.Levels[lvlIdx];
            activeLiftId = lift.Id;
            liftPhase = StationWalkLiftPhase.Selecting;
            liftSurfaceZ = lvl.SurfaceZ;
            liftCurrentLevelIndex = lvlIdx;
            liftTargetLevelIndex = lvlIdx;
            liftSelectedLevelIndex = lvlIdx + 1 < lift.Levels.Count ? lvlIdx + 1 : Math.Max(0, lvlIdx - 1);
            liftDoor = 0f;
            liftSideMask = lvl.DoorMask != 0 ? lvl.DoorMask : sideMask;
            liftInside = false;
            liftDir = 0;
            return true;
        }

        public bool StepLiftSelection(int delta) {
            if (string.IsNullOrEmpty(activeLiftId) || liftPhase != StationWalkLiftPhase.Selecting) return false;
            if (!World.LiftsById.TryGetValue(activeLiftId, out var lift) || lift.Levels.Count == 0) return false;
            int len = lift.Levels.Count;
            int step = delta >= 0 ? 1 : -1;
            liftSelectedLevelIndex = (((liftSelectedLevelIndex + step) % len) + len) % len;
            return true;
        }

        public bool SetLiftSelection(int levelIndex) {
            if (string.IsNullOrEmpty(activeLiftId) || liftPhase != StationWalkLiftPhase.Selecting) return false;
            if (!World.LiftsById.TryGetValue(activeLiftId, out var lift)) return false;
            if (levelIndex < 0 || levelIndex >= lift.Levels.Count) return false;
            liftSelectedLevelIndex = levelIndex;
            return true;
        }

        public bool ConfirmLiftSelection() {
            if (string.IsNullOrEmpty(activeLiftId) || liftPhase != StationWalkLiftPhase.Selecting) return false;
            return SelectLiftFloor(liftSelectedLevelIndex);
        }

        public bool CancelLiftSelection() {
            if (string.IsNullOrEmpty(activeLiftId) || liftPhase != StationWalkLiftPhase.Selecting) return false;
            if (liftInside) {
                liftPhase = StationWalkLiftPhase.Open;
            } else {
                activeLiftId = null;
                liftPhase = StationWalkLiftPhase.None;
                Transport = StationWalkTransportKind.None;
            }
            return true;
        }

        public bool SelectLiftFloor(int levelIndex) {
            if (string.IsNullOrEmpty(activeLiftId)) return false;
            if (!World.LiftsById.TryGetValue(activeLiftId, out var lift)) return false;
            if (levelIndex < 0 || levelIndex >= lift.Levels.Count) return false;
            if (liftPhase == StationWalkLiftPhase.Riding || liftPhase == StationWalkLiftPhase.Closing) return false;
            if (levelIndex == liftCurrentLevelIndex) {
                if (liftInside) {
                    liftPhase = StationWalkLiftPhase.Open;
                } else {
                    activeLiftId = null;
                    liftPhase = StationWalkLiftPhase.None;
                    Transport = StationWalkTransportKind.None;
                }
                return true;
            }
            // Teleport player to fixed elevator cabin centre facing the destination door
            X = lift.Cx;
            Y = lift.Cy;
            FootZ = liftSurfaceZ;
            liftInside = true;
            var destLvl = lift.Levels[levelIndex];
            int faceSign = destLvl.Front ? 1 : destLvl.Back ? -1 : ((liftSideMask & 2) != 0 && (liftSideMask & 1) == 0) ? -1 : 1;
            Yaw = Math.Atan2(lift.DoorDirY * faceSign, lift.DoorDirX * faceSign);
            Pitch = 0.0;

            liftTargetLevelIndex = levelIndex;
            liftSelectedLevelIndex = levelIndex;
            liftDoor = Math.Max(liftDoor, 0.75f);
            liftPhase = StationWalkLiftPhase.Closing;
            liftDir = destLvl.SurfaceZ >= liftSurfaceZ ? 1 : -1;
            return true;
        }

        public bool TryGetLiftOverride(out StationWalkLiftOverride ov) {
            if (string.IsNullOrEmpty(activeLiftId)) {
                ov = default;
                return false;
            }
            ov = new StationWalkLiftOverride(
                activeLiftId,
                liftSurfaceZ,
                liftDoor,
                liftSideMask,
                liftPhase == StationWalkLiftPhase.Riding ? liftDir : 0);
            return true;
        }

        static bool InsideCabin(StationWalkWorld.LiftShaft lift, double x, double y, double margin = 0.02) {
            if (lift.Oriented) {
                double dx = x - lift.Cx, dy = y - lift.Cy;
                double lx = dx * lift.Cos + dy * lift.Sin;
                double ly = -dx * lift.Sin + dy * lift.Cos;
                return Math.Abs(lx) <= lift.Half - margin && Math.Abs(ly) <= lift.Half - margin;
            }
            return x >= lift.X + margin && x <= lift.X + lift.Size - margin &&
                   y >= lift.Y + margin && y <= lift.Y + lift.Size - margin;
        }

        public void Step(double dt, double forward, double right, bool sprint, bool playing,
            IReadOnlyList<StationWalkTrain> trains = null) {
            if (!string.IsNullOrEmpty(RidingTrainId)) {
                StationWalkTrain riding = null;
                if (trains != null) {
                    for (int i = 0; i < trains.Count; i++) {
                        if (trains[i] != null && string.Equals(trains[i].Id, RidingTrainId, StringComparison.Ordinal)) {
                            riding = trains[i];
                            break;
                        }
                    }
                }
                if (riding != null) {
                    X += riding.X - lastTrainX;
                    Y += riding.Y - lastTrainY;
                    FootZ += riding.FloorZ - lastTrainFloorZ;
                    lastTrainX = riding.X;
                    lastTrainY = riding.Y;
                    lastTrainFloorZ = riding.FloorZ;

                    double dx = X - riding.X;
                    double dy = Y - riding.Y;
                    double lx = dx * riding.Fx + dy * riding.Fy;
                    double ly = -dx * riding.Fy + dy * riding.Fx;
                    if (Math.Abs(ly) > riding.InteriorHalfWidth) {
                        double doorOpen = ly >= 0.0 ? riding.DoorOpenPlus : riding.DoorOpenMinus;
                        if (doorOpen < StationWalkWorld.TrainDoorOpenThreshold) {
                            double clampedLy = Math.Sign(ly) * riding.InteriorHalfWidth;
                            X = riding.X + lx * riding.Fx - clampedLy * riding.Fy;
                            Y = riding.Y + lx * riding.Fy + clampedLy * riding.Fx;
                        }
                    }
                } else {
                    X = lastSafeX;
                    Y = lastSafeY;
                    FootZ = lastSafeFootZ;
                    RidingTrainId = null;
                    Transport = StationWalkTransportKind.None;
                }
            }

            double clampedDt = Math.Max(0.0, Math.Min(0.05, dt));
            if (clampedDt <= 0.0) return;

            if (doorTargets.Count > 0) {
                doorKeysScratch.Clear();
                foreach (var key in doorTargets.Keys) doorKeysScratch.Add(key);
                for (int i = 0; i < doorKeysScratch.Count; i++) {
                    string id = doorKeysScratch[i];
                    float target = doorTargets[id];
                    float cur = doorOpen.TryGetValue(id, out float v) ? v : 0f;
                    float diff = target - cur;
                    if (Math.Abs(diff) <= 1e-4f) {
                        doorOpen[id] = target;
                    } else {
                        float step = Math.Sign(diff) * (float)Math.Min(Math.Abs(diff), StationWalkWorld.DoorSpeed * clampedDt);
                        doorOpen[id] = cur + step;
                    }
                }
            }

            if (!string.IsNullOrEmpty(activeLiftId)) {
                StepLift(clampedDt, forward, right, sprint);
                return;
            }

            double fwdX = Math.Cos(Yaw);
            double fwdY = Math.Sin(Yaw);
            double rightX = fwdY;
            double rightY = -fwdX;

            double moveX = fwdX * forward + rightX * right;
            double moveY = fwdY * forward + rightY * right;
            double mag = Math.Sqrt(moveX * moveX + moveY * moveY);
            double speed = sprint ? StationWalkWorld.SpeedSprint : StationWalkWorld.SpeedNormal;
            if (mag > 1e-4) {
                double sc = Math.Min(1.0, mag) * speed / mag;
                moveX *= sc;
                moveY *= sc;
            } else {
                moveX = 0.0;
                moveY = 0.0;
            }

            double beltVelX = 0.0;
            double beltVelY = 0.0;
            if (World.TrySampleSurface(X, Y, FootZ, StationWalkWorld.MaxStepUp, StationWalkWorld.MaxStepDown,
                    trains, RidingTrainId, out _, out _, out var activeBelt, out _, out _) && activeBelt != null) {
                if (playing) {
                    beltVelX = activeBelt.DirX * StationWalkWorld.BeltSpeed;
                    beltVelY = activeBelt.DirY * StationWalkWorld.BeltSpeed;
                }
                double along = moveX * activeBelt.DirX + moveY * activeBelt.DirY;
                double across = moveX * activeBelt.RightX + moveY * activeBelt.RightY;
                moveX = activeBelt.DirX * along + activeBelt.RightX * (across * 0.45);
                moveY = activeBelt.DirY * along + activeBelt.RightY * (across * 0.45);
            }

            double totalDx = (moveX + beltVelX) * clampedDt;
            double totalDy = (moveY + beltVelY) * clampedDt;
            double prevX = X;
            double prevY = Y;
            if (!TryMove(X + totalDx, Y + totalDy, null, trains) && (Math.Abs(totalDx) > 1e-6 || Math.Abs(totalDy) > 1e-6)) {
                bool slid = TryMove(X + totalDx, Y, null, trains) || TryMove(X, Y + totalDy, null, trains);
                if (!slid) {
                    double[] slideAngles = {
                        Math.PI / 6.0, -Math.PI / 6.0,
                        Math.PI / 4.0, -Math.PI / 4.0,
                        Math.PI / 3.0, -Math.PI / 3.0,
                        5.0 * Math.PI / 12.0, -5.0 * Math.PI / 12.0,
                    };
                    for (int ai = 0; ai < slideAngles.Length; ai++) {
                        double c = Math.Cos(slideAngles[ai]), s = Math.Sin(slideAngles[ai]);
                        double sx = (totalDx * c - totalDy * s) * c;
                        double sy = (totalDx * s + totalDy * c) * c;
                        if (TryMove(X + sx, Y + sy, null, trains)) break;
                    }
                }
            }

            if (World.TrySampleSurface(X, Y, FootZ, StationWalkWorld.MaxStepUp, StationWalkWorld.MaxStepDown,
                    trains, RidingTrainId, out _, out var kindAfter, out _, out var trainAfter, out _)) {
                Transport = kindAfter;
                if (trainAfter != null) {
                    if (!string.Equals(RidingTrainId, trainAfter.Id, StringComparison.Ordinal)) {
                        RidingTrainId = trainAfter.Id;
                        lastTrainX = trainAfter.X;
                        lastTrainY = trainAfter.Y;
                        lastTrainFloorZ = trainAfter.FloorZ;
                    }
                } else {
                    RidingTrainId = null;
                    lastSafeX = X;
                    lastSafeY = Y;
                    lastSafeFootZ = FootZ;
                }
            } else {
                Transport = StationWalkTransportKind.None;
                RidingTrainId = null;
                lastSafeX = X;
                lastSafeY = Y;
                lastSafeFootZ = FootZ;
            }

            double walked = Math.Sqrt(Math.Pow(X - prevX - beltVelX * clampedDt, 2) + Math.Pow(Y - prevY - beltVelY * clampedDt, 2));
            if (walked > 1e-4 && Transport != StationWalkTransportKind.EscalatorUp && Transport != StationWalkTransportKind.EscalatorDown) {
                bobPhase += walked * 3.8;
                bobOffset = Math.Sin(bobPhase) * 0.022;
            } else {
                bobOffset *= Math.Max(0.0, 1.0 - clampedDt * 10.0);
            }
        }

        void StepLift(double dt, double forward, double right, bool sprint) {
            if (!World.LiftsById.TryGetValue(activeLiftId, out var lift)) {
                activeLiftId = null;
                liftPhase = StationWalkLiftPhase.None;
                return;
            }
            Transport = StationWalkTransportKind.Lift;
            bobOffset *= Math.Max(0.0, 1.0 - dt * 10.0);

            if (liftPhase == StationWalkLiftPhase.Selecting) {
                liftDoor = (float)Math.Min(1.0, liftDoor + dt / StationWalkWorld.LiftDoorTime);
                return;
            }

            if (liftPhase == StationWalkLiftPhase.Open) {
                liftDoor = (float)Math.Min(1.0, liftDoor + dt / StationWalkWorld.LiftDoorTime);
                double fwdX = Math.Cos(Yaw);
                double fwdY = Math.Sin(Yaw);
                double rightX = fwdY;
                double rightY = -fwdX;
                double mx = fwdX * forward + rightX * right;
                double my = fwdY * forward + rightY * right;
                double mag = Math.Sqrt(mx * mx + my * my);
                if (mag > 1e-4) {
                    double speed = sprint ? StationWalkWorld.SpeedSprint * 0.75 : StationWalkWorld.SpeedNormal;
                    double sc = Math.Min(1.0, mag) * speed / mag;
                    mx *= sc * dt;
                    my *= sc * dt;
                    bool canCross = liftDoor >= 0.35f;
                    if (!TryMoveInLiftMode(lift, X + mx, Y + my, canCross)) {
                        if (!TryMoveInLiftMode(lift, X + mx, Y, canCross)) {
                            TryMoveInLiftMode(lift, X, Y + my, canCross);
                        }
                    }
                }
                liftInside = InsideCabin(lift, X, Y);
                if (!liftInside) {
                    double dist = Math.Sqrt((X - lift.Cx) * (X - lift.Cx) + (Y - lift.Cy) * (Y - lift.Cy));
                    if (dist > lift.Half + 0.45) {
                        activeLiftId = null;
                        liftPhase = StationWalkLiftPhase.None;
                        Transport = StationWalkTransportKind.None;
                    }
                }
                return;
            }

            if (liftPhase == StationWalkLiftPhase.Closing) {
                liftDoor = (float)Math.Max(0.0, liftDoor - dt / StationWalkWorld.LiftDoorTime);
                if (liftInside) {
                    X = lift.Cx;
                    Y = lift.Cy;
                    FootZ = liftSurfaceZ;
                }
                if (liftDoor <= 0f) {
                    if (!liftInside || liftTargetLevelIndex == liftCurrentLevelIndex) {
                        activeLiftId = null;
                        liftPhase = StationWalkLiftPhase.None;
                        Transport = StationWalkTransportKind.None;
                        return;
                    }
                    liftPhase = StationWalkLiftPhase.Riding;
                }
                return;
            }

            if (liftPhase == StationWalkLiftPhase.Riding) {
                var targetLvl = lift.Levels[liftTargetLevelIndex];
                double targetZ = targetLvl.SurfaceZ;
                double diff = targetZ - liftSurfaceZ;
                double step = Math.Sign(diff) * Math.Min(Math.Abs(diff), StationWalkWorld.LiftSpeed * dt);
                liftSurfaceZ += step;
                X = lift.Cx;
                Y = lift.Cy;
                FootZ = liftSurfaceZ;

                if (Math.Abs(targetZ - liftSurfaceZ) < 1e-3) {
                    liftSurfaceZ = targetZ;
                    FootZ = targetZ;
                    liftCurrentLevelIndex = liftTargetLevelIndex;
                    liftSideMask = targetLvl.DoorMask != 0 ? targetLvl.DoorMask : 1;
                    liftDir = 0;
                    liftPhase = StationWalkLiftPhase.Open;
                }
            }
        }

        bool TryMoveInLiftMode(StationWalkWorld.LiftShaft lift, double nx, double ny, bool canCrossThreshold) {
            bool insideOrSill = InsideCabin(lift, nx, ny, canCrossThreshold ? -0.08 : 0.02);
            if (insideOrSill) {
                double pad = StationWalkWorld.PlayerRadius + 0.12;
                double relX = nx - lift.Cx;
                double relY = ny - lift.Cy;
                double along = relX * lift.DoorDirX + relY * lift.DoorDirY;
                double across = Math.Abs(relX * lift.DoorDirY - relY * lift.DoorDirX);
                if (across > lift.Half - pad) return false;
                var lvl = lift.Levels[liftCurrentLevelIndex];
                double maxFront = canCrossThreshold && lvl.Front ? lift.Half + 0.12 : lift.Half - pad;
                double maxBack = canCrossThreshold && lvl.Back ? lift.Half + 0.12 : lift.Half - pad;
                if (along > maxFront || along < -maxBack) return false;
                X = nx;
                Y = ny;
                FootZ = liftSurfaceZ;
                return true;
            }
            if (!canCrossThreshold && liftInside) return false;
            return TryMove(nx, ny, lift.Id);
        }

        bool TryMove(double nx, double ny, string ignoreLiftId, IReadOnlyList<StationWalkTrain> trains = null) {
            if (!World.TrySampleSurface(nx, ny, FootZ, StationWalkWorld.MaxStepUp, StationWalkWorld.MaxStepDown,
                    trains, RidingTrainId, out double nextZ, out var surfKind, out _, out _, out bool trainInsideBody)) {
                return false;
            }
            if (!(surfKind == StationWalkTransportKind.Train && trainInsideBody)) {
                bool onRamp = surfKind != StationWalkTransportKind.None
                    || Transport == StationWalkTransportKind.Stair
                    || Transport == StationWalkTransportKind.EscalatorUp
                    || Transport == StationWalkTransportKind.EscalatorDown
                    || Transport == StationWalkTransportKind.Walkway;
                if (!World.HasClearHeadroom(nx, ny, nextZ, ignoreLiftId, onRamp, doorOpen)) return false;
            }
            X = nx;
            Y = ny;
            FootZ = nextZ;
            return true;
        }

        public StationWalkHudState GetHudState() {
            World.NearestFloorMeta(FootZ - 1.0, out int floorZ, out string floorLabel);
            var hud = new StationWalkHudState {
                X = X,
                Y = Y,
                FootZ = FootZ,
                FloorZ = floorZ,
                FloorLabel = floorLabel,
                Transport = Transport,
            };

            if (!string.IsNullOrEmpty(activeLiftId) && World.LiftsById.TryGetValue(activeLiftId, out var activeLift)) {
                hud.ActiveLiftId = activeLift.Id;
                hud.ActiveLiftPhase = liftPhase;
                hud.ActiveLiftInside = liftInside;
                hud.ActiveLiftDir = liftDir;
                hud.ActiveLiftCurrentLevelIndex = liftCurrentLevelIndex;
                hud.ActiveLiftTargetLevelIndex = liftTargetLevelIndex;
                hud.ActiveLiftSelectedLevelIndex = liftSelectedLevelIndex;
                for (int i = 0; i < activeLift.Levels.Count; i++) {
                    var lvl = activeLift.Levels[i];
                    hud.ActiveLiftLevels.Add(new StationWalkHudLiftLevel {
                        Index = i,
                        CellZ = lvl.CellZ,
                        Label = lvl.Label,
                        Current = i == liftCurrentLevelIndex,
                        Target = i == liftTargetLevelIndex &&
                            (liftPhase == StationWalkLiftPhase.Closing || liftPhase == StationWalkLiftPhase.Riding),
                    });
                }
            } else if (World.TryFindNearbyLift(X, Y, FootZ, Yaw, Pitch, out var nearLift, out int nearIdx, out _)) {
                hud.NearbyLiftId = nearLift.Id;
                hud.NearbyLiftCurrentLevelIndex = nearIdx;
                for (int i = 0; i < nearLift.Levels.Count; i++) {
                    var lvl = nearLift.Levels[i];
                    hud.NearbyLiftLevels.Add(new StationWalkHudLiftLevel {
                        Index = i,
                        CellZ = lvl.CellZ,
                        Label = lvl.Label,
                        Current = i == nearIdx,
                        Target = false,
                    });
                }
            } else if (World.TryFindNearbyDoor(X, Y, FootZ, Yaw, Pitch, out var nearDoor)) {
                hud.NearbyDoorId = nearDoor.Id;
                hud.NearbyDoorOpen = doorTargets.TryGetValue(nearDoor.Id, out float dtTarget) && dtTarget > 0.5f;
            }
            return hud;
        }
    }
}

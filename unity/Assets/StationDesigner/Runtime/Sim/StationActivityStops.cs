using System;
using System.Collections.Generic;

namespace Metro.Sim {
    /// <summary>
    /// One optional passenger errand stop derived from the committed document
    /// (mirrors <c>game/src/sim/activityStops.ts</c> + <c>station.ts</c> stop registration).
    /// </summary>
    public sealed class StationActivityStopFact {
        /// <summary>Stable identifier: <c>module.Id</c> or <c>module.Id + ":seat" + slot</c> for multi-seat benches.</summary>
        public string Id = "";
        public string ModuleId = "";
        public int Node = -1;
        public string Kind = "";
        public double X;
        public double Y;
        public double Yaw;
        public StationPassengerActivity Activity = StationPassengerActivity.Shop;
        public double Duration;
        /// <summary>Walk-graph server index for serialized stops, or -1 for free-browse rooms/booths.</summary>
        public int Server = -1;
        /// <summary>False for office and toilet room shells so they are never picked as public shops.</summary>
        public bool PublicShop = true;
    }

    /// <summary>
    /// Engine-free activity stop discovery and front-only fixture access rules shared between
    /// <see cref="StationWalkGraphBuilder"/> and <see cref="StationWalkGraphWorkspace"/>.
    /// </summary>
    public static class StationActivityStops {
        public const double EdgeDecorCurtainShift = 0.15;
        public const double TvmRate = 1.5 / 60.0;

        static int NormRot(int rot) => ((rot % 4) + 4) % 4;

        public static void RotateLocal(int rot, double i, double j, out double x, out double y) {
            switch (NormRot(rot)) {
                case 1: x = -j; y = i; return;
                case 2: x = -i; y = -j; return;
                case 3: x = j; y = -i; return;
                default: x = i; y = j; return;
            }
        }

        public static void RotateLocalInt(int rot, int i, int j, out int x, out int y) {
            switch (NormRot(rot)) {
                case 1: x = -j; y = i; return;
                case 2: x = -i; y = -j; return;
                case 3: x = j; y = -i; return;
                default: x = i; y = j; return;
            }
        }

        const double LinkedSeatPitch = 0.60;

        static bool IsThreeSeatBench(string variant) => variant == "seat-2" || variant == "perforated-2";

        public static int BenchSlots(string variant) => IsThreeSeatBench(variant) ? 3 : BenchCells(variant);

        static int BenchCells(string variant) {
            switch (variant) {
                case "wood-2":
                case "steel-2":
                case "seat-2":
                case "perforated-2":
                    return 2;
                default:
                    return 1;
            }
        }

        public static double ShelfDepth(string variant) {
            switch (variant) {
                case "cooler":
                case "cooler-dark":
                    return 0.66;
                case "cooler-open":
                    return 0.72;
                case "clothing-rail":
                case "cafe-backbar":
                case "cafe-backbar-2":
                case "cafe-backbar-4":
                    return 0.60;
                case "clothing-table":
                case "ice-cream":
                case "oden-counter":
                case "oven-counter":
                    return 0.80;
                case "clothing-shoes":
                case "food-snacks":
                    return 0.55;
                case "food-bakery":
                case "fruit-tiered":
                    return 0.65;
                case "fruit-island":
                    return 0.90;
                case "books":
                case "bags":
                    return 0.40;
                default:
                    return 0.50;
            }
        }

        public static bool IsHotFoodCounter(string variant) => variant == "oden-counter" || variant == "oven-counter";

        public static bool IsStopModuleType(string type) {
            switch (type) {
                case "tvm":
                case "vending":
                case "shelf":
                case "bench":
                case "cubicle":
                case "sink":
                case "retail":
                case "shop":
                case "booth":
                    return true;
                default:
                    return false;
            }
        }

        public static bool IsEdgeDecorType(string type) =>
            type == "tvm" || type == "vending" || type == "shelf" || type == "sink";

        public static bool IsFixtureAccessType(string type) =>
            type == "bench" || type == "cubicle" || type == "sink";

        /// <summary>
        /// Computes the <c>(cellCoord, frontCoord)</c> single-entry pairs for <c>bench</c>, <c>cubicle</c>,
        /// and <c>sink</c> modules so passengers can only enter/leave through the front face.
        /// </summary>
        public static void FixtureAccessPairs(
            StationModuleFact module,
            List<(int X, int Y, int Z, int FrontX, int FrontY, int FrontZ)> output) {
            if (!IsFixtureAccessType(module.Type)) return;
            int slots = module.Type == "bench" ? BenchCells(module.Variant) : 1;
            int frontLocalY = module.Type == "cubicle" ? -1 : 1;
            RotateLocalInt(module.Rot, 0, frontLocalY, out int fx, out int fy);
            for (int slot = 0; slot < slots; slot++) {
                RotateLocalInt(module.Rot, slot, 0, out int dx, out int dy);
                StationBlockAxis.AxisStep(module.X, module.Y, module.Z, module.Axis, dx, dy, out int cx, out int cy);
                StationBlockAxis.AxisStep(cx, cy, module.Z, module.Axis, fx, fy, out int ax, out int ay);
                output.Add((cx, cy, module.Z, ax, ay, module.Z));
            }
        }

        /// <summary>
        /// Mirrors <c>edgeDecorCurtainOffset</c>: when a floor-standing glass curtain stands directly
        /// behind an edge-decor module on the same storey, shift the stop pose 0.15 m toward the curtain.
        /// </summary>
        public static void EdgeDecorCurtainOffset(
            IReadOnlyList<StationModuleFact> modules,
            StationModuleFact decor,
            out double cx,
            out double cy) {
            cx = 0;
            cy = 0;
            if (modules == null || !IsEdgeDecorType(decor.Type)) return;
            StationBlockAxis.RotateLocal(decor.EffectiveRotation, 0, decor.Type == "sink" ? 1 : -1, out double wdx, out double wdy);
            int decorSpan = decor.Type == "shelf" ? Math.Max(1, decor.Width)
                : decor.Type == "vending" && decor.Variant == "wide" ? 2 : 1;
            for (int i = 0; i < modules.Count; i++) {
                var g = modules[i];
                if (g.Type != "glass" || !g.GlassFloorStanding || g.Z != decor.Z) continue;
                StationBlockAxis.RotateLocal(g.EffectiveRotation, 0, -1, out double gdx, out double gdy);
                if (Math.Sqrt((wdx + gdx) * (wdx + gdx) + (wdy + gdy) * (wdy + gdy)) > 1e-3) continue;
                int gSpan = Math.Max(1, g.Width);
                bool overlap = false;
                for (int ds = 0; ds < decorSpan && !overlap; ds++) {
                    RotateLocalInt(decor.Rot, ds, 0, out int dcx, out int dcy);
                    StationBlockAxis.AxisStep(decor.X, decor.Y, decor.Z, decor.Axis, dcx, dcy, out int tx, out int ty);
                    for (int gs = 0; gs < gSpan; gs++) {
                        RotateLocalInt(g.Rot, gs, 0, out int gcx, out int gcy);
                        StationBlockAxis.AxisStep(g.X, g.Y, g.Z, g.Axis, gcx, gcy, out int gx, out int gy);
                        if (gx == tx && gy == ty) {
                            overlap = true;
                            break;
                        }
                    }
                }
                if (overlap) {
                    cx = wdx * EdgeDecorCurtainShift;
                    cy = wdy * EdgeDecorCurtainShift;
                    return;
                }
            }
        }

        /// <summary>
        /// Mirrors <c>activityStopPlaces(mod, modules)</c>: returns the stop pose(s) for
        /// <c>tvm</c>, <c>vending</c>, <c>shelf</c>, <c>bench</c>, <c>cubicle</c>, and <c>sink</c>.
        /// </summary>
        public static void ActivityStopPlaces(
            StationModuleFact module,
            IReadOnlyList<StationModuleFact> modules,
            List<StationActivityStopFact> output) {
            StationPassengerActivity activity;
            double duration;
            double localY;
            double localX = 0;
            double facing;
            int slots = 1;
            bool usesCurtain = false;

            switch (module.Type) {
                case "tvm": {
                    activity = StationPassengerActivity.Ticket;
                    duration = 24.0;
                    var variant = module.Variant;
                    bool wall = variant == "recharge-wall";
                    localY = wall ? 0.55 : variant == "recharge" ? -0.53 : -0.55;
                    facing = wall ? -Math.PI * 0.5 : Math.PI * 0.5;
                    usesCurtain = !wall;
                    break;
                }
                case "vending":
                    if (module.Variant == "atm") return;
                    activity = StationPassengerActivity.Vending;
                    duration = 12.0;
                    localX = module.Variant == "wide" ? 1 : 0;
                    localY = module.Variant == "wide" ? -0.65 : -0.60;
                    facing = Math.PI * 0.5;
                    usesCurtain = true;
                    break;
                case "shelf":
                    activity = StationPassengerActivity.Shop;
                    duration = 18.0;
                    usesCurtain = !IsHotFoodCounter(module.Variant);
                    localY = usesCurtain ? 0.5 - ShelfDepth(module.Variant) * 0.5 - 0.8 : -0.8;
                    facing = Math.PI * 0.5;
                    break;
                case "bench":
                    activity = StationPassengerActivity.Sit;
                    duration = 45.0;
                    localY = 0.075 + 0.13; // 0.205
                    facing = Math.PI * 0.5;
                    slots = BenchSlots(module.Variant);
                    break;
                case "cubicle":
                    activity = StationPassengerActivity.Toilet;
                    duration = 55.0;
                    localY = -0.26;
                    facing = -Math.PI * 0.5;
                    break;
                case "sink":
                    activity = StationPassengerActivity.Wash;
                    duration = 16.0;
                    localY = 0.22;
                    facing = -Math.PI * 0.5;
                    usesCurtain = true;
                    break;
                default:
                    return;
            }

            bool wallRecharge = module.Type == "tvm" && module.Variant == "recharge-wall";
            if (wallRecharge && module.HasWallFace) {
                double angle = module.WallFaceTurn * (Math.PI * 0.5);
                double baseX = module.X + module.WallFaceX - Math.Sin(angle) * 0.5;
                double baseY = module.Y + module.WallFaceY + Math.Cos(angle) * 0.5;
                StationBlockAxis.RotateLocal(module.WallFaceTurn, localX, localY, out double wdx, out double wdy);
                output.Add(new StationActivityStopFact {
                    Id = module.Id ?? "",
                    ModuleId = module.Id ?? "",
                    Kind = module.Type,
                    X = baseX + wdx,
                    Y = baseY + wdy,
                    Yaw = facing + angle,
                    Activity = activity,
                    Duration = duration,
                    Server = -1,
                    PublicShop = true,
                });
                return;
            }

            double cx = 0, cy = 0;
            if (usesCurtain) EdgeDecorCurtainOffset(modules, module, out cx, out cy);
            double rot = module.EffectiveRotation;
            double deltaY = StationModuleAlign.DeltaY(module.Type, module.Variant, "", "", false, module.Align);
            StationModuleAlign.WorldOffset(rot, 0.0, deltaY, out double ax, out double ay);
            double yaw = facing + rot * (Math.PI * 0.5);
            string baseId = module.Id ?? "";
            bool linkedSeats = module.Type == "bench" && IsThreeSeatBench(module.Variant);
            for (int slot = 0; slot < slots; slot++) {
                double slotX = linkedSeats ? 0.5 + (slot - 1) * LinkedSeatPitch : localX + slot;
                StationBlockAxis.RotateLocal(rot, slotX, localY, out double dx, out double dy);
                output.Add(new StationActivityStopFact {
                    Id = slot == 0 ? baseId : (baseId + ":seat" + slot),
                    ModuleId = baseId,
                    Kind = module.Type,
                    X = module.X + 0.5 + module.RailOffsetX + ax + dx + cx,
                    Y = module.Y + 0.5 + module.RailOffsetY + ay + dy + cy,
                    Yaw = yaw,
                    Activity = activity,
                    Duration = duration,
                    Server = -1,
                    PublicShop = true,
                });
            }
        }

        static int ResolveShopNode(StationModuleFact module, Func<int, int, int, int> nodeAt) {
            int w = Math.Max(1, module.Width);
            int h = Math.Max(1, module.Height > 0 ? module.Height : module.Depth);
            int cx = module.X + (w >> 1);
            int cy = module.Y + (h >> 1);
            int n = nodeAt(cx, module.Y, module.Z);
            if (n >= 0) return n;
            n = nodeAt(module.X, cy, module.Z);
            if (n >= 0) return n;
            n = nodeAt(cx, cy, module.Z);
            if (n >= 0) return n;
            n = nodeAt(module.X + 1, module.Y + 1, module.Z);
            if (n >= 0) return n;
            for (int y = module.Y; y < module.Y + h; y++) {
                for (int x = module.X; x < module.X + w; x++) {
                    n = nodeAt(x, y, module.Z);
                    if (n >= 0) return n;
                }
            }
            return -1;
        }

        static int ResolveBoothNode(StationModuleFact module, Func<int, int, int, int> nodeAt) {
            int w = Math.Max(1, module.Width);
            int h = Math.Max(1, module.Height > 0 ? module.Height : module.Depth);
            int cx = module.X + (w >> 1);
            int cy = module.Y + (h >> 1);
            int[] xs = { cx, module.X - 1, module.X + w, cx, module.X - 1, module.X + w, module.X - 1, module.X + w };
            int[] ys = { module.Y - 1, cy, cy, module.Y + h, module.Y - 1, module.Y - 1, module.Y + h, module.Y + h };
            for (int i = 0; i < xs.Length; i++) {
                int rx = xs[i], ry = ys[i];
                if (module.Axis != 0) {
                    StationBlockAxis.OrientedModuleCell(module.X, module.Y, module.Axis, rx, ry, module.Z, out rx, out ry);
                }
                int n = nodeAt(rx, ry, module.Z);
                if (n >= 0) return n;
            }
            return -1;
        }

        /// <summary>
        /// Populates <see cref="StationWalkGraph.Stops"/> and their <c>"stop"</c> servers in exact
        /// document order. Shared verbatim by full build and incremental workspace rebuild.
        /// </summary>
        public static void PopulateGraphStops(
            StationWalkGraph graph,
            IReadOnlyList<StationModuleFact> modules,
            Func<int, int, int, int> nodeAt,
            Func<StationServerFact, int> addServer) {
            if (graph == null || modules == null || nodeAt == null || addServer == null) return;
            var places = new List<StationActivityStopFact>(4);
            for (int i = 0; i < modules.Count; i++) {
                var module = modules[i];
                switch (module.Type) {
                    case "tvm":
                    case "vending":
                    case "shelf":
                    case "bench":
                    case "cubicle":
                    case "sink": {
                        places.Clear();
                        ActivityStopPlaces(module, modules, places);
                        for (int p = 0; p < places.Count; p++) {
                            var place = places[p];
                            int node;
                            if (graph.PlanNodeIndex != null) {
                                node = graph.TryNodeAtWorld(place.X, place.Y, module.Z, out int wn) ? wn : -1;
                            } else {
                                node = nodeAt((int)Math.Floor(place.X), (int)Math.Floor(place.Y), module.Z);
                            }
                            if (node < 0) continue;
                            int srvId = addServer(new StationServerFact {
                                Kind = "stop",
                                Label = module.Type,
                                Rate = TvmRate,
                                Node = node,
                                ExitNode = -1,
                                Batch = 1,
                                StopId = place.Id,
                            });
                            place.Node = node;
                            place.Server = srvId;
                            graph.Stops.Add(place);
                        }
                        break;
                    }
                    case "retail": {
                        int node = nodeAt(module.X, module.Y, module.Z);
                        if (node < 0) break;
                        graph.Stops.Add(new StationActivityStopFact {
                            Id = module.Id ?? "",
                            ModuleId = module.Id ?? "",
                            Node = node,
                            Kind = "retail",
                            X = graph.NodeX[node],
                            Y = graph.NodeY[node],
                            Yaw = 0,
                            Activity = StationPassengerActivity.Shop,
                            Duration = 0,
                            Server = -1,
                            PublicShop = true,
                        });
                        break;
                    }
                    case "shop": {
                        int node = ResolveShopNode(module, nodeAt);
                        if (node < 0) break;
                        bool publicShop = !string.Equals(module.ShopKind, "office", StringComparison.Ordinal) &&
                                          !string.Equals(module.ShopKind, "toilet", StringComparison.Ordinal);
                        graph.Stops.Add(new StationActivityStopFact {
                            Id = module.Id ?? "",
                            ModuleId = module.Id ?? "",
                            Node = node,
                            Kind = "shop",
                            X = graph.NodeX[node],
                            Y = graph.NodeY[node],
                            Yaw = 0,
                            Activity = StationPassengerActivity.Shop,
                            Duration = 0,
                            Server = -1,
                            PublicShop = publicShop,
                        });
                        break;
                    }
                    case "booth": {
                        int node = ResolveBoothNode(module, nodeAt);
                        if (node < 0) break;
                        graph.Stops.Add(new StationActivityStopFact {
                            Id = module.Id ?? "",
                            ModuleId = module.Id ?? "",
                            Node = node,
                            Kind = "booth",
                            X = graph.NodeX[node],
                            Y = graph.NodeY[node],
                            Yaw = 0,
                            Activity = StationPassengerActivity.Shop,
                            Duration = 0,
                            Server = -1,
                            PublicShop = true,
                        });
                        break;
                    }
                }
            }
        }
    }
}

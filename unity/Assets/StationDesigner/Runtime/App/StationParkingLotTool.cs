using System;
using System.Collections.Generic;
using Metro.Build;
using UnityEngine;

namespace Metro.App {
    /// <summary>
    /// Rectangular parking lot placement & vehicle-generation tool (<c>parking-lot-*</c>)
    /// mirroring Web <c>ParkingLotTool.ts</c>: click places one default bay, left-drag
    /// stretches any W×D lot with realistic arrangements + optional lines + random
    /// <c>parked-vehicle</c> modules committed in one undo frame; right-drag removes lots.
    /// </summary>
    public static class StationParkingLotTool {
        public const float DragPixels = 4f;

        sealed class Gesture {
            public int Button;
            public bool Remove;
            public StationCellKey Anchor;
            public StationCellKey Target;
            public ParkingArrangement Arrangement;
            public bool Lines;
            public ParkingVehicleDensity Density;
            public int Rotation;
            public int Seed;
            public int Axis;
            public float PressX, PressY;
            public bool Dragged;

            public bool Dragging(StationPointerEvent pointer) {
                float dx = pointer.X - PressX, dy = pointer.Y - PressY;
                return Mathf.Sqrt(dx * dx + dy * dy) > DragPixels;
            }
        }

        static Gesture gesture;
        static readonly List<StationPlacementPlan> accepted = new List<StationPlacementPlan>();
        static readonly List<StationPlacementPlan> refused = new List<StationPlacementPlan>();
        static StationCellKey aim;
        static bool hasAim;
        static int seedCounter = (Environment.TickCount & 0x7fffffff) | 1;
        static int hoverSeed = unchecked((int)0x3b71c5a3);

        public static IReadOnlyList<StationPlacementPlan> Accepted => accepted;
        public static IReadOnlyList<StationPlacementPlan> Refused => refused;
        public static bool HasGesture => gesture != null;
        public static bool IsRemoving => gesture != null && gesture.Remove;

        public static bool IsArmed() =>
            string.Equals(StationToolSelection.Active, "module", StringComparison.Ordinal) &&
            StationParkingLot.IsParkingLotPalette(StationToolSelection.Setting("moduleType"));

        static int NextSeed() {
            unchecked {
                seedCounter = (seedCounter * 1664525 + 1013904223) & 0x7fffffff;
                if (seedCounter == 0) seedCounter = 1;
                return seedCounter;
            }
        }

        public static void Reset() {
            gesture = null;
            accepted.Clear();
            refused.Clear();
            hasAim = false;
        }

        public static void Cancel() => Reset();

        public static void Miss() {
            hasAim = false;
            accepted.Clear();
            refused.Clear();
            if (gesture == null) StationEditSession.Plan = null;
        }

        public static void Publish() {
            StationEditSession.Plan = accepted.Count > 0 ? accepted[0] : (refused.Count > 0 ? refused[0] : null);
            StationEditSession.Cells = null;
        }

        static StationCellKey ApplyAxisTile(StationSceneHit hit, StationCellKey raw, int axis) {
            if (axis == 0 || hit == null) return raw;
            var pt = hit.Point;
            var tiled = Metro.Sim.StationBlockAxis.AxisTile(axis, pt.X, pt.Y, raw.Z);
            return new StationCellKey(tiled.X, tiled.Y, tiled.Z);
        }

        static bool TryAimCell(StationSceneHit hit, Ray ray, out StationCellKey cell,
            bool remove = false, StationCellKey? removeAnchor = null, int axisOverride = -1) {
            cell = default;
            int axis = axisOverride >= 0 ? axisOverride : StationToolSelection.BuildAxis;
            if (hit != null) {
                if (remove && hit.HasModule && hit.ModuleWins && hit.Module != null &&
                    string.Equals(hit.Module.Type, "parking-lot", StringComparison.Ordinal)) {
                    cell = new StationCellKey(hit.Module.X, hit.Module.Y, hit.Module.Z);
                    return true;
                }
                if (hit.HasCell) {
                    cell = ApplyAxisTile(hit, hit.CellKey, axis);
                    return true;
                }
                if (remove && removeAnchor.HasValue && hit.EditCell.HasCell) {
                    cell = ApplyAxisTile(hit, new StationCellKey(hit.EditCell.X, hit.EditCell.Y, removeAnchor.Value.Z), axis);
                    return true;
                }
            }
            if (remove && removeAnchor.HasValue && Mathf.Abs(ray.direction.y) > 1e-5f) {
                float planeY = removeAnchor.Value.Z + 1f;
                float t = (planeY - ray.origin.y) / ray.direction.y;
                if (t > 0f) {
                    var p = ray.origin + ray.direction * t;
                    int x = Mathf.FloorToInt(p.x);
                    int y = Mathf.FloorToInt(p.z);
                    if (axis != 0) {
                        var tiled = Metro.Sim.StationBlockAxis.AxisTile(axis, p.x, p.z, removeAnchor.Value.Z);
                        cell = new StationCellKey(tiled.X, tiled.Y, tiled.Z);
                    } else {
                        cell = new StationCellKey(x, y, removeAnchor.Value.Z);
                    }
                    return true;
                }
            }
            return false;
        }

        public static bool Begin(StationGameHost host, StationSceneHit hit, StationPointerEvent pointer, Ray ray,
            int button, out string reason) {
            reason = null;
            if (host?.Index == null) { reason = "no-session"; return false; }
            bool remove = button == 2;
            int axis = remove && hit?.Module != null && hit.Module.Type == "parking-lot"
                ? hit.Module.EffectiveAxisDegrees
                : StationToolSelection.BuildAxis;
            if (!TryAimCell(hit, ray, out var anchor, remove, null, axis)) {
                reason = "no-hit";
                return false;
            }
            var arr = StationParkingLot.ArrangementFromPaletteId(StationToolSelection.Setting("moduleType"));
            bool lines = StationToolSelection.SettingBool("parkingLines", true);
            var density = StationParkingLot.ParseDensity(StationToolSelection.Setting("parkingVehicleDensity"));
            int rot = StationToolSelection.SettingInt("rotation", 0);
            int seed = remove ? 0 : NextSeed();
            if (!remove) hoverSeed = seed;
            gesture = new Gesture {
                Button = button,
                Remove = remove,
                Anchor = anchor,
                Target = anchor,
                Arrangement = arr,
                Lines = lines,
                Density = density,
                Rotation = ((rot % 4) + 4) % 4,
                Seed = seed,
                Axis = axis,
                PressX = pointer.X,
                PressY = pointer.Y,
                Dragged = false,
            };
            aim = anchor;
            hasAim = true;
            PlanGesture(host, gesture);
            return true;
        }

        public static void AimAt(StationGameHost host, StationSceneHit hit, Ray ray, StationPointerEvent pointer) {
            if (host?.Index == null) { Miss(); return; }
            if (gesture != null) {
                if (gesture.Dragging(pointer) && TryAimCell(hit, ray, out var target, gesture.Remove, gesture.Anchor, gesture.Axis)) {
                    gesture.Target = new StationCellKey(target.X, target.Y, gesture.Anchor.Z);
                    gesture.Dragged = gesture.Target.X != gesture.Anchor.X || gesture.Target.Y != gesture.Anchor.Y;
                } else {
                    gesture.Target = gesture.Anchor;
                    gesture.Dragged = false;
                }
                gesture.Arrangement = StationParkingLot.ArrangementFromPaletteId(StationToolSelection.Setting("moduleType"));
                gesture.Lines = StationToolSelection.SettingBool("parkingLines", true);
                gesture.Density = StationParkingLot.ParseDensity(StationToolSelection.Setting("parkingVehicleDensity"));
                gesture.Rotation = ((StationToolSelection.SettingInt("rotation", 0) % 4) + 4) % 4;
                PlanGesture(host, gesture);
                return;
            }
            if (!TryAimCell(hit, ray, out var cell)) { Miss(); return; }
            aim = cell;
            hasAim = true;
            var hover = new Gesture {
                Anchor = cell,
                Target = cell,
                Arrangement = StationParkingLot.ArrangementFromPaletteId(StationToolSelection.Setting("moduleType")),
                Lines = StationToolSelection.SettingBool("parkingLines", true),
                Density = StationParkingLot.ParseDensity(StationToolSelection.Setting("parkingVehicleDensity")),
                Rotation = ((StationToolSelection.SettingInt("rotation", 0) % 4) + 4) % 4,
                Seed = hoverSeed,
                Axis = StationToolSelection.BuildAxis,
                Remove = false,
                Dragged = false,
            };
            PlanGesture(host, hover);
        }

        public static bool Finish(StationGameHost host, StationSceneHit hit, StationPointerEvent pointer, Ray ray,
            out string code, out string reason) {
            code = null;
            reason = null;
            var current = gesture;
            if (current == null || host?.Index == null) { Reset(); code = "no-gesture"; return false; }
            if (current.Dragging(pointer) && TryAimCell(hit, ray, out var target, current.Remove, current.Anchor, current.Axis)) {
                current.Target = new StationCellKey(target.X, target.Y, current.Anchor.Z);
                current.Dragged = current.Target.X != current.Anchor.X || current.Target.Y != current.Anchor.Y;
            }
            PlanGesture(host, current);
            if (accepted.Count == 0) {
                code = current.Remove ? "no-parking-lot-to-remove" : "cannot-place-parking-lot";
                reason = refused.Count > 0 ? refused[0].Reason : code;
                Reset();
                return false;
            }

            var patch = new StationCellPatch();
            if (current.Remove) {
                for (int i = 0; i < accepted.Count; i++) {
                    var id = accepted[i]?.Candidate?.Id;
                    if (!string.IsNullOrEmpty(id)) {
                        patch.RemoveModuleIds.Add(id);
                        patch.Changed++;
                    }
                }
            } else {
                for (int i = 0; i < accepted.Count; i++) {
                    var cand = accepted[i]?.Candidate;
                    if (cand != null) patch.AddModule(cand);
                }
            }
            if (!StationEditSession.TryApplyCells(host, patch,
                    current.Remove ? "remove parking lot" : "place parking lot", null, out _, out code)) {
                reason = code;
                Reset();
                return false;
            }
            if (!current.Remove) hoverSeed = NextSeed();
            Reset();
            return true;
        }

        static void PlanGesture(StationGameHost host, Gesture current) {
            accepted.Clear();
            refused.Clear();
            if (host?.Index == null) return;
            int axis = current.Axis;
            var la = axis != 0 ? Metro.Sim.StationBlockAxis.AxisAddress(axis, current.Anchor.X, current.Anchor.Y, current.Anchor.Z, inverse: true)
                               : new Metro.Sim.AxisGridTile(current.Anchor.X, current.Anchor.Y, current.Anchor.Z);
            var lb = axis != 0 ? Metro.Sim.StationBlockAxis.AxisAddress(axis, current.Target.X, current.Target.Y, current.Target.Z, inverse: true)
                               : new Metro.Sim.AxisGridTile(current.Target.X, current.Target.Y, current.Target.Z);

            if (current.Remove) {
                int z = current.Anchor.Z;
                int minX = Math.Min(la.X, lb.X), maxX = Math.Max(la.X, lb.X) + 1;
                int minY = Math.Min(la.Y, lb.Y), maxY = Math.Max(la.Y, lb.Y) + 1;
                var removedLots = new List<StationModuleRecord>();
                foreach (var mod in host.Index.Document.Modules) {
                    if (mod == null || !string.Equals(mod.Type, "parking-lot", StringComparison.Ordinal)) continue;
                    if (mod.Z != z || mod.EffectiveAxisDegrees != axis) continue;
                    if (axis == 0) {
                        StationParkingLot.WorldBounds(mod, out double x0, out double y0, out double x1, out double y1);
                        if (!(x0 < maxX && x1 > minX && y0 < maxY && y1 > minY)) continue;
                    } else {
                        var ml = Metro.Sim.StationBlockAxis.AxisAddress(axis, mod.X, mod.Y, z, inverse: true);
                        if (ml.X < minX || ml.X >= maxX || ml.Y < minY || ml.Y >= maxY) continue;
                    }
                    removedLots.Add(mod);
                    var removal = new StationPlacementPlan { Candidate = StationModulePlacement.DraftOf(mod) };
                    removal.CellX = mod.X; removal.CellY = mod.Y; removal.CellZ = mod.Z;
                    accepted.Add(removal);
                }
                if (removedLots.Count > 0) {
                    var cars = StationParkingLot.ParkedVehiclesOnLots(host.Index.ModulesOfType("parked-vehicle"), removedLots);
                    for (int ci = 0; ci < cars.Count; ci++) {
                        var car = cars[ci];
                        var carRemoval = new StationPlacementPlan { Candidate = StationModulePlacement.DraftOf(car) };
                        carRemoval.CellX = car.X; carRemoval.CellY = car.Y; carRemoval.CellZ = car.Z;
                        accepted.Add(carRemoval);
                    }
                }
                return;
            }

            int spanU = Math.Abs(lb.X - la.X) + 1;
            int spanV = Math.Abs(lb.Y - la.Y) + 1;
            if ((long)spanU * spanV > StationCellPlanner.MaxDragCells) return;

            int rot = current.Rotation;
            int w, d, cornerU, cornerV;
            if (current.Dragged) {
                int minU = Math.Min(la.X, lb.X), maxU = Math.Max(la.X, lb.X);
                int minV = Math.Min(la.Y, lb.Y), maxV = Math.Max(la.Y, lb.Y);
                w = (rot % 2 == 1) ? spanV : spanU;
                d = (rot % 2 == 1) ? spanU : spanV;
                cornerU = rot == 1 || rot == 2 ? maxU : minU;
                cornerV = rot == 2 || rot == 3 ? maxV : minV;
            } else {
                var def = StationParkingLot.DefaultSize(current.Arrangement);
                w = def.DefaultW;
                d = def.DefaultD;
                StationFootprints.RotateLocal(rot, -Math.Floor((w - 1) / 2.0), -Math.Floor((d - 1) / 2.0), out double dx, out double dy);
                cornerU = la.X + (int)Math.Round(dx);
                cornerV = la.Y + (int)Math.Round(dy);
            }

            int wx = cornerU, wy = cornerV, wz = current.Anchor.Z;
            if (axis != 0) {
                var wt = Metro.Sim.StationBlockAxis.AxisAddress(axis, cornerU, cornerV, wz, inverse: false);
                wx = wt.X; wy = wt.Y;
            }
            bool hasOffset = false;
            double ox = 0, oy = 0;
            if (axis != 0) {
                Metro.Sim.StationBlockAxis.OrientedCellCenter(wx, wy, axis, out double cx, out double cy);
                ox = cx - (wx + 0.5);
                oy = cy - (wy + 0.5);
                hasOffset = Math.Abs(ox) > 1e-7 || Math.Abs(oy) > 1e-7;
            }

            int nextNum = host.Index.Document.ModuleCount + 1;
            while (host.Index.GetModule("parking-lot-" + nextNum) != null) nextNum++;
            var lotDraft = new StationEditDraft {
                Id = "parking-lot-" + nextNum++,
                Type = "parking-lot",
                X = wx, Y = wy, Z = wz,
                Width = w, Depth = d,
                Rotation = rot,
                Axis = axis,
                HasRailOffset = hasOffset,
                RailOffsetX = ox,
                RailOffsetY = oy,
            };
            lotDraft.Set("arrangement", StationParkingLot.ArrangementKey(current.Arrangement));
            bool lines = StationParkingLot.LinesEnabled(current.Arrangement, current.Lines);
            if (!lines) lotDraft.Set(false, "lines");

            var lotPlan = StationModulePlacement.ValidateDraft(host.Index, lotDraft);
            if (!lotPlan.Ok) {
                refused.Add(lotPlan);
                return;
            }
            accepted.Add(lotPlan);

            var vehicles = StationParkingLot.PlanVehicles(wx, wy, wz, w, d, rot, axis, hasOffset, ox, oy,
                current.Arrangement, lines, current.Density, current.Seed);
            var taken = new HashSet<string>(StringComparer.Ordinal);
            int vehNum = host.Index.Document.ModuleCount + 1;
            for (int i = 0; i < vehicles.Count; i++) {
                var v = vehicles[i];
                while (host.Index.GetModule("parked-vehicle-" + vehNum) != null || !taken.Add("parked-vehicle-" + vehNum)) vehNum++;
                var vDraft = new StationEditDraft {
                    Id = "parked-vehicle-" + vehNum++,
                    Type = "parked-vehicle",
                    X = v.X, Y = v.Y, Z = v.Z,
                    Width = v.W, Depth = v.D,
                    Rotation = v.Rot,
                    Axis = v.Axis,
                    HasRailOffset = v.HasRailOffset,
                    RailOffsetX = v.RailOffsetX,
                    RailOffsetY = v.RailOffsetY,
                };
                vDraft.Set("variant", v.Variant);
                var vPlan = StationModulePlacement.ValidateDraft(host.Index, vDraft);
                if (vPlan.Ok) accepted.Add(vPlan);
            }
        }
    }
}

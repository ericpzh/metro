using System;
using System.Collections.Generic;
using System.Runtime.CompilerServices;
using Metro.Build;
using UnityEngine;

namespace Metro.App {
    /// <summary>
    /// The 屋顶 gesture owner (plan 28 §3): a port of `TileEquipmentTool` for the Structure roof tiles.
    ///
    /// Unlike the one-piece equipment palette, a roof tile is an **area or bay gesture**: a thin
    /// plate fills a rectangle the drag draws, a truss bay runs a line of four-metre bays along
    /// its own crest axis, and the release lays (or lifts) every piece the ghost showed. The aim
    /// uses the hit cell and active level for a roof bay, the hit face for a thin slab, and
    /// the floor for a stair block. The same
    /// <see cref="Cells"/> answer feeds hover, the settings refresh and the release, so the ghost
    /// is the batch the press commits.
    ///
    /// Nothing here writes: <see cref="Begin"/>/<see cref="Finish"/> hand one
    /// <see cref="StationCellPatch"/> to the shared transaction, so a roof gesture is one
    /// revision and one undo frame like every other edit.
    /// </summary>
    public static class StationRoofTool {
        /// <summary>The catalogue bay: four cells along the run (`TRUSS_ROOF_BAY`).</summary>
        public const int Bay = 4;
        /// <summary>`DRAG_PX`: pointer travel that counts as a drag.</summary>
        public const float DragPixels = 4f;
        /// <summary>`LONG_PRESS_MS`: hold before a press becomes a rectangle, for the bay tiles.</summary>
        public const double LongPressMs = 160;

        /// <summary>The gesture's press record: the anchor, the armed tile and the press itself.</summary>
        sealed class Gesture {
            public string TileType = "";
            public int Rotation;
            public int Axis;
            public int RoofWidth = 4;
            public double BlockHeight = 1;
            public int Button;
            public bool Remove;
            public StationCellKey Anchor;
            public StationCellKey Target;
            public string PlateSnap = "";
            public string PickedRoofId = "";
            public float PressX, PressY;
            public double PressTimeMs;

            /// <summary>
            /// The reference's click-versus-drag test: a thin plate fills its rectangle as soon
            /// as the pointer travels, while a bay tile keeps the long-press guard so a quick
            /// tap stays one bay (`TileEquipmentTool.cells`).
            /// </summary>
            public bool Dragging(StationPointerEvent pointer) {
                float dx = pointer.X - PressX, dy = pointer.Y - PressY;
                if (Mathf.Sqrt(dx * dx + dy * dy) <= DragPixels) return false;
                if (string.Equals(TileType, "roof", StringComparison.Ordinal)) return true;
                if (PressTimeMs < 0 || pointer.TimeMs < 0) return false;
                return pointer.TimeMs - PressTimeMs >= LongPressMs;
            }
        }

        static Gesture gesture;
        static readonly List<StationPlacementPlan> accepted = new List<StationPlacementPlan>();
        static readonly List<StationPlacementPlan> refused = new List<StationPlacementPlan>();
        static StationCellKey aim;
        static bool hasAim;

        sealed class RoofIndex {
            public readonly Dictionary<StationCellKey, StationModuleRecord> StairBlocks = new Dictionary<StationCellKey, StationModuleRecord>();
            public readonly Dictionary<(string Tile, StationCellKey Cell), StationModuleRecord> ByTile = new Dictionary<(string, StationCellKey), StationModuleRecord>();
            public readonly Dictionary<StationCellKey, StationModuleRecord> AnyRoof = new Dictionary<StationCellKey, StationModuleRecord>();
        }

        static readonly ConditionalWeakTable<StationIndex, RoofIndex> roofIndexes = new ConditionalWeakTable<StationIndex, RoofIndex>();

        static RoofIndex IndexOf(StationIndex index) {
            if (index == null) return null;
            if (roofIndexes.TryGetValue(index, out var cached)) return cached;
            var built = new RoofIndex();
            var roofs = index.ModulesOfType("roof");
            for (int i = 0; i < roofs.Count; i++) {
                var module = roofs[i];
                if (module == null) continue;
                string tile = TileOf(module);
                if (!StationRoofRules.IsVariant(module.Config.Text("variant")) && module.Width <= 1 && module.Depth <= 1) {
                    var key = new StationCellKey(module.X, module.Y, module.Z);
                    if (!built.AnyRoof.ContainsKey(key)) built.AnyRoof[key] = module;
                    var tk = (tile, key);
                    if (!built.ByTile.ContainsKey(tk)) built.ByTile[tk] = module;
                } else {
                    if (module.Axis != 0) {
                        var anchorKey = new StationCellKey(module.X, module.Y, module.Z);
                        if (!built.AnyRoof.ContainsKey(anchorKey)) built.AnyRoof[anchorKey] = module;
                        var atk = (tile, anchorKey);
                        if (!built.ByTile.ContainsKey(atk)) built.ByTile[atk] = module;
                    }
                    foreach (var point in StationFootprints.TrackCells(module)) {
                        var key = new StationCellKey((int)Math.Round(point.X), (int)Math.Round(point.Y), module.Z);
                        if (!built.AnyRoof.ContainsKey(key)) built.AnyRoof[key] = module;
                        var tk = (tile, key);
                        if (!built.ByTile.ContainsKey(tk)) built.ByTile[tk] = module;
                    }
                }
            }
            var stairs = index.ModulesOfType("stair");
            for (int i = 0; i < stairs.Count; i++) {
                var module = stairs[i];
                if (!IsStairBlock(module)) continue;
                var key = new StationCellKey(module.X, module.Y, module.Z);
                if (!built.StairBlocks.ContainsKey(key)) built.StairBlocks[key] = module;
            }
            roofIndexes.Add(index, built);
            return built;
        }

        static StationIndex lastPlanIndex;
        static string lastPlanKey = "";

        /// <summary>The batch the release would lay (one plan per aimed cell).</summary>
        public static IReadOnlyList<StationPlacementPlan> Accepted => accepted;
        /// <summary>The batch the release would refuse (drawn red beside the accepted ones).</summary>
        public static IReadOnlyList<StationPlacementPlan> Refused => refused;
        /// <summary>A press is in flight for a roof tile.</summary>
        public static bool HasGesture => gesture != null;
        /// <summary>True while an in-flight roof gesture is removing existing roof pieces.</summary>
        public static bool IsRemoving => gesture != null && gesture.Remove;

        public static bool IsArmed() => IsTile(StationToolSelection.Setting("moduleType")) &&
                                        string.Equals(StationToolSelection.Active, "module", StringComparison.Ordinal);

        static bool IsTile(string paletteId) => paletteId == "stair-block" || IsRoofTile(paletteId);

        static bool IsRoofTile(string paletteId) => paletteId == "roof" || StationRoofRules.BayVariant(paletteId) != null;

        /// <summary>True for roof bays, which run lines instead of filling areas.</summary>
        static bool IsTrussRun(string tileType) => !string.Equals(tileType, "roof", StringComparison.Ordinal) &&
                                                    IsRoofTile(tileType);

        public static void Reset() {
            gesture = null;
            accepted.Clear();
            refused.Clear();
            hasAim = false;
            lastPlanIndex = null;
            lastPlanKey = "";
        }

        // -------------------------------------------------------------------- aim

        /// <summary>
        /// The aim cell for one hit. A thin plate follows the pointed **surface**: a roof piece
        /// already under the pointer snaps to its own cell and plate snap (`roofSnap`), and any
        /// other surface steps one cell out along its face (`hit.place`). A truss bay or canopy
        /// uses the hit cell's plan coordinates on the active editing level.
        /// </summary>
        static StationCellKey ApplyAxisTile(StationSceneHit hit, StationCellKey raw, int axis) {
            if (axis == 0 || hit == null) return raw;
            var pt = hit.Point;
            var tiled = Metro.Sim.StationBlockAxis.AxisTile(axis, pt.X, pt.Y, raw.Z);
            return new StationCellKey(tiled.X, tiled.Y, tiled.Z);
        }

        static bool TryAim(StationGameHost host, StationSceneHit hit, Ray ray, string tileType,
            out StationCellKey cell, out string plateSnap,
            bool remove = false, StationCellKey? removeAnchor = null, string removePlateSnap = "", int axisOverride = -1) {
            cell = default;
            plateSnap = "";
            if (host == null) return false;
            int axis = axisOverride >= 0 ? axisOverride : (remove ? 0 : StationToolSelection.BuildAxis);
            if (remove && removeAnchor.HasValue) {
                var anchor = removeAnchor.Value;
                if (tileType == "stair-block") {
                    if (hit != null && hit.HasModule && hit.ModuleWins && IsStairBlock(hit.Module)) {
                        cell = new StationCellKey(hit.Module.X, hit.Module.Y, hit.Module.Z);
                        return true;
                    }
                    if (hit != null && hit.EditCell.HasCell) {
                        cell = ApplyAxisTile(hit, new StationCellKey(hit.EditCell.X, hit.EditCell.Y, anchor.Z), axis);
                        return true;
                    }
                    return StationCellTool.TryRayHorizontalCell(ray, anchor.Z + 1f, anchor.Z, out cell, axis);
                }
                if (IsTrussRun(tileType)) {
                    if (hit != null && hit.HasModule && hit.ModuleWins && hit.Module != null &&
                        hit.Module.Type == "roof" && string.Equals(TileOf(hit.Module), tileType, StringComparison.Ordinal)) {
                        cell = new StationCellKey(hit.Module.X, hit.Module.Y, hit.Module.Z);
                        return true;
                    }
                    float planeZ = anchor.Z + (string.Equals(tileType, "roof-canopy", StringComparison.Ordinal) ? 5f : 6f);
                    if (StationCellTool.TryRayHorizontalCell(ray, planeZ, anchor.Z, out cell, axis)) return true;
                    if (hit != null) {
                        var surfaceHit = hit.HasCell ? hit.Cell : hit.EditCell;
                        if (!surfaceHit.HasCell && hit.HasWorkPlane) surfaceHit = hit.WorkPlane;
                        if (surfaceHit.HasCell) {
                            cell = ApplyAxisTile(hit, new StationCellKey(surfaceHit.X, surfaceHit.Y, anchor.Z), axis);
                            return true;
                        }
                    }
                    return false;
                }
                if (hit != null && hit.HasModule && hit.ModuleWins && IsSlab(hit.Module)) {
                    cell = new StationCellKey(hit.Module.X, hit.Module.Y, hit.Module.Z);
                    plateSnap = hit.Module.Config.Text("plateSnap");
                    return true;
                }
                float slabZ = string.IsNullOrEmpty(removePlateSnap)
                    ? anchor.Z + 6.125f
                    : anchor.Z + (string.Equals(removePlateSnap, "upper", StringComparison.Ordinal) ? 1.875f : 1.125f);
                if (StationCellTool.TryRayHorizontalCell(ray, slabZ, anchor.Z, out cell, axis)) return true;
                if (hit != null && hit.EditCell.HasCell) {
                    cell = ApplyAxisTile(hit, new StationCellKey(hit.EditCell.X, hit.EditCell.Y, anchor.Z), axis);
                    return true;
                }
                return false;
            }
            if (tileType == "stair-block") {
                if (hit == null) return false;
                if (hit.HasModule && hit.ModuleWins && IsStairBlock(hit.Module)) {
                    cell = axis != 0 ? ApplyAxisTile(hit, new StationCellKey(hit.Module.X, hit.Module.Y, hit.Module.Z), axis)
                                     : new StationCellKey(hit.Module.X, hit.Module.Y, hit.Module.Z);
                    return true;
                }
                var floor = hit.EditCell;
                if (!floor.HasCell) return false;
                cell = ApplyAxisTile(hit, new StationCellKey(floor.X, floor.Y, floor.Z), axis);
                return true;
            }
            if (IsTrussRun(tileType)) {
                if (hit == null) return false;
                var surfaceHit = hit.HasCell ? hit.Cell : hit.EditCell;
                if (!surfaceHit.HasCell && hit.HasWorkPlane) surfaceHit = hit.WorkPlane;
                if (!surfaceHit.HasCell) return false;
                cell = ApplyAxisTile(hit, new StationCellKey(surfaceHit.X, surfaceHit.Y, StationEditSession.Level), axis);
                return true;
            }
            // A roof slab under the pointer: its own cell, which is what makes a click on the
            // plate lift or re-drop it instead of hanging a second plate beside it.
            if (hit != null && hit.HasModule && hit.ModuleWins && IsSlab(hit.Module)) {
                cell = axis != 0 ? ApplyAxisTile(hit, new StationCellKey(hit.Module.X, hit.Module.Y, hit.Module.Z), axis)
                                 : new StationCellKey(hit.Module.X, hit.Module.Y, hit.Module.Z);
                plateSnap = hit.Module.Config.Text("plateSnap");
                return true;
            }
            var surface = hit != null ? hit.EditCell : StationPlacementHit.None;
            if (!surface.HasCell) return false;
            cell = ApplyAxisTile(hit, new StationCellKey(surface.PlaceX, surface.PlaceY, surface.PlaceZ), axis);
            return true;
        }

        static bool IsSlab(StationModuleRecord module) =>
            module != null && string.Equals(module.Type, "roof", StringComparison.Ordinal) &&
            !StationRoofRules.IsVariant(module.Config.Text("variant"));

        /// <summary>The armed tile's rotation, width and plate snap.</summary>
        static void ReadSettings(out int rotation, out int roofWidth, out string plateSnap) {
            rotation = StationToolSelection.SettingInt("rotation", 0);
            roofWidth = StationRoofRules.SupportedWidth(StationToolSelection.SettingInt("roofWidth", 4));
            plateSnap = StationToolSelection.Setting("roofPlateSnap");
        }

        /// <summary>Re-aim the hover (or the held gesture) at one fresh hit on a camera ray.</summary>
        public static void AimAt(StationGameHost host, StationSceneHit hit, Ray ray, StationPointerEvent pointer) {
            if (host?.Index == null) { Reset(); return; }
            string tileType = gesture != null ? gesture.TileType : StationToolSelection.Setting("moduleType");
            if (!IsTile(tileType)) { Reset(); return; }
            bool removing = gesture != null && gesture.Remove;
            int aimAxis = gesture != null ? (removing ? gesture.Axis : StationToolSelection.BuildAxis) : StationToolSelection.BuildAxis;
            if (!TryAim(host, hit, ray, tileType, out var cell, out var snap,
                    removing, gesture != null ? (StationCellKey?)gesture.Anchor : null,
                    gesture != null ? gesture.PlateSnap : "", aimAxis)) {
                if (!removing) Miss();
                return;
            }
            if (gesture != null) {
                // A held **add** gesture follows `R`/Tab (`TileEquipmentTool` reads the live
                // `moduleRot`/`roofWidth` while `tileRot` is only fixed for a remove press), so a
                // stationary rotation turns the bays the release will lay.
                if (!gesture.Remove) {
                    gesture.Rotation = TileRotation(tileType, StationToolSelection.SettingInt("rotation", 0));
                    gesture.Axis = StationToolSelection.BuildAxis;
                    gesture.BlockHeight = StationToolSelection.SettingDouble("stairBlockHeight", 1);
                    gesture.RoofWidth = StationRoofRules.SupportedWidth(StationToolSelection.SettingInt("roofWidth", 4));
                }
                gesture.Target = cell;
                if (snap.Length > 0) gesture.PlateSnap = snap;
            }
            aim = cell;
            hasAim = true;
            Plan(host, pointer);
        }

        /// <summary>
        /// One press: arm the gesture. A roof edit commits on the **release** (`TileEquipmentTool`
        /// drags its area), so the press only records the anchor and draws the first ghost.
        /// </summary>
        public static bool Begin(StationGameHost host, StationSceneHit hit, StationPointerEvent pointer,
            Ray ray, int button, out string reason) {
            reason = null;
            if (host?.Index == null) { reason = "no-session"; return false; }
            string tileType = StationToolSelection.Setting("moduleType");
            string pickedId = "";
            StationModuleRecord pickedRoof = null;
            // A secondary press names the piece under the pointer: its own variant, turn and
            // depth are what it lifts, whatever tile the rail happens to be holding.
            if (button == 2) {
                pickedRoof = PickRoof(host.Index, hit);
                if (pickedRoof == null) { reason = "no-roof-to-remove"; return false; }
                pickedId = pickedRoof.Id;
                tileType = TileOf(pickedRoof);
            }
            if (!IsTile(tileType)) { reason = "unsupported-family"; return false; }
            StationCellKey cell;
            string snap;
            if (button == 2 && pickedRoof != null) {
                cell = new StationCellKey(pickedRoof.X, pickedRoof.Y, pickedRoof.Z);
                snap = pickedRoof.Config.Text("plateSnap");
            } else if (!TryAim(host, hit, ray, tileType, out cell, out snap)) {
                reason = "no-cell";
                return false;
            }
            ReadSettings(out var rotation, out var roofWidth, out var armedSnap);
            gesture = new Gesture {
                TileType = tileType,
                Rotation = pickedRoof != null ? pickedRoof.Rotation : TileRotation(tileType, rotation),
                Axis = button == 2 ? (pickedRoof != null ? pickedRoof.EffectiveAxisDegrees : StationToolSelection.BuildAxis) : StationToolSelection.BuildAxis,
                BlockHeight = StationToolSelection.SettingDouble("stairBlockHeight", 1),
                RoofWidth = pickedRoof != null ? Math.Max(1, pickedRoof.Depth) : roofWidth,
                Button = button,
                Remove = button == 2,
                Anchor = cell,
                Target = cell,
                PlateSnap = snap.Length > 0 ? snap : (pickedRoof != null ? pickedRoof.Config.Text("plateSnap") : armedSnap),
                PickedRoofId = pickedId,
                PressX = pointer.X,
                PressY = pointer.Y,
                PressTimeMs = pointer.TimeMs,
            };
            aim = cell;
            hasAim = true;
            Plan(host, pointer);
            return true;
        }

        public static void Publish() {
            StationEditSession.Plan = accepted.Count > 0 ? accepted[0] : (refused.Count > 0 ? refused[0] : null);
            StationEditSession.Cells = null;
        }

        /// <summary>
        /// The release: lay the batch the ghost drew, or lift the pieces it boxed, in one
        /// revision. A refusal leaves the document untouched and answers with its code.
        /// </summary>
        public static bool Finish(StationGameHost host, StationSceneHit hit, StationPointerEvent pointer,
            Ray ray, out string code, out string reason) {
            code = null;
            reason = null;
            var current = gesture;
            gesture = null;
            if (current == null) { reason = "no-gesture"; return false; }
            if (host?.Index == null) { reason = "no-session"; return false; }
            // The release's own aim decides the batch, exactly as the reference re-computes it.
            int finishAxis = current.Remove ? current.Axis : StationToolSelection.BuildAxis;
            current.Axis = finishAxis;
            if (TryAim(host, hit, ray, current.TileType, out var cell, out var snap,
                    current.Remove, current.Anchor, current.PlateSnap, finishAxis)) {
                current.Target = cell;
                if (snap.Length > 0) current.PlateSnap = snap;
            }
            var cells = Cells(current, pointer);
            if (cells.Count > StationCellPlanner.MaxDragCells) {
                reason = "over-limit";
                PlanCells(host, current, cells, pointer);
                return false;
            }
            // The release commits the **batch the ghost drew** at this aim, recomputed from the
            // release's own hit so a flushed move cannot leave the two apart.
            PlanCells(host, current, cells, pointer);
            var patch = new StationCellPatch();
            if (current.Remove) {
                var taken = new HashSet<string>(StringComparer.Ordinal);
                foreach (var plan in accepted) {
                    if (plan?.Candidate == null) continue;
                    if (!taken.Add(plan.Candidate.Id)) continue;
                    patch.RemoveModuleIds.Add(plan.Candidate.Id);
                    patch.Changed++;
                }
                if (patch.RemoveModuleIds.Count == 0) { reason = "nothing-to-do"; return false; }
            } else {
                if (accepted.Count == 0) {
                    reason = refused.Count > 0 && !string.IsNullOrEmpty(refused[0].Reason) ? refused[0].Reason : "nothing-to-do";
                    return false;
                }
                foreach (var plan in accepted) {
                    if (plan?.Candidate == null) continue;
                    patch.AddModule(plan.Candidate);
                }
            }
            if (!StationEditSession.TryApplyCells(host, patch,
                    current.TileType == "stair-block" ? (current.Remove ? "remove stair blocks" : "place stair blocks") :
                    (current.Remove ? "remove roof" : "place roof"), null, out _, out code)) {
                reason = code;
                return false;
            }
            Reset();
            return true;
        }

        public static void Cancel() => Reset();

        public static void Miss() {
            hasAim = false;
            accepted.Clear();
            refused.Clear();
            lastPlanIndex = null;
            lastPlanKey = "";
            if (gesture == null) StationEditSession.Plan = null;
        }

        // ------------------------------------------------------------------ plans

        /// <summary>Re-plan the batch for the current aim (or held gesture).</summary>
        static void Plan(StationGameHost host, StationPointerEvent pointer) {
            var current = gesture;
            if (current != null) {
                bool dragging = current.Dragging(pointer);
                string key = string.Concat(
                    current.TileType, "|", current.Remove ? "1" : "0", "|", dragging ? "1" : "0", "|",
                    current.Anchor.X, ",", current.Anchor.Y, ",", current.Anchor.Z, "|",
                    current.Target.X, ",", current.Target.Y, ",", current.Target.Z, "|",
                    current.Rotation, "|", current.Axis, "|", current.RoofWidth, "|", current.PlateSnap, "|", current.BlockHeight);
                if (ReferenceEquals(lastPlanIndex, host.Index) && string.Equals(lastPlanKey, key, StringComparison.Ordinal))
                    return;
                lastPlanIndex = host.Index;
                lastPlanKey = key;
                PlanCells(host, current, Cells(current, pointer), pointer);
                return;
            }
            lastPlanIndex = null;
            lastPlanKey = "";
            if (!hasAim) { accepted.Clear(); refused.Clear(); return; }
            var tileType = StationToolSelection.Setting("moduleType");
            ReadSettings(out var rotation, out var width, out var snap);
            var hover = new Gesture {
                TileType = tileType, Rotation = TileRotation(tileType, rotation), Axis = StationToolSelection.BuildAxis,
                RoofWidth = width, PlateSnap = snap,
                BlockHeight = StationToolSelection.SettingDouble("stairBlockHeight", 1),
                Anchor = aim, Target = aim,
            };
            PlanCells(host, hover, new List<StationCellKey> { aim }, pointer);
        }

        static void PlanCells(StationGameHost host, Gesture current, List<StationCellKey> cells,
            StationPointerEvent pointer) {
            accepted.Clear();
            refused.Clear();
            if (host?.Index == null) return;
            var roofIdx = IndexOf(host.Index);
            if (!current.Remove && current.Axis == 0 && string.Equals(current.TileType, "roof", StringComparison.Ordinal) && cells.Count > 1) {
                if (cells.Count > StationCellPlanner.MaxDragCells) {
                    int cap = StationCellPlanner.MaxDragCells;
                    for (int i = 0; i < cap; i++) {
                        var cell = cells[i];
                        var draft = new StationEditDraft {
                            Id = "roof-over-" + i,
                            Type = "roof",
                            X = cell.X,
                            Y = cell.Y,
                            Z = cell.Z,
                            Width = 1,
                            Depth = 1,
                            Rotation = StationFootprints.NormRot(current.Rotation),
                        };
                        if (!string.IsNullOrEmpty(current.PlateSnap)) draft.Set("plateSnap", current.PlateSnap);
                        refused.Add(new StationPlacementPlan {
                            Reason = "over-limit",
                            Candidate = draft,
                            CellX = cell.X,
                            CellY = cell.Y,
                            CellZ = cell.Z,
                        });
                    }
                    _ = pointer;
                    return;
                }
                StationModulePlacement.PlanThinRoofBatch(
                    host.Index,
                    cells,
                    current.Rotation,
                    current.PlateSnap,
                    cell => roofIdx != null && roofIdx.AnyRoof.ContainsKey(cell),
                    accepted,
                    refused);
                _ = pointer;
                return;
            }
            var taken = new HashSet<string>(StringComparer.Ordinal);
            var claimed = new HashSet<StationCellKey>();
            int nextSuffix = host.Index.Document.ModuleCount + 1;
            foreach (var cell in cells) {
                if (current.Remove) {
                    var piece = RoofAt(host.Index, cell, current.TileType);
                    if (piece == null || piece.EffectiveAxisDegrees != current.Axis || !taken.Add(piece.Id)) continue;
                    var removal = new StationPlacementPlan { Candidate = StationModulePlacement.DraftOf(piece) };
                    removal.CellX = piece.X; removal.CellY = piece.Y; removal.CellZ = piece.Z;
                    accepted.Add(removal);
                    continue;
                }
                // A cell that already holds a piece of this family is not a candidate: the
                // reference skips it (`pieceAt`) so a click on a plate re-aims it instead of
                // hanging a second slab in the same place.
                if (RoofAt(host.Index, cell, current.TileType) != null) continue;
                if (claimed.Contains(cell)) continue;
                var plan = Resolve(host.Index, cell, current);
                if (plan.Candidate == null) continue;
                // A truss bay is centred on its aim, so a dragged anchor list can name the same
                // footprint twice; the first wins, exactly as the reference's `pieceAt` check does.
                var footprint = FootprintOf(plan.Candidate);
                bool overlapsPlanned = false;
                foreach (var cellKey in footprint) if (claimed.Contains(cellKey)) overlapsPlanned = true;
                if (overlapsPlanned) continue;
                foreach (var cellKey in footprint) claimed.Add(cellKey);
                plan.Candidate.Id = NextTileId(host.Index, taken, plan.Candidate.Type, plan.Candidate.Id, ref nextSuffix);
                if (plan.Ok) accepted.Add(plan); else refused.Add(plan);
            }
            _ = pointer;
        }

        /// <summary>The batch's aim cells: one tile, an area, or a line of whole bays.</summary>
        static List<StationCellKey> Cells(Gesture current, StationPointerEvent pointer) {
            var cells = new List<StationCellKey> { current.Anchor };
            if (current.Dragging(pointer) == false) return cells;
            int z = current.Anchor.Z;
            int axis = current.Axis;
            var a = axis != 0 ? Metro.Sim.StationBlockAxis.AxisAddress(axis, current.Anchor.X, current.Anchor.Y, z, inverse: true)
                              : new Metro.Sim.AxisGridTile(current.Anchor.X, current.Anchor.Y, z);
            var b = axis != 0 ? Metro.Sim.StationBlockAxis.AxisAddress(axis, current.Target.X, current.Target.Y, z, inverse: true)
                              : new Metro.Sim.AxisGridTile(current.Target.X, current.Target.Y, z);
            StationCellKey ToWorld(int u, int v) {
                if (axis == 0) return new StationCellKey(u, v, z);
                var w = Metro.Sim.StationBlockAxis.AxisAddress(axis, u, v, z, inverse: false);
                return new StationCellKey(w.X, w.Y, w.Z);
            }
            if (current.TileType == "stair-block") {
                bool alongX = current.Rotation % 2 != 0;
                int start = alongX ? a.X : a.Y;
                int end = alongX ? b.X : b.Y;
                int step = Math.Sign(end - start);
                for (int n = start; n != end;) {
                    n += step;
                    cells.Add(alongX ? ToWorld(n, a.Y) : ToWorld(a.X, n));
                    if (cells.Count > StationCellPlanner.MaxDragCells) break;
                }
                return cells;
            }
            if (IsTrussRun(current.TileType)) {
                StationFootprints.RotateLocal(current.Rotation, 1, 0, out var fx, out var fy);
                bool alongX = Math.Abs(fx) > Math.Abs(fy);
                int delta = alongX ? b.X - a.X : b.Y - a.Y;
                if (current.Remove) {
                    int step = Math.Sign(delta);
                    int count = Math.Min(Math.Abs(delta), StationCellPlanner.MaxDragCells);
                    for (int k = 1; k <= count; k++) {
                        cells.Add(alongX ? ToWorld(a.X + step * k, a.Y) : ToWorld(a.X, a.Y + step * k));
                    }
                    return cells;
                }
                int n = Math.Abs(delta) / Bay;
                int sign = delta < 0 ? -1 : 1;
                for (int k = 1; k <= n; k++) {
                    cells.Add(alongX ? ToWorld(a.X + sign * k * Bay, a.Y) : ToWorld(a.X, a.Y + sign * k * Bay));
                }
                return cells;
            }
            int x0 = Math.Min(a.X, b.X), x1 = Math.Max(a.X, b.X);
            int y0 = Math.Min(a.Y, b.Y), y1 = Math.Max(a.Y, b.Y);
            int cap = StationCellPlanner.MaxDragCells + 1;
            for (int x = x0; x <= x1 && cells.Count < cap; x++) {
                for (int y = y0; y <= y1 && cells.Count < cap; y++) {
                    if (x == a.X && y == a.Y) continue;
                    cells.Add(ToWorld(x, y));
                }
            }
            return cells;
        }

        /// <summary>The one candidate one aim cell resolves to (a fresh piece, never a rewrite).</summary>
        static StationPlacementPlan Resolve(StationIndex index, StationCellKey cell, Gesture current) {
            var request = new StationPlacementRequest {
                ToolType = current.TileType,
                Rotation = current.Rotation,
                Axis = current.Axis,
                Width = current.RoofWidth,
                RoofPlateSnap = current.PlateSnap,
                BlockHeight = current.BlockHeight,
                Hit = new StationPlacementHit(cell.X, cell.Y, cell.Z, cell.X, cell.Y, cell.Z, false,
                    new StationPoint(cell.X + 0.5, cell.Y + 0.5, cell.Z + 1), cell.Z + 1, new StationPoint(0, 0, 1)),
            };
            return StationModulePlacement.Resolve(index, request);
        }

        /// <summary>The placed tile whose footprint holds this cell, of the same family.</summary>
        static StationModuleRecord RoofAt(StationIndex index, StationCellKey cell, string tileType) {
            var roofIdx = IndexOf(index);
            if (roofIdx == null) return null;
            if (tileType == "stair-block") {
                return roofIdx.StairBlocks.TryGetValue(cell, out var stair) ? stair : null;
            }
            if (string.Equals(tileType, "roof", StringComparison.Ordinal)) {
                return roofIdx.AnyRoof.TryGetValue(cell, out var any) ? any : null;
            }
            return roofIdx.ByTile.TryGetValue((tileType ?? "", cell), out var matched) ? matched : null;
        }

        /// <summary>The roof piece under the pointer, for a secondary press (`pickRoof`).</summary>
        static StationModuleRecord PickRoof(StationIndex index, StationSceneHit hit) {
            if (index == null || hit == null || !hit.HasModule || !hit.ModuleWins) return null;
            if (hit.Module.Type == "roof" || IsStairBlock(hit.Module)) return hit.Module;
            return null;
        }

        /// <summary>The palette id a placed roof piece belongs to (`roof` or `roof-<variant>`).</summary>
        static string TileOf(StationModuleRecord module) {
            if (module == null) return "";
            if (IsStairBlock(module)) return "stair-block";
            return StationRoofRules.TileId(module.Config.Text("variant"));
        }

        /// <summary>Every plan cell a candidate's own footprint covers.</summary>
        static List<StationCellKey> FootprintOf(StationEditDraft draft) {
            var cells = new List<StationCellKey>();
            if (draft == null) return cells;
            if (draft.Type == "stair" && draft.Bool("block")) {
                cells.Add(new StationCellKey(draft.X, draft.Y, draft.Z));
                return cells;
            }
            foreach (var point in StationFootprints.TrackCells(StationModulePlacement.ToRecord(draft))) {
                cells.Add(new StationCellKey((int)Math.Round(point.X), (int)Math.Round(point.Y),
                    (int)Math.Round(point.Z)));
            }
            return cells;
        }

        /// <summary>A free `roof-N` id, unique across the batch as well as the document.</summary>
        static bool IsStairBlock(StationModuleRecord module) =>
            module != null && module.Type == "stair" && module.Config.Bool("block");

        static int TileRotation(string type, int rotation) =>
            type == "stair-block" ? StationFootprints.NormRot(1 - rotation) : rotation;

        static string NextTileId(StationIndex index, HashSet<string> taken, string type, string fallback, ref int nextSuffix) {
            if (!string.IsNullOrEmpty(fallback) && !taken.Contains(fallback) && index.GetModule(fallback) == null) {
                taken.Add(fallback);
                return fallback;
            }
            while (index.GetModule(type + "-" + nextSuffix) != null || taken.Contains(type + "-" + nextSuffix)) nextSuffix++;
            var id = type + "-" + nextSuffix++;
            taken.Add(id);
            return id;
        }
    }
}

using System;
using System.Collections.Generic;
using Metro.Build;
using Metro.View;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace Metro.App {
    /// <summary>
    /// What one cell-tool gesture showed: the ghost's accepted and refused cells, the ring a
    /// floor patch would raise, the placed pieces a delete would take, and the footprint
    /// badge. It is a **preview** value: the document, the revision and the undo stack are
    /// untouched by everything here.
    /// </summary>
    public sealed class StationCellPreview {
        public StationCellCheck Check = new StationCellCheck();
        internal StationCellPatch Patch;
        /// <summary>Solid cells the resulting patch would erase, including generated courses.</summary>
        public readonly List<StationCellKey> RemovedCells = new List<StationCellKey>();
        /// <summary>Generated courses the resulting patch would add.</summary>
        public readonly List<StationCellKey> AutoWalls = new List<StationCellKey>();
        /// <summary>Placed pieces a delete gesture would remove, in pending order.</summary>
        public readonly List<string> ModuleIds = new List<string>();
        /// <summary>When a delete target trims one outer lift extension instead of deleting the whole shaft.</summary>
        public string LiftTrimModuleId = "";
        public StationLiftTrimEnd LiftTrimEnd;
        public StationEditDraft LiftTrimDraft;
        /// <summary>`add`, `floor`, `ceiling`, `cut`, `erase`, `wall` or `delete`.</summary>
        public string Kind = "";
        /// <summary>A stable code for a whole-gesture refusal (`over-limit`).</summary>
        public string Notice = "";
        public bool OverLimit;
        /// <summary>The cut shape the ghost draws (`Full` for whole blocks).</summary>
        public StationCellShape Shape = StationCellShape.Full;
        /// <summary>The footprint badge, in metres (1 cell = 1 m).</summary>
        public int Length = 1, Width = 1;
        /// <summary>The cell the pointer ring marks.</summary>
        public StationCellKey Cursor;
        /// <summary>For a <c>run</c> preview, the resolved module/fence run plan drawn as 3D ghosts.</summary>
        public StationModuleRunPlan RunPlan;
        /// <summary>For a <c>run</c> preview, the floor block whose top carries the flat cursor ring.</summary>
        public StationCellKey CursorFloor;
        /// <summary>The flat floor cursor ring should draw (false on wall/ceiling runs).</summary>
        public bool ShowCursor = true;
        /// <summary>Session build orientation active for this preview (0..89 deg).</summary>
        public int BuildAxis;
        /// <summary>Shaped polygon tiles produced by multi-angle joins, manual walls, or partial island erase.</summary>
        public readonly List<StationCellPlanDraft> ShapedTiles = new List<StationCellPlanDraft>();
        /// <summary>Existing scene cells replaced/dissolved during preview (portal masking).</summary>
        public readonly HashSet<StationCellKey> HiddenCells = new HashSet<StationCellKey>();
        /// <summary>True when cursor ring should match thin/plan cell geometry (erase/delete).</summary>
        public bool MatchCursorShape;
        /// <summary>Explicit partial-island polygon for cursor ring during split-wall erase.</summary>
        public StationCellPlanDraft CursorShape;

        public bool HasPlan => Kind.Length > 0;
        public bool Valid => HasPlan && !OverLimit && Check.Blocked.Count == 0;

        public JObject ToJson() {
            if (!HasPlan) return null;
            var json = new JObject {
                ["kind"] = Kind,
                ["ok"] = Valid,
                ["notice"] = Notice ?? "",
                ["measure"] = new JObject { ["length"] = Length, ["width"] = Width },
                ["cursor"] = new JArray(Cursor.X, Cursor.Y, Cursor.Z),
                ["accepted"] = Cells(Check.Accepted),
                ["blocked"] = Cells(Check.Blocked),
                ["ignored"] = Cells(Check.Ignored),
                ["autoWalls"] = Cells(AutoWalls),
                ["removedCells"] = Cells(RemovedCells),
                ["reason"] = Check.Reason ?? "",
            };
            if (!Check.Shape.IsFull) json["shape"] = Check.Shape.ToString();
            if (Check.ColliderIds.Count > 0) json["blockedBy"] = new JArray(Check.ColliderIds);
            if (ModuleIds.Count > 0) json["modules"] = new JArray(ModuleIds);
            if (LiftTrimEnd != StationLiftTrimEnd.None) {
                json["liftExtension"] = LiftTrimEnd == StationLiftTrimEnd.Bottom ? "bottom" : "top";
            }
            return json;
        }

        static JArray Cells(IReadOnlyList<StationCellKey> cells) {
            var array = new JArray();
            foreach (var cell in cells) array.Add(new JArray(cell.X, cell.Y, cell.Z));
            return array;
        }
    }

    /// <summary>Which canvas tool armed one press.</summary>
    public enum StationCellGestureKind { Block = 0, Wall = 1, Delete = 2, ModuleRun = 3 }

    /// <summary>
    /// One press's gesture: its owner, mode, anchor, plane and the press that armed it. It is
    /// the value plan 27 §2 asks the router to record at the press so a release is never
    /// dispatched to whatever tool happens to be active when it arrives.
    /// </summary>
    public sealed class StationCellGesture {
        public StationCellGestureKind Kind;
        public string Tool = "";
        public int Button;
        public bool Remove;
        public bool Ceiling;
        public bool AutoWalls;
        public StationCellShape Shape = StationCellShape.Full;
        public StationCellKey Anchor;
        public StationCellKey Target;
        /// <summary>The piece a delete press took, or empty.</summary>
        public string ModuleId = "";
        /// <summary>
        /// What the delete press chose: a **module sweep** (the press took a drawn piece) or a
        /// **block rectangle** (the press landed on a block). It is fixed at the press — an
        /// unrelated hit during the drag can never switch the mode, and a block press can never
        /// start collecting pieces (`DeleteTool`'s press mode, plan 30 §2).
        /// </summary>
        public bool Sweep;
        /// <summary>The pressed piece's storey: a sweep never crosses to a ghosted level.</summary>
        public int SweepZ;
        public string SweepFamily = "";
        public readonly List<string> ModuleIds = new List<string>();
        /// <summary>For a delete press aimed at an outer lift extension, trims only that interval on release.</summary>
        public StationLiftTrimEnd LiftTrimEnd;
        /// <summary>
        /// The pressed run's own template for a 删除 **line erase** (a 盲道 path, a 围栏 run,
        /// a 场地分隔) or a dragged equipment run (`BeginModuleRun`).
        /// </summary>
        public StationPlacementRequest Run;
        /// <summary>For a non-dragged single click on a draggable equipment palette, the exact hover/click plan.</summary>
        public StationPlacementPlan SingleClickPlan;
        /// <summary>True when <see cref="PressCell"/> tracks the raw hit cell for wall/ceiling line translation.</summary>
        public bool HasPressCell;
        public StationCellKey PressCell;
        /// <summary>True when a right-drag equipment remove sweeps all <see cref="StationModuleRuns.IsLineDeletable"/> pieces.</summary>
        public bool GenericLineRemove;
        /// <summary>The specific line-deletable module pointed at when the right-drag began.</summary>
        public string LineRemoveId = "";
        /// <summary>Whether the flat floor cursor ring should draw during this run gesture.</summary>
        public bool ShowCursor = true;
        /// <summary>Last tool `rotation` setting observed during this run gesture (for live R steps).</summary>
        public int LastSettingsRotation;
        /// <summary>Last effective rotation applied to the dragged run (after auto-alignment or R override).</summary>
        public int LastEffectiveRotation;
        /// <summary>True once the player pressed R during a directional drag to override auto-alignment.</summary>
        public bool HasManualRotation;
        /// <summary>Manual 90° rotation chosen via R during a directional drag.</summary>
        public int ManualRotation;
        /// <summary>The previous aim in canvas pixels, for the sampled screen path (plan 30 §2).</summary>
        public float LastAimX, LastAimY;
        public bool HasLastAim;
        public float PressX, PressY;
        public double PressTimeMs;
        public bool Shift;
        public bool Dragging;
        /// <summary>
        /// Set when 删除 (B) starts on a vertical face (E/W/N/S) of a block/wall,
        /// locking the drag rectangle to that vertical section plane instead of `Z = Anchor.Z`.
        /// </summary>
        public bool HasVerticalFace;
        public StationFace VerticalFace;
        public float VerticalPlane;
        public int Revision;
        public int ToolGeneration;
        public int SettingsGeneration;
        public int BuildAxis;
        public int EraseAxis;
        public bool HasErasePoint;
        public StationPoint ErasePoint;

        internal StationCellPreview PlannedCells;
        internal StationCellEditWorld PlannedWorld;
        internal StationCellKey PlannedTarget;
        internal bool PlannedDragging, PlannedShift;
        internal int PlannedSettingsGeneration;
        internal int PlannedBuildAxis;

        public bool IsCut => !Shape.IsFull;
        public bool HasModules => ModuleIds.Count > 0;
    }

    /// <summary>
    /// The shared canvas cell tools (plan 27 §3/§4). One port of
    /// `game/src/app/tools/{BlockTool,WallTool,DeleteTool}.ts` on top of the pure
    /// <see cref="StationCellPlanner"/>:
    ///
    /// * **方块** — a press arms add (primary) or dig (secondary); a deliberate drag grows a
    ///   rectangle, a Shift line, a 半墙/薄墙角/三角 course line, a 吊顶 run or a walled floor
    ///   patch whose ring the planner judges too;
    /// * **墙** — the press snaps its column to the cell facing open space (`wallSnap`), a
    ///   drag lays a straight storey-high run, and the secondary button lifts each column's
    ///   storey while keeping its floor;
    /// * **删除** — a press on a drawn piece takes that piece (and every same-family piece the
    ///   drag crosses, in one commit), a press on a block digs a rectangle.
    ///
    /// Hover, drag and release all read one <see cref="StationCellCheck"/>, so a cell the
    /// ghost drew blue can never be refused at the click.
    /// </summary>
    public static class StationCellTool {
        static StationCellEditWorld world;
        static Metro.Persistence.StationReadResult worldRead;
        static int worldRevision = int.MinValue;
        static string worldSource = "";
        static StationCellGesture gesture;
        static StationCellPreview preview = new StationCellPreview();
        static bool hasHover;
        static StationCellKey hoverCell;
        static int hoverLevel;
        static int hoverRevision = int.MinValue;

        /// <summary>The last aimed gesture (null when the pointer is not aiming a cell tool).</summary>
        public static StationCellGesture Gesture => gesture;
        public static StationCellPreview Preview => preview;
        public static bool HasHover => hasHover;

        /// <summary>A press is in flight for a cell tool.</summary>
        public static bool HasGesture => gesture != null;

        public static void Reset() {
            world = null;
            worldRead = null;
            worldRevision = int.MinValue;
            worldSource = "";
            gesture = null;
            preview = new StationCellPreview();
            hasHover = false;
            hoverCell = default;
            hoverLevel = 0;
            hoverRevision = int.MinValue;
        }

        /// <summary>
        /// The cell tools' own world for one committed document. Advances incrementally across
        /// local commits and undo/redo; rebuilds on station switch or full-read fallback.
        /// </summary>
        public static StationCellEditWorld World(StationGameHost host) {
            if (host == null || host.Index == null) return null;
            var currentRead = host.Coordinator?.CommittedRead;
            if (world?.Index == host.Index && worldRevision == host.CurrentRevision &&
                string.Equals(worldSource, host.CurrentSourceId, StringComparison.Ordinal)) return world;
            if (world != null && currentRead != null && worldRead != null &&
                string.Equals(worldSource, host.CurrentSourceId, StringComparison.Ordinal)) {
                var chain = new List<Metro.Persistence.StationReadResult>(4);
                var cursor = currentRead;
                int guard = 0;
                while (cursor != null && !ReferenceEquals(cursor, worldRead) && cursor.LocalDelta != null && guard++ < 32) {
                    chain.Add(cursor);
                    cursor = cursor.LocalParent;
                }
                if (cursor != null && ReferenceEquals(cursor, worldRead) && chain.Count > 0) {
                    for (int i = chain.Count - 1; i >= 0; i--) {
                        var step = chain[i];
                        world = world.ApplyLocalDelta(step.Index, step.LocalDelta);
                    }
                } else {
                    world = StationCellEditWorld.Build(host.Index, new StationCellReservations(host.Index));
                }
            } else {
                world = StationCellEditWorld.Build(host.Index, new StationCellReservations(host.Index));
            }
            worldRead = currentRead;
            worldRevision = host.CurrentRevision;
            worldSource = host.CurrentSourceId ?? "";
            return world;
        }

        /// <summary>Drop the cached world after a station switch.</summary>
        public static void ForgetWorld() {
            world = null;
            worldRead = null;
            worldRevision = int.MinValue;
        }

        /// <summary>Pre-build the cell edit world on station open so the first hover never hitches.</summary>
        public static void WarmUp(StationGameHost host) {
            if (host != null && host.Index != null) World(host);
        }

        // ------------------------------------------------------------------- press

        /// <summary>Arm a same-family module sweep starting on empty ground (e.g. right-dragging near parked cars).</summary>
        public static bool BeginEmptySweep(StationGameHost host, StationSceneHit hit, int button,
            StationPointerEvent pointer, string sweepFamily, out string reason) {
            reason = null;
            var worldRef = World(host);
            if (worldRef == null) { reason = "no-session"; return false; }
            if (hit == null || !hit.HasCell || string.IsNullOrEmpty(sweepFamily)) { reason = "no-cell"; return false; }
            var anchor = new StationCellKey(hit.Cell.X, hit.Cell.Y, hit.Cell.Z);
            gesture = new StationCellGesture {
                Kind = StationCellGestureKind.Delete,
                Tool = "delete",
                Button = button,
                Remove = true,
                Anchor = anchor,
                Target = anchor,
                Sweep = true,
                SweepZ = anchor.Z,
                SweepFamily = sweepFamily,
                EraseAxis = 0,
                PressX = pointer.X,
                PressY = pointer.Y,
                PressTimeMs = pointer.TimeMs,
                Shift = (pointer.Modifiers & StationPointerModifiers.Shift) != 0,
                Revision = host.CurrentRevision,
                ToolGeneration = StationToolSelection.Generation,
            };
            Aim(host, hit, pointer, true);
            return true;
        }

        /// <summary>
        /// Arm a cell gesture from one press. Returns false when the press names no surface
        /// the tool can act on (the reference then does nothing rather than inventing a
        /// target).
        /// </summary>
        public static bool Begin(StationGameHost host, StationSceneHit hit, string tool, int button,
            StationPointerEvent pointer, out string reason) {
            reason = null;
            var worldRef = World(host);
            if (worldRef == null) { reason = "no-session"; return false; }
            bool remove = button == 2;
            var settings = StationCellToolSettings.Read();
            if (string.Equals(tool, "delete", StringComparison.Ordinal)) {
                // 删除 is button-agnostic: a drawn piece under the pointer is the pending
                // delete; otherwise the block under it is dug like the brush's erase.
                var targetModule = hit.EquipmentModule(worldRef.Index);
                bool deleteModule = targetModule != null && !StationRailPlanner.IsBarePlatformEdge(targetModule);
                if (!hit.HasCell && !deleteModule) { reason = "no-cell"; return false; }
                var deleteGesture = new StationCellGesture {
                    Kind = StationCellGestureKind.Delete,
                    Tool = tool,
                    Button = button,
                    Remove = true,
                    Anchor = deleteModule
                        ? new StationCellKey(targetModule.X, targetModule.Y, targetModule.Z)
                        : new StationCellKey(hit.Cell.X, hit.Cell.Y, hit.Cell.Z),
                    PressX = pointer.X,
                    PressY = pointer.Y,
                    PressTimeMs = pointer.TimeMs,
                    Shift = (pointer.Modifiers & StationPointerModifiers.Shift) != 0,
                    Revision = host.CurrentRevision,
                    ToolGeneration = StationToolSelection.Generation,
                };
                deleteGesture.Target = deleteGesture.Anchor;
                if (deleteModule) {
                    // A press on a drawn piece freezes **module sweep** here: the family is the
                    // normalized one the piece belongs to, the storey is the piece's own, and
                    // the ids the drag collects are the only thing the release removes. The
                    // drag itself can never switch into a module delete or out of the sweep
                    // because it crosses something else (plan 30 §2).
                    deleteGesture.Sweep = true;
                    deleteGesture.SweepZ = targetModule.Z;
                    deleteGesture.ModuleId = targetModule.Id;
                    deleteGesture.SweepFamily = StationSweep.FamilyOf(targetModule) ?? "";
                    deleteGesture.EraseAxis = targetModule.EffectiveAxisDegrees;
                    deleteGesture.ModuleIds.Add(targetModule.Id);
                    if (string.Equals(targetModule.Type, "lift", StringComparison.Ordinal)) {
                        deleteGesture.LiftTrimEnd = StationLiftRules.ExtensionAtPoint(targetModule, hit.ModulePoint.Z);
                    }
                } else {
                    // A press on a block is a **rectangle dig** for the whole gesture: it never
                    // collects a module the pointer happens to cross on the way.
                    deleteGesture.Sweep = false;
                    deleteGesture.ModuleIds.Clear();
                    deleteGesture.EraseAxis = StationEditFrame.RemovalAxis(worldRef.Index, deleteGesture.Anchor);
                    if (hit.HasCell) {
                        deleteGesture.HasErasePoint = true;
                        deleteGesture.ErasePoint = hit.Cell.Point;
                    }
                    if (hit.HasCell && hit.Cell.Solid) {
                        var face = hit.CellSlope
                            ? StationPaintTool.DominantFace(hit.CellNormal)
                            : hit.CellFace;
                        if (face == StationFace.E || face == StationFace.W ||
                            face == StationFace.N || face == StationFace.S) {
                            deleteGesture.HasVerticalFace = true;
                            deleteGesture.VerticalFace = face;
                            if (face == StationFace.E || face == StationFace.W) {
                                double px = hit.Cell.Point.X;
                                deleteGesture.VerticalPlane = px >= hit.Cell.X - 0.05 && px <= hit.Cell.X + 1.05
                                    ? (float)px
                                    : (face == StationFace.E ? hit.Cell.X + 1f : hit.Cell.X);
                            } else {
                                double py = hit.Cell.Point.Y;
                                deleteGesture.VerticalPlane = py >= hit.Cell.Y - 0.05 && py <= hit.Cell.Y + 1.05
                                    ? (float)py
                                    : (face == StationFace.N ? hit.Cell.Y + 1f : hit.Cell.Y);
                            }
                        }
                    }
                }
                gesture = deleteGesture;
                Aim(host, hit, pointer, true);
                return true;
            }
            int buildAxis = StationToolSelection.BuildAxis;
            if (string.Equals(tool, "wall", StringComparison.Ordinal)) {
                var aim = WallTarget(worldRef, hit, remove, !remove, buildAxis, settings.WallSnapCycle);
                if (!aim.HasValue) { reason = "no-cell"; return false; }
                var anchor = aim.Value;
                gesture = new StationCellGesture {
                    Kind = StationCellGestureKind.Wall,
                    Tool = tool,
                    Button = button,
                    Remove = remove,
                    Anchor = anchor,
                    Target = anchor,
                    Shape = remove ? StationCellShape.Full : settings.Shape,
                    BuildAxis = buildAxis,
                    EraseAxis = remove ? StationEditFrame.RemovalAxis(worldRef.Index, anchor) : buildAxis,
                    HasErasePoint = remove && hit != null && hit.HasCell,
                    ErasePoint = remove && hit != null && hit.HasCell ? hit.Cell.Point : default,
                    PressX = pointer.X,
                    PressY = pointer.Y,
                    PressTimeMs = pointer.TimeMs,
                    Shift = (pointer.Modifiers & StationPointerModifiers.Shift) != 0,
                    Revision = host.CurrentRevision,
                    ToolGeneration = StationToolSelection.Generation,
                };
                Aim(host, hit, pointer, true);
                return true;
            }
            var cellAnchor = remove
                ? AnchorFor(hit, true, false)
                : BlockTarget(worldRef, hit, true, buildAxis);
            if (!cellAnchor.HasValue) { reason = "no-cell"; return false; }
            if (string.Equals(tool, "module", StringComparison.Ordinal) &&
                StationModuleRuns.SupportsDragPlacement(StationToolSelection.Setting("moduleType"))) {
                // Backward-compatible entry point for direct callers/tests: builds a run gesture
                // from the active palette settings without requiring a prebuilt template.
                var paletteId = StationToolSelection.Setting("moduleType");
                bool genericRemove = remove && !StationModuleRuns.IsVariantMatchedRun(paletteId);
                var runModule = hit?.EquipmentModule(worldRef.Index);
                string lineRemoveId = genericRemove && runModule != null &&
                    StationModuleRuns.IsLineDeletable(runModule) ? runModule.Id : "";
                var anchor = remove && runModule != null
                    ? new StationCellKey(runModule.X, runModule.Y, runModule.Z)
                    : cellAnchor.Value;
                gesture = new StationCellGesture {
                    Kind = StationCellGestureKind.ModuleRun,
                    Tool = tool,
                    Button = button,
                    Remove = remove,
                    GenericLineRemove = genericRemove,
                    LineRemoveId = lineRemoveId,
                    ShowCursor = !remove && !StationModuleFamilies.IsWallPalette(paletteId) &&
                        !StationCeilingAim.IsCeilingPiece(paletteId),
                    Anchor = anchor,
                    Target = anchor,
                    BuildAxis = buildAxis,
                    EraseAxis = remove ? (runModule != null ? runModule.EffectiveAxisDegrees : buildAxis) : buildAxis,
                    PressX = pointer.X,
                    PressY = pointer.Y,
                    PressTimeMs = pointer.TimeMs,
                    Shift = (pointer.Modifiers & StationPointerModifiers.Shift) != 0,
                    Revision = host.CurrentRevision,
                    ToolGeneration = StationToolSelection.Generation,
                    SettingsGeneration = StationToolSelection.SettingsGeneration,
                    LastSettingsRotation = StationToolSelection.SettingInt("rotation", 0),
                    LastEffectiveRotation = StationToolSelection.SettingInt("rotation", 0),
                };
                Aim(host, hit, pointer, true);
                return true;
            }
            var shape = remove || settings.SuspendedCeiling ? StationCellShape.Full : settings.Shape;
            gesture = new StationCellGesture {
                Kind = StationCellGestureKind.Block,
                Tool = tool ?? "",
                Button = button,
                Remove = remove,
                Ceiling = !remove && settings.SuspendedCeiling,
                AutoWalls = !remove && !settings.SuspendedCeiling && settings.AutoWalls,
                Shape = shape,
                Anchor = cellAnchor.Value,
                Target = cellAnchor.Value,
                BuildAxis = buildAxis,
                EraseAxis = remove ? StationEditFrame.RemovalAxis(worldRef.Index, cellAnchor.Value) : buildAxis,
                HasErasePoint = remove && hit != null && hit.HasCell,
                ErasePoint = remove && hit != null && hit.HasCell ? hit.Cell.Point : default,
                PressX = pointer.X,
                PressY = pointer.Y,
                PressTimeMs = pointer.TimeMs,
                Shift = (pointer.Modifiers & StationPointerModifiers.Shift) != 0,
                Revision = host.CurrentRevision,
                ToolGeneration = StationToolSelection.Generation,
            };
            Aim(host, hit, pointer, true);
            return true;
        }

        /// <summary>
        /// Arm a dragged equipment/decor line placement or line removal (`EquipmentTool.beginLineAdd`
        /// / `beginLineRemove`). Preserves the exact single-click <paramref name="singleClickPlan"/>
        /// until the press becomes a deliberate drag, captures wall-face course metadata for wall
        /// mounts, and translates floor/wall drag targets via `lineTargetFrom`.
        /// </summary>
        public static bool BeginModuleRun(StationGameHost host, StationSceneHit hit, StationPointerEvent pointer,
            int button, StationPlacementRequest template, StationPlacementPlan singleClickPlan, out string reason) {
            reason = null;
            var worldRef = World(host);
            if (worldRef == null) { reason = "no-session"; return false; }
            bool remove = button == 2;
            string paletteId = template != null && !string.IsNullOrEmpty(template.ToolType)
                ? template.ToolType
                : StationToolSelection.Setting("moduleType");
            if (remove) {
                bool variantMatched = StationModuleRuns.IsVariantMatchedRun(paletteId);
                if (!variantMatched) {
                    return BeginGenericLineRemove(host, hit, pointer, "module", out reason);
                }
                var rawHit = CellOf(hit, false);
                var pointed = hit?.EquipmentModule(worldRef.Index);
                StationCellKey eraseAnchor;
                StationCellKey pressCell;
                StationPlacementRequest eraseTemplate = null;
                if (pointed != null) {
                    ResolveLineRemoveAnchor(pointed, rawHit, out eraseAnchor, out pressCell);
                    // Match Delete tool (B): lock the erase run to the clicked fence/tactile/divider's
                    // own variant (with zero gap) so right-dragging across another fence style works.
                    eraseTemplate = RunTemplateFor(pointed, out _);
                } else {
                    var fallback = AnchorFor(hit, true, false);
                    if (!fallback.HasValue) { reason = "no-cell"; return false; }
                    eraseAnchor = fallback.Value;
                    pressCell = rawHit.HasValue ? new StationCellKey(rawHit.Value.X, rawHit.Value.Y, rawHit.Value.Z) : eraseAnchor;
                }
                int eraseAxis = pointed != null ? pointed.EffectiveAxisDegrees : StationToolSelection.BuildAxis;
                if (eraseTemplate == null) {
                    eraseTemplate = RunTemplate();
                    eraseTemplate.LineSpacing = 0;
                    eraseTemplate.Axis = eraseAxis;
                }
                gesture = new StationCellGesture {
                    Kind = StationCellGestureKind.ModuleRun,
                    Tool = "module",
                    Button = button,
                    Remove = true,
                    GenericLineRemove = false,
                    ShowCursor = false,
                    Anchor = eraseAnchor,
                    Target = eraseAnchor,
                    HasPressCell = rawHit.HasValue,
                    PressCell = pressCell,
                    Run = eraseTemplate,
                    EraseAxis = eraseAxis,
                    PressX = pointer.X,
                    PressY = pointer.Y,
                    PressTimeMs = pointer.TimeMs,
                    Shift = (pointer.Modifiers & StationPointerModifiers.Shift) != 0,
                    Revision = host.CurrentRevision,
                    ToolGeneration = StationToolSelection.Generation,
                    SettingsGeneration = StationToolSelection.SettingsGeneration,
                    LastSettingsRotation = StationToolSelection.SettingInt("rotation", 0),
                    LastEffectiveRotation = StationToolSelection.SettingInt("rotation", 0),
                };
                Aim(host, hit, pointer, true);
                return true;
            }

            if (template == null || !template.Hit.HasCell) { reason = "no-cell"; return false; }
            int runBuildAxis = StationToolSelection.BuildAxis;
            bool wall = StationModuleFamilies.IsWallPalette(paletteId) ||
                (StationModuleFamilies.IsDualSurfacePalette(paletteId) && template.Hit.Solid && StationWallAim.IsSide(template.Hit));
            bool ceiling = StationCeilingAim.IsCeilingPiece(paletteId);
            if (!wall && !StationModuleFamilies.IsWallPalette(paletteId)) template.Axis = runBuildAxis;
            var aim = StationModulePlacement.AimCell(host.Index, template);
            int ax = (int)Math.Round(aim.X), ay = (int)Math.Round(aim.Y), az = (int)Math.Round(aim.Z);
            // When pressing on a lower floor-standing 玻璃幕墙 to drag out a stacked upper row,
            // lock the run's rotation and align the anchor with the snapped first panel.
            bool hasStackPressCell = false;
            StationCellKey stackPressCell = default;
            if (string.Equals(paletteId, "curtain-wall", StringComparison.Ordinal) &&
                singleClickPlan?.Candidate != null &&
                !string.IsNullOrEmpty(template.TargetModuleId) &&
                host.Index.TryGetModule(template.TargetModuleId, out var stackHost) &&
                StationFootprints.IsCurtainStackHost(stackHost)) {
                var snapped = singleClickPlan.Candidate;
                template.Rotation = StationFootprints.NormRot(snapped.Rotation);
                template.Axis = snapped.Axis;
                template.ModuleAlign = Metro.Sim.StationModuleAlign.EffectiveAlign(
                    snapped.Type, snapped.Text("variant"), snapped.Text("mount"), snapped.Text("style"),
                    snapped.Config.ContainsKey("curtainHeight"), snapped.Text("align"));
                template.LockStackRotation = true;
                int pw = Math.Max(1, snapped.Width > 0 ? snapped.Width : template.Width);
                StationFootprints.RotateLocal(snapped.Rotation, (pw - 1) / 2, 0, out var ox, out var oy);
                if (snapped.Axis != 0) {
                    Metro.Sim.StationBlockAxis.AxisStep(snapped.X, snapped.Y, snapped.Z, snapped.Axis,
                        (int)Math.Round(ox), (int)Math.Round(oy), out ax, out ay);
                } else {
                    ax = snapped.X + (int)Math.Round(ox);
                    ay = snapped.Y + (int)Math.Round(oy);
                }
                az = snapped.Z;
                StationFootprints.CurtainStackCell(stackHost, template.ModulePoint, out int scx, out int scy);
                stackPressCell = new StationCellKey(scx, scy, az);
                hasStackPressCell = true;
            }
            // Capture wall course, backing normal, and local face point when pressing directly on a wall face.
            if (wall && (template.Hit.X != template.Hit.PlaceX || template.Hit.Y != template.Hit.PlaceY)) {
                template.HasWallLine = true;
                template.Axis = 0;
                template.WallCourse = template.Hit.Z;
                template.WallNormalX = template.Hit.X - template.Hit.PlaceX;
                template.WallNormalY = template.Hit.Y - template.Hit.PlaceY;
                template.HasWallLocalPoint = true;
                template.WallLocalX = template.Hit.Point.X - template.Hit.X;
                template.WallLocalY = template.Hit.Point.Y - template.Hit.Y;
                template.WallLocalZ = template.Hit.Point.Z - template.Hit.Z;
                if (singleClickPlan?.Candidate != null) {
                    template.Rotation = StationFootprints.NormRot(singleClickPlan.Candidate.Rotation);
                }
            }
            var addAnchor = new StationCellKey(ax, ay, az + 1);
            if (runBuildAxis != 0 && !wall && !hasStackPressCell && !StationModuleFamilies.IsWallPalette(paletteId)) {
                var tiled = Metro.Sim.StationBlockAxis.AxisTile(runBuildAxis, template.Hit.Point.X, template.Hit.Point.Y, addAnchor.Z);
                addAnchor = new StationCellKey(tiled.X, tiled.Y, tiled.Z);
            }
            var rawPress = hasStackPressCell ? (StationPlacementHit?)null : CellOf(hit, !remove && WantsWorkPlane("module"));
            var pressHit = hasStackPressCell
                ? stackPressCell
                : rawPress.HasValue
                    ? new StationCellKey(rawPress.Value.X, rawPress.Value.Y, rawPress.Value.Z)
                    : new StationCellKey(template.Hit.X, template.Hit.Y, template.Hit.Z);
            gesture = new StationCellGesture {
                Kind = StationCellGestureKind.ModuleRun,
                Tool = "module",
                Button = button,
                Remove = false,
                Run = template,
                SingleClickPlan = singleClickPlan,
                ShowCursor = !wall && !ceiling,
                Anchor = addAnchor,
                Target = addAnchor,
                BuildAxis = template.Axis,
                HasPressCell = true,
                PressCell = pressHit,
                PressX = pointer.X,
                PressY = pointer.Y,
                PressTimeMs = pointer.TimeMs,
                Shift = (pointer.Modifiers & StationPointerModifiers.Shift) != 0,
                Revision = host.CurrentRevision,
                ToolGeneration = StationToolSelection.Generation,
                SettingsGeneration = StationToolSelection.SettingsGeneration,
                LastSettingsRotation = StationToolSelection.SettingInt("rotation", template.Rotation),
                LastEffectiveRotation = template.Rotation,
            };
            Aim(host, hit, pointer, true);
            return true;
        }

        /// <summary>
        /// Shared generic right-drag / Delete-tool line removal for loose equipment and decor
        /// (<see cref="StationModuleRuns.PlanGenericRemove"/>). Reused by both Equipment tool
        /// right-click/drag and Delete tool (B) so both commit the exact same line deletion.
        /// </summary>
        public static bool BeginGenericLineRemove(StationGameHost host, StationSceneHit hit, StationPointerEvent pointer,
            string tool, out string reason) {
            reason = null;
            var worldRef = World(host);
            if (worldRef == null) { reason = "no-session"; return false; }
            var rawHit = CellOf(hit, false);
            var pointed = hit?.EquipmentModule(worldRef.Index);
            if (!ResolveLineRemoveAnchor(pointed, rawHit, out var anchor, out var pressCell)) {
                reason = "no-cell";
                return false;
            }
            gesture = new StationCellGesture {
                Kind = StationCellGestureKind.ModuleRun,
                Tool = string.IsNullOrEmpty(tool) ? "module" : tool,
                Button = pointer.Button,
                Remove = true,
                GenericLineRemove = true,
                LineRemoveId = pointed != null && StationModuleRuns.IsLineDeletable(pointed) ? pointed.Id : "",
                EraseAxis = pointed != null ? pointed.EffectiveAxisDegrees : StationToolSelection.BuildAxis,
                ShowCursor = false,
                Anchor = anchor,
                Target = anchor,
                HasPressCell = true,
                PressCell = pressCell,
                PressX = pointer.X,
                PressY = pointer.Y,
                PressTimeMs = pointer.TimeMs,
                Shift = (pointer.Modifiers & StationPointerModifiers.Shift) != 0,
                Revision = host.CurrentRevision,
                ToolGeneration = StationToolSelection.Generation,
                SettingsGeneration = StationToolSelection.SettingsGeneration,
            };
            Aim(host, hit, pointer, true);
            return true;
        }

        static bool ResolveLineRemoveAnchor(StationModuleRecord pointed, StationPlacementHit? rawHit,
            out StationCellKey anchor, out StationCellKey pressCell) {
            anchor = default;
            pressCell = default;
            if (pointed != null) {
                if (rawHit.HasValue && StationModuleRuns.CoversCell(pointed, rawHit.Value.X, rawHit.Value.Y)) {
                    anchor = new StationCellKey(rawHit.Value.X, rawHit.Value.Y, pointed.Z);
                    pressCell = new StationCellKey(rawHit.Value.X, rawHit.Value.Y, rawHit.Value.Z);
                } else {
                    anchor = new StationCellKey(pointed.X, pointed.Y, pointed.Z);
                    pressCell = rawHit.HasValue
                        ? new StationCellKey(rawHit.Value.X, rawHit.Value.Y, rawHit.Value.Z)
                        : anchor;
                }
                return true;
            }
            if (rawHit.HasValue) {
                anchor = new StationCellKey(rawHit.Value.X, rawHit.Value.Y, rawHit.Value.Z);
                pressCell = anchor;
                return true;
            }
            return false;
        }

        internal static bool TryRayHorizontalCell(Ray ray, float docZ, int cellZ, out StationCellKey cell, int axis = 0) {
            cell = default;
            if (ray.direction.sqrMagnitude <= 1e-6f || Mathf.Abs(ray.direction.y) <= 1e-5f) return false;
            float t = (docZ - ray.origin.y) / ray.direction.y;
            if (t <= 0f || float.IsNaN(t) || float.IsInfinity(t)) return false;
            var doc = StationCoordinates.WorldToDocument(ray.GetPoint(t));
            if (axis != 0) {
                var tiled = Metro.Sim.StationBlockAxis.AxisTile(axis, doc.x, doc.y, cellZ);
                cell = new StationCellKey(tiled.X, tiled.Y, tiled.Z);
            } else {
                cell = new StationCellKey(Mathf.FloorToInt(doc.x), Mathf.FloorToInt(doc.y), cellZ);
            }
            return true;
        }

        static bool TryRayHorizontalCellWithDistance(Ray ray, float docZ, int cellZ,
            float minAbsDirY, out StationCellKey cell, out float distance, int axis = 0) {
            cell = default;
            distance = float.PositiveInfinity;
            if (ray.direction.sqrMagnitude <= 1e-6f) return false;
            var dir = ray.direction.normalized;
            if (Mathf.Abs(dir.y) < minAbsDirY) return false;
            float t = (docZ - ray.origin.y) / dir.y;
            if (t <= 0f || t > 500f || float.IsNaN(t) || float.IsInfinity(t)) return false;
            var doc = StationCoordinates.WorldToDocument(ray.origin + dir * t);
            if (axis != 0) {
                var tiled = Metro.Sim.StationBlockAxis.AxisTile(axis, doc.x, doc.y, cellZ);
                cell = new StationCellKey(tiled.X, tiled.Y, tiled.Z);
            } else {
                cell = new StationCellKey(Mathf.FloorToInt(doc.x), Mathf.FloorToInt(doc.y), cellZ);
            }
            distance = t;
            return true;
        }

        static bool TryRayCameraFacingVerticalCell(Ray ray, StationCellKey anchor,
            out StationCellKey cell, out float distance) {
            cell = default;
            distance = float.PositiveInfinity;
            if (ray.direction.sqrMagnitude <= 1e-6f) return false;
            var docOrig = StationCoordinates.WorldToDocument(ray.origin);
            var docDir = StationCoordinates.WorldToDocumentDirection(ray.direction).normalized;
            bool fixedX = Mathf.Abs(docDir.x) >= Mathf.Abs(docDir.y);
            float dirComp = fixedX ? docDir.x : docDir.y;
            if (Mathf.Abs(dirComp) < 0.05f) return false;
            float planeCoord = (fixedX ? anchor.X : anchor.Y) + 0.5f;
            float origComp = fixedX ? docOrig.x : docOrig.y;
            float t = (planeCoord - origComp) / dirComp;
            if (t <= 0f || t > 500f || float.IsNaN(t) || float.IsInfinity(t)) return false;
            var doc = docOrig + docDir * t;
            cell = fixedX
                ? new StationCellKey(anchor.X, Mathf.FloorToInt(doc.y), anchor.Z)
                : new StationCellKey(Mathf.FloorToInt(doc.x), anchor.Y, anchor.Z);
            distance = t;
            return true;
        }

        static float AnchorHorizontalPlaneZ(Ray ray, int anchorZ) {
            if (ray.origin.y >= anchorZ + 1f) return anchorZ + 1f;
            if (ray.origin.y <= anchorZ) return anchorZ;
            return ray.direction.y < 0f ? anchorZ : anchorZ + 1f;
        }

        /// <summary>
        /// Resolve a Block drag's target cell, prioritizing the nearest visible foreground target:
        /// a visible surface at <see cref="StationCellGesture.Anchor"/>'s elevation wins directly;
        /// when the ray passes through an open archway onto a distant surface at a different
        /// elevation, the nearer anchor-level plane (or camera-facing front plane when looking
        /// nearly horizontally) wins over the background hit behind it, while a nearer visible
        /// foreground wall still wins ahead of planes behind it.
        /// </summary>
        internal static StationCellKey? ResolveBlockDragTarget(StationCellEditWorld worldRef, StationCellGesture current, StationSceneHit hit, Ray ray) {
            bool allowWorkPlane = WantsWorkPlane(current.Tool);
            int axis = current.Remove ? 0 : StationToolSelection.BuildAxis;
            StationCellKey? surfaceCell = null;
            float surfaceDistance = float.PositiveInfinity;
            if (hit != null) {
                if (allowWorkPlane && hit.WinningSurfaceNonActiveStorey) {
                    if (hit.ModuleWins && hit.HasCell && !hit.CellNonActiveStorey) {
                        var cell = hit.Cell;
                        surfaceCell = !current.Remove
                            ? BlockTargetFromHit(worldRef, cell, axis)
                            : new StationCellKey(cell.X, cell.Y, cell.Z);
                        surfaceDistance = hit.CellDistance;
                    }
                } else if (hit.ModuleWins && hit.HasModule) {
                    surfaceCell = current.Remove ? AnchorFor(hit, true, false) : BlockTarget(worldRef, hit, false, axis);
                    surfaceDistance = hit.ModuleDistance;
                } else if (hit.HasCell) {
                    surfaceCell = current.Remove ? AnchorFor(hit, true, false) : BlockTarget(worldRef, hit, false, axis);
                    surfaceDistance = hit.CellDistance;
                }
            }

            if (surfaceCell.HasValue && surfaceCell.Value.Z == current.Anchor.Z) {
                return surfaceCell.Value;
            }

            bool hasAnchorPlane = false;
            StationCellKey anchorPlaneCell = default;
            float anchorPlaneDist = float.PositiveInfinity;
            if (ray.direction.sqrMagnitude > 1e-6f) {
                var dir = ray.direction.normalized;
                if (Mathf.Abs(dir.y) >= 0.08f) {
                    hasAnchorPlane = TryRayHorizontalCellWithDistance(
                        ray, AnchorHorizontalPlaneZ(ray, current.Anchor.Z), current.Anchor.Z,
                        0.08f, out anchorPlaneCell, out anchorPlaneDist, axis);
                } else {
                    hasAnchorPlane = TryRayCameraFacingVerticalCell(
                        ray, current.Anchor, out anchorPlaneCell, out anchorPlaneDist);
                }
            }

            if (surfaceCell.HasValue) {
                if (hasAnchorPlane && anchorPlaneDist < surfaceDistance - 0.05f) {
                    return anchorPlaneCell;
                }
                return surfaceCell.Value;
            }

            if (hasAnchorPlane) return anchorPlaneCell;

            var fallback = hit != null
                ? (current.Remove ? AnchorFor(hit, true, allowWorkPlane) : BlockTarget(worldRef, hit, allowWorkPlane, axis))
                : null;
            if (!fallback.HasValue && current.Remove &&
                TryRayHorizontalCell(ray, current.Anchor.Z + 1f, current.Anchor.Z, out var projectedBlock)) {
                fallback = projectedBlock;
            }
            return fallback;
        }

        internal static bool TryRayVerticalCell(Ray ray, StationFace face, float planeCoord,
            StationCellKey anchor, out StationCellKey cell) {
            cell = default;
            if (ray.direction.sqrMagnitude <= 1e-6f) return false;
            var docOrig = StationCoordinates.WorldToDocument(ray.origin);
            var docDir = StationCoordinates.WorldToDocumentDirection(ray.direction).normalized;
            bool fixedX = face == StationFace.E || face == StationFace.W;
            float dirComp = fixedX ? docDir.x : docDir.y;
            if (Mathf.Abs(dirComp) < 0.05f) return false;
            float origComp = fixedX ? docOrig.x : docOrig.y;
            float t = (planeCoord - origComp) / dirComp;
            if (t <= 0f || t > 500f || float.IsNaN(t) || float.IsInfinity(t)) return false;
            var doc = docOrig + docDir * t;
            cell = fixedX
                ? new StationCellKey(anchor.X, Mathf.FloorToInt(doc.y), Mathf.FloorToInt(doc.z))
                : new StationCellKey(Mathf.FloorToInt(doc.x), anchor.Y, Mathf.FloorToInt(doc.z));
            return true;
        }

        static StationCellKey? ModuleRunTargetFor(StationCellGesture current, StationSceneHit hit, Ray ray = default) {
            int runAxis = current.Remove
                ? current.EraseAxis
                : (current.Run != null && (current.Run.HasWallLine || current.Run.LockStackRotation || StationModuleFamilies.IsWallPalette(current.Run.ToolType))
                    ? 0 : StationToolSelection.BuildAxis);
            if (runAxis != 0 && hit != null && (hit.HasCell || hit.HasModule || hit.HasWorkPlane || hit.HasActiveWorkPlane)) {
                var pt = hit.Point;
                var tiled = Metro.Sim.StationBlockAxis.AxisTile(runAxis, pt.X, pt.Y, current.Anchor.Z);
                return new StationCellKey(tiled.X, tiled.Y, tiled.Z);
            }
            if (current.HasPressCell) {
                if (!current.Remove && current.Run != null && current.Run.LockStackRotation) {
                    if (hit != null && hit.TargetKind == StationSceneTargetKind.Module && hit.ModuleExact &&
                        StationFootprints.IsCurtainStackHost(hit.Module)) {
                        StationFootprints.CurtainStackCell(hit.Module, hit.ModulePoint, out int cx, out int cy);
                        int dx = cx - current.PressCell.X;
                        int dy = cy - current.PressCell.Y;
                        return new StationCellKey(current.Anchor.X + dx, current.Anchor.Y + dy, current.Anchor.Z);
                    }
                    if (TryRayHorizontalCell(ray, current.Anchor.Z, current.Anchor.Z, out var stackProjected)) {
                        int dx = stackProjected.X - current.PressCell.X;
                        int dy = stackProjected.Y - current.PressCell.Y;
                        return new StationCellKey(current.Anchor.X + dx, current.Anchor.Y + dy, current.Anchor.Z);
                    }
                    return null;
                }
                var raw = hit != null ? CellOf(hit, !current.Remove && WantsWorkPlane(current.Tool)) : null;
                if (raw.HasValue) {
                    // When erasing elevated/ceiling pieces (pressed directly on the piece at e.g. z = -1)
                    // and the pointer falls through to the floor several metres below under an angled camera,
                    // intersect the ray at the pressed piece's elevation to avoid perspective parallax jump.
                    if (current.Remove && Math.Abs(raw.Value.Z - current.PressCell.Z) > 1 &&
                        TryRayHorizontalCell(ray, current.PressCell.Z + 0.5f, current.PressCell.Z, out var levelProjected)) {
                        int pdx = levelProjected.X - current.PressCell.X;
                        int pdy = levelProjected.Y - current.PressCell.Y;
                        return new StationCellKey(current.Anchor.X + pdx, current.Anchor.Y + pdy, current.Anchor.Z);
                    }
                    int dx = raw.Value.X - current.PressCell.X;
                    int dy = raw.Value.Y - current.PressCell.Y;
                    return new StationCellKey(current.Anchor.X + dx, current.Anchor.Y + dy, current.Anchor.Z);
                }
                if (current.Remove && TryRayHorizontalCell(ray, current.PressCell.Z + 1f, current.PressCell.Z, out var projected)) {
                    int dx = projected.X - current.PressCell.X;
                    int dy = projected.Y - current.PressCell.Y;
                    return new StationCellKey(current.Anchor.X + dx, current.Anchor.Y + dy, current.Anchor.Z);
                }
                return null;
            }
            if (hit == null) {
                if (current.Remove && TryRayHorizontalCell(ray, current.Anchor.Z + 1f, current.Anchor.Z, out var projected)) {
                    return projected;
                }
                return null;
            }
            return AnchorFor(hit, current.Remove, WantsWorkPlane(current.Tool));
        }

        /// <summary>
        /// Arm a 删除 **line erase** on a run family the reference deletes as a line
        /// (`DeleteTool`'s fence/divider trail and `TactileTool`'s erase), instead of the
        /// same-type module sweep. The template is frozen from the **pressed record** — the
        /// armed palette is 删除, whose settings say nothing about the family — so the run can
        /// only lift its own type and variant (plan 30 §2).
        /// </summary>
        public static bool BeginRunErase(StationGameHost host, StationSceneHit hit, StationPointerEvent pointer,
            out string reason) {
            reason = null;
            var worldRef = World(host);
            if (worldRef == null) { reason = "no-session"; return false; }
            var runModule = hit?.EquipmentModule(worldRef.Index);
            if (runModule == null) { reason = "no-cell"; return false; }
            var template = RunTemplateFor(runModule, out reason);
            if (template == null) return false;
            var rawHit = CellOf(hit, false);
            ResolveLineRemoveAnchor(runModule, rawHit, out var anchor, out var pressCell);
            gesture = new StationCellGesture {
                Kind = StationCellGestureKind.ModuleRun,
                Tool = "delete",
                Button = pointer.Button,
                Remove = true,
                ShowCursor = false,
                Anchor = anchor,
                Target = anchor,
                EraseAxis = runModule.EffectiveAxisDegrees,
                HasPressCell = rawHit.HasValue,
                PressCell = pressCell,
                Run = template,
                PressX = pointer.X,
                PressY = pointer.Y,
                PressTimeMs = pointer.TimeMs,
                Shift = (pointer.Modifiers & StationPointerModifiers.Shift) != 0,
                Revision = host.CurrentRevision,
                ToolGeneration = StationToolSelection.Generation,
            };
            Aim(host, hit, pointer, true);
            return true;
        }

        /// <summary>The pressed run record as the erase template, or null for a non-run family.</summary>
        static StationPlacementRequest RunTemplateFor(StationModuleRecord module, out string reason) {
            reason = null;
            if (module == null) { reason = "no-cell"; return null; }
            var variant = module.Config.Text("variant");
            switch (module.Type) {
                case "fence":
                    return new StationPlacementRequest { ToolType = "fence", Variant = variant, Width = module.Width, Axis = module.EffectiveAxisDegrees };
                case "tactile":
                    return new StationPlacementRequest { ToolType = "tactile", Variant = variant, Width = module.Width, Axis = module.EffectiveAxisDegrees };
                case "court":
                    if (!string.Equals(variant, "divider", StringComparison.Ordinal)) break;
                    return new StationPlacementRequest { ToolType = "court-divider", Variant = "divider", Width = 1, Axis = module.EffectiveAxisDegrees };
            }
            reason = "unsupported-run";
            return null;
        }

        /// <summary>
        /// True while the committed cell tool's operation is an **add**, the one operation the
        /// reference lets the active storey's work plane answer for (plan 29 §1).
        ///
        /// `CameraSystem.pick` intersects the plane at `activeZ + 1` after a geometry miss and
        /// returns a non-solid cell at `activeZ`; `BlockTool` anchors an add on that cell
        /// (`hit.solid ? hit.place : hit.cell`) and an erase on `hit.cell` only. Unity used to
        /// ask for the plane for placement tools alone, so 方块 could not place in the void at
        /// the depth being edited; the same predicate now decides both whether the pick
        /// evaluates the plane and whether the anchor may read it.
        /// </summary>
        public static bool WantsWorkPlane(string tool) {
            if (HasGesture) return !gesture.Remove && gesture.Kind != StationCellGestureKind.ModuleRun;
            if (string.Equals(tool, "delete", StringComparison.Ordinal)) return false;
            return StationPointerRouter.IsCellTool(tool);
        }

        /// <summary>
        /// The whole cell one hit names, from the **nearest drawn surface**: a placed module
        /// that wins the pick (paving, a track deck, a cabinet) names its own face exactly as
        /// `render/pickCell.ts:pickCells` does, so the paver in the report anchors one cell
        /// above the paver's own drawn top instead of at the ground behind it. A cell surface
        /// keeps its authored cell and face step.
        ///
        /// `allowWorkPlane` lets an **add** read the active storey's plane when no active-storey
        /// surface answered (including when the ray passed through the displayed grid and met
        /// visible street ground or ghosted non-active-storey geometry). The plane hit is the cell
        /// at the edited level, so new blocks follow the exact displayed grid level unless extending
        /// from existing active-storey geometry.
        /// </summary>
        static StationPlacementHit? CellOf(StationSceneHit hit, bool allowWorkPlane = false) {
            if (hit == null) return null;
            if (allowWorkPlane && hit.WinningSurfaceNonActiveStorey) {
                if (hit.ModuleWins && hit.HasCell && !hit.CellNonActiveStorey) return hit.Cell;
                if (hit.HasActiveWorkPlane) return hit.ActiveWorkPlane;
                return null;
            }
            var cell = hit.EditCell;
            if (cell.HasCell) return cell;
            if (!allowWorkPlane) return null;
            if (hit.HasWorkPlane) return hit.WorkPlane;
            if (hit.HasActiveWorkPlane) return hit.ActiveWorkPlane;
            return null;
        }

        static StationCellKey? BlockTarget(StationCellEditWorld worldRef, StationSceneHit hit, bool allowWorkPlane, int buildAxis) {
            var found = CellOf(hit, allowWorkPlane);
            if (!found.HasValue) return null;
            return BlockTargetFromHit(worldRef, found.Value, buildAxis);
        }

        static StationCellKey BlockTargetFromHit(StationCellEditWorld worldRef, StationPlacementHit cell, int buildAxis) {
            var baseKey = cell.Solid
                ? new StationCellKey(cell.PlaceX, cell.PlaceY, cell.PlaceZ)
                : new StationCellKey(cell.X, cell.Y, cell.Z);
            if (buildAxis == 0) return baseKey;
            bool sameAxis = cell.Solid && worldRef != null &&
                StationEditFrame.RemovalAxis(worldRef.Index, new StationCellKey(cell.X, cell.Y, cell.Z)) == buildAxis;
            if (sameAxis && Math.Abs(cell.Normal.Z) < 1e-6 && cell.PlaceZ == cell.Z) {
                var uv = Metro.Sim.StationBlockAxis.AxisAddress(buildAxis, cell.X, cell.Y, cell.Z, inverse: true);
                var step = Metro.Sim.StationBlockAxis.AxisAddress(buildAxis,
                    uv.X + (cell.PlaceX - cell.X), uv.Y + (cell.PlaceY - cell.Y), uv.Z, inverse: false);
                return new StationCellKey(step.X, step.Y, step.Z);
            }
            var tiled = Metro.Sim.StationBlockAxis.AxisTile(buildAxis, cell.Point.X, cell.Point.Y, baseKey.Z);
            return new StationCellKey(tiled.X, tiled.Y, tiled.Z);
        }

        static StationCellKey? WallTarget(StationCellEditWorld worldRef, StationSceneHit hit, bool remove,
            bool allowWorkPlane, int buildAxis, int wallSnapCycle) {
            var found = CellOf(hit, allowWorkPlane && !remove);
            if (!found.HasValue) return null;
            var cell = found.Value;
            if (remove) return new StationCellKey(cell.X, cell.Y, cell.Z);
            bool otherAxis = cell.Solid && worldRef != null &&
                StationEditFrame.RemovalAxis(worldRef.Index, new StationCellKey(cell.X, cell.Y, cell.Z)) != buildAxis;
            if (buildAxis == 0 && !otherAxis) {
                var anchor = cell.Solid
                    ? new StationCellKey(cell.PlaceX, cell.PlaceY, cell.PlaceZ)
                    : new StationCellKey(cell.X, cell.Y, cell.Z);
                var point = PointOf(hit, anchor, allowWorkPlane);
                return StationCellPlanner.WallSnap(worldRef, anchor, point.X, point.Y, true, wallSnapCycle).Base;
            }
            if (!otherAxis && cell.Solid && cell.Z == cell.PlaceZ) {
                var uv = Metro.Sim.StationBlockAxis.AxisAddress(buildAxis, cell.X, cell.Y, cell.Z, inverse: true);
                var step = Metro.Sim.StationBlockAxis.AxisAddress(buildAxis,
                    uv.X + (cell.PlaceX - cell.X), uv.Y + (cell.PlaceY - cell.Y), uv.Z, inverse: false);
                return new StationCellKey(step.X, step.Y, step.Z);
            }
            var tiled = Metro.Sim.StationBlockAxis.AxisTile(buildAxis, cell.Point.X, cell.Point.Y, cell.Solid ? cell.PlaceZ : cell.Z);
            return new StationCellKey(tiled.X, tiled.Y, tiled.Z);
        }

        static List<StationCellKey> OrientedCutLine(StationCellKey anchor, StationCellKey target, int z,
            StationWallSide side, int axis) {
            if (axis == 0) return StationCellPlanner.TriangleLineCells(anchor, new StationCellKey(target.X, target.Y, z), z, side);
            var la = Metro.Sim.StationBlockAxis.AxisAddress(axis, anchor.X, anchor.Y, z, inverse: true);
            var lb = Metro.Sim.StationBlockAxis.AxisAddress(axis, target.X, target.Y, z, inverse: true);
            var local = StationCellPlanner.TriangleLineCells(new StationCellKey(la.X, la.Y, z), new StationCellKey(lb.X, lb.Y, z), z, side);
            var world = new List<StationCellKey>(local.Count);
            for (int i = 0; i < local.Count; i++) {
                var wt = Metro.Sim.StationBlockAxis.AxisAddress(axis, local[i].X, local[i].Y, local[i].Z, inverse: false);
                world.Add(new StationCellKey(wt.X, wt.Y, wt.Z));
            }
            return world;
        }

        static int OrientedCutCount(StationCellKey anchor, StationCellKey target, int z,
            StationWallSide side, int axis) {
            if (axis == 0) return StationCellPlanner.CutLineCellCount(anchor, new StationCellKey(target.X, target.Y, z), side);
            var la = Metro.Sim.StationBlockAxis.AxisAddress(axis, anchor.X, anchor.Y, z, inverse: true);
            var lb = Metro.Sim.StationBlockAxis.AxisAddress(axis, target.X, target.Y, z, inverse: true);
            return StationCellPlanner.CutLineCellCount(new StationCellKey(la.X, la.Y, z), new StationCellKey(lb.X, lb.Y, z), side);
        }

        static int OrientedDragCount(StationCellKey anchor, StationCellKey target, bool line, int axis) {
            if (axis == 0) return StationCellPlanner.DragCellCount(anchor, target, line);
            var la = Metro.Sim.StationBlockAxis.AxisAddress(axis, anchor.X, anchor.Y, anchor.Z, inverse: true);
            var lb = Metro.Sim.StationBlockAxis.AxisAddress(axis, target.X, target.Y, target.Z, inverse: true);
            return StationCellPlanner.DragCellCount(new StationCellKey(la.X, la.Y, anchor.Z), new StationCellKey(lb.X, lb.Y, target.Z), line);
        }

        static void OrientedSpan(StationCellKey anchor, StationCellKey target, int axis, out int dx, out int dy) {
            if (axis == 0) {
                dx = Math.Abs(target.X - anchor.X) + 1;
                dy = Math.Abs(target.Y - anchor.Y) + 1;
                return;
            }
            var la = Metro.Sim.StationBlockAxis.AxisAddress(axis, anchor.X, anchor.Y, anchor.Z, inverse: true);
            var lb = Metro.Sim.StationBlockAxis.AxisAddress(axis, target.X, target.Y, target.Z, inverse: true);
            dx = Math.Abs(lb.X - la.X) + 1;
            dy = Math.Abs(lb.Y - la.Y) + 1;
        }

        /// <summary>The cell a hit places into (add) or takes away (erase).</summary>
        internal static StationCellKey? CellAnchorFor(StationSceneHit hit, bool remove, bool allowWorkPlane = false) =>
            AnchorFor(hit, remove, allowWorkPlane);

        static StationCellKey? AnchorFor(StationSceneHit hit, bool remove, bool allowWorkPlane = false) {
            var found = CellOf(hit, allowWorkPlane && !remove);
            if (!found.HasValue) return null;
            var cell = found.Value;
            if (!remove && cell.Solid) return new StationCellKey(cell.PlaceX, cell.PlaceY, cell.PlaceZ);
            return new StationCellKey(cell.X, cell.Y, cell.Z);
        }

        /// <summary>
        /// The cell a wall press/hover snaps its column to: the air cell in front of the hit
        /// face, so the same surface resolves the same column on hover and at the release.
        /// </summary>
        static StationCellKey? WallAnchorFor(StationSceneHit hit, bool remove, bool allowWorkPlane = false) {
            var found = CellOf(hit, allowWorkPlane && !remove);
            if (!found.HasValue) return null;
            var cell = found.Value;
            if (remove) return new StationCellKey(cell.X, cell.Y, cell.Z);
            return cell.Solid
                ? new StationCellKey(cell.PlaceX, cell.PlaceY, cell.PlaceZ)
                : new StationCellKey(cell.X, cell.Y, cell.Z);
        }

        /// <summary>The hit's surface point in plan space, for the wall snap's side choice.</summary>
        static StationPoint PointOf(StationSceneHit hit, StationCellKey anchor, bool allowWorkPlane = false) {
            if (hit != null) {
                if (allowWorkPlane && hit.WinningSurfaceNonActiveStorey) {
                    if (hit.ModuleWins && hit.HasCell && !hit.CellNonActiveStorey) return hit.Cell.Point;
                    if (hit.HasActiveWorkPlane) return hit.ActiveWorkPlane.Point;
                } else {
                    if (hit.HasModule && hit.ModuleWins) return hit.ModulePoint;
                    if (hit.HasCell) return hit.Cell.Point;
                    if (allowWorkPlane && hit.HasWorkPlane) return hit.WorkPlane.Point;
                    if (allowWorkPlane && hit.HasActiveWorkPlane) return hit.ActiveWorkPlane.Point;
                }
            }
            return new StationPoint(anchor.X + 0.5, anchor.Y + 0.5, anchor.Z);
        }

        // -------------------------------------------------------------------- aim

        /// <summary>
        /// Re-plan the gesture (or the plain hover) against one fresh hit. `fresh` marks the
        /// press's first aim, where the reference draws the single-cell ghost immediately.
        /// </summary>
        public static void Aim(StationGameHost host, StationSceneHit hit, StationPointerEvent pointer,
            bool fresh = false, Ray ray = default) {
            var worldRef = World(host);
            if (worldRef == null) return;
            if (gesture == null) {
                var settings = StationCellToolSettings.Read();
                int hoverAxis = StationToolSelection.BuildAxis;
                string activeTool = StationToolSelection.Active;
                bool isDelete = string.Equals(activeTool, "delete", StringComparison.Ordinal);
                bool isWall = string.Equals(activeTool, "wall", StringComparison.Ordinal);
                StationCellKey? cell;
                if (isDelete) cell = AnchorFor(hit, true, false);
                else if (isWall) cell = WallTarget(worldRef, hit, false, WantsWorkPlane(activeTool), hoverAxis, settings.WallSnapCycle);
                else cell = BlockTarget(worldRef, hit, WantsWorkPlane(activeTool), hoverAxis);
                var hoverModule = isDelete ? hit?.EquipmentModule(worldRef.Index) : null;
                if (!cell.HasValue && hoverModule != null &&
                    !StationRailPlanner.IsBarePlatformEdge(hoverModule)) {
                    cell = new StationCellKey(hoverModule.X, hoverModule.Y, hoverModule.Z);
                }
                if (cell.HasValue) {
                    hasHover = true;
                    hoverCell = cell.Value;
                    hoverLevel = cell.Value.Z;
                    hoverRevision = host.CurrentRevision;
                    preview = HoverPreview(worldRef, hit, settings);
                } else {
                    hasHover = false;
                    preview = new StationCellPreview();
                }
                return;
            }
            gesture.Shift = (pointer.Modifiers & StationPointerModifiers.Shift) != 0;
            if (!gesture.Remove) gesture.BuildAxis = StationToolSelection.BuildAxis;
            if (gesture.Kind == StationCellGestureKind.Block && !gesture.Remove && !gesture.Ceiling &&
                !gesture.Shape.IsFull) {
                // A press held in a cut mode keeps its anchor but follows **R** (`BlockTool`'s
                // `d.shape = shape` in `refreshHover`): the ghost's side is the side the release
                // lays, so a stationary R must move both.
                var now = StationCellToolSettings.Read();
                if (!now.Shape.IsFull) gesture.Shape = now.Shape;
            }
            if (gesture.Kind == StationCellGestureKind.Wall) {
                var wallAim = WallTarget(worldRef, hit, gesture.Remove, WantsWorkPlane(gesture.Tool),
                    gesture.BuildAxis, StationCellToolSettings.Read().WallSnapCycle);
                if (!wallAim.HasValue && gesture.Remove &&
                    TryRayHorizontalCell(ray, gesture.Anchor.Z + 1f, gesture.Anchor.Z, out var projectedWall)) {
                    wallAim = projectedWall;
                }
                if (wallAim.HasValue) gesture.Target = wallAim.Value;
            } else if (gesture.Kind == StationCellGestureKind.Delete) {
                var deleteAim = AnchorFor(hit, true);
                if (!gesture.Sweep && gesture.HasVerticalFace) {
                    bool fixedX = gesture.VerticalFace == StationFace.E || gesture.VerticalFace == StationFace.W;
                    StationCellKey? candidate = null;
                    if (deleteAim.HasValue && StationEditFrame.Create(worldRef.Index, gesture.Anchor, deleteAim.Value).Axis != 0) {
                        candidate = deleteAim.Value;
                    } else if (deleteAim.HasValue && hit != null && hit.HasCell && hit.Cell.Solid &&
                        (fixedX ? deleteAim.Value.X == gesture.Anchor.X : deleteAim.Value.Y == gesture.Anchor.Y)) {
                        candidate = deleteAim.Value;
                    } else if (TryRayVerticalCell(ray, gesture.VerticalFace, gesture.VerticalPlane,
                        gesture.Anchor, out var projectedVertical)) {
                        candidate = projectedVertical;
                    } else if (deleteAim.HasValue) {
                        candidate = fixedX
                            ? new StationCellKey(gesture.Anchor.X, deleteAim.Value.Y, deleteAim.Value.Z)
                            : new StationCellKey(deleteAim.Value.X, gesture.Anchor.Y, deleteAim.Value.Z);
                    }
                    if (candidate.HasValue) {
                        var vFrame = StationEditFrame.Create(worldRef.Index, gesture.Anchor, candidate.Value);
                        if (StationCellPlanner.VerticalDragCellCount(vFrame.A, vFrame.B,
                                gesture.VerticalFace, gesture.Shift) <= StationCellPlanner.MaxDragCells) {
                            gesture.Target = candidate.Value;
                        }
                    }
                } else {
                    if (!deleteAim.HasValue && !gesture.Sweep &&
                        TryRayHorizontalCell(ray, gesture.Anchor.Z + 1f, gesture.Anchor.Z, out var projectedDelete)) {
                        deleteAim = projectedDelete;
                    }
                    if (deleteAim.HasValue) gesture.Target = deleteAim.Value;
                }
                if (gesture.Sweep) {
                    // The latest visible matching piece joins straight from the hit this event
                    // already resolved; an unrelated or missing hit leaves the mode, the family
                    // and the ids the drag has collected completely intact (plan 30 §2).
                    var sweepModule = hit?.EquipmentModule(worldRef.Index);
                    if (sweepModule != null && MatchesSweep(gesture, sweepModule)) {
                        CollectModule(gesture, sweepModule.Id);
                    }
                    // A fast drag jumps several cells between events: sample the pointer's own
                    // screen path since the previous aim and take the same-family pieces it
                    // visibly crossed. A pointer that barely moved samples nothing.
                    SweepScreenPath(host, worldRef, gesture, pointer);
                }
            } else if (gesture.Kind == StationCellGestureKind.ModuleRun) {
                var runAim = ModuleRunTargetFor(gesture, hit, ray);
                if (runAim.HasValue) gesture.Target = runAim.Value;
            } else {
                var cell = ResolveBlockDragTarget(worldRef, gesture, hit, ray);
                if (cell.HasValue) gesture.Target = cell.Value;
            }
            hasHover = true;
            hoverCell = gesture.Target;
            hoverLevel = gesture.Target.Z;
            hoverRevision = host.CurrentRevision;
            gesture.Dragging = IsDeliberate(gesture, pointer);
            if (gesture.Kind == StationCellGestureKind.Delete && gesture.Sweep) {
                gesture.LastAimX = pointer.X;
                gesture.LastAimY = pointer.Y;
                gesture.HasLastAim = true;
            }
            preview = Plan(worldRef, gesture);
        }

        /// <summary>
        /// True when a module is a target of this frozen sweep: the same **normalized** family
        /// and the pressed piece's own storey. A drag never reaches into another level (that
        /// level is ghosted and not pickable), and an unrelated piece never joins.
        /// </summary>
        static bool MatchesSweep(StationCellGesture current, StationModuleRecord module) {
            if (module == null || current.SweepFamily.Length == 0) return false;
            if (module.Z != current.SweepZ) return false;
            if (!string.Equals(current.SweepFamily, "parked-vehicle", StringComparison.Ordinal) &&
                module.EffectiveAxisDegrees != current.EraseAxis) return false;
            return string.Equals(StationSweep.FamilyOf(module), current.SweepFamily, StringComparison.Ordinal);
        }

        static void CollectModule(StationCellGesture current, string id) {
            if (string.IsNullOrEmpty(id) || current.ModuleIds.Contains(id)) return;
            current.ModuleIds.Add(id);
        }

        /// <summary>
        /// Grow the frozen sweep with the same-family pieces the pointer **visibly crossed**
        /// since its previous aim (`app/sweep.ts:sweepThrough`). The reference samples the
        /// pointer's screen path every 6 px (capped at 24 samples per event) and resolves a
        /// module at each sample. Unity resolves one scene pick for the event itself, so the
        /// path is sampled against the bound pieces of the pressed family in the committed
        /// index: each sample's camera ray is tested against a candidate's rendered bounds, and
        /// only a piece that is actually drawn (its view is active on the pressed storey) can
        /// join. That keeps the sweep deterministic, needs no second scene traversal per
        /// sample, and — unlike the old straight document line — it cannot be turned away from
        /// the pieces the player dragged over by an unrelated piece that moved the endpoint
        /// (plan 30 §2).
        /// </summary>
        static void SweepScreenPath(StationGameHost host, StationCellEditWorld worldRef, StationCellGesture current,
            StationPointerEvent pointer) {
            if (!current.Sweep || !current.HasLastAim || current.SweepFamily.Length == 0) return;
            float dx = pointer.X - current.LastAimX;
            float dy = pointer.Y - current.LastAimY;
            float span = Mathf.Sqrt(dx * dx + dy * dy);
            // `sweepSamples`: a move shorter than one step tests only its end — and the end of
            // this segment is the event's own hit, which the caller has already considered.
            if (span <= StationSweep.StepPixels) return;
            var camera = StationEditScene.EditCamera(host);
            var view = host != null && host.Coordinator != null ? host.Coordinator.World : null;
            if (camera == null || view == null) return;
            int samples = Mathf.Clamp(Mathf.CeilToInt(span / StationSweep.StepPixels), 1, StationSweep.MaxSamples);
            var candidates = SweepCandidates(worldRef, current);
            if (candidates.Count == 0) return;
            for (int i = 1; i <= samples; i++) {
                float t = i / (float)samples;
                var screen = ScreenPointOf(pointer, current.LastAimX + dx * t, current.LastAimY + dy * t);
                var ray = camera.ScreenPointToRay(screen);
                foreach (var module in candidates) {
                    if (current.ModuleIds.Contains(module.Id)) continue;
                    if (!RayReachesModule(view, module, ray)) continue;
                    current.ModuleIds.Add(module.Id);
                }
            }
        }

        /// <summary>The not-yet-collected pieces of the frozen family on the pressed storey.</summary>
        static List<StationModuleRecord> SweepCandidates(StationCellEditWorld worldRef, StationCellGesture current) {
            var candidates = new List<StationModuleRecord>();
            foreach (var module in worldRef.Index.Document.Modules) {
                if (current.ModuleIds.Contains(module.Id)) continue;
                if (!MatchesSweep(current, module)) continue;
                candidates.Add(module);
            }
            return candidates;
        }

        /// <summary>
        /// True when a camera ray reaches a candidate's **drawn** piece: its registered view is
        /// active (so a hidden storey, a section cut or a ghosted level can never be swept) and
        /// the ray crosses the record's rendered bounds. Bounds, not a per-sample triangle test:
        /// the reference's per-sample pick resolves surfaces, while this bounding test is the
        /// one bounded query the committed index can answer without a second scene traversal.
        /// </summary>
        static bool RayReachesModule(StationWorldView view, StationModuleRecord module, Ray ray) {
            if (view == null || module == null || string.IsNullOrEmpty(module.Id)) return false;
            bool visible = false;
            if (view.TryGetModule(module.Id, out var record) && record != null) {
                visible = record.View != null && record.View.activeInHierarchy;
            } else {
                var records = view.Records;
                for (int i = 0; i < records.Count; i++) {
                    var candidate = records[i];
                    if (candidate == null || candidate.View == null || !candidate.View.activeInHierarchy) continue;
                    if (candidate.SourceIds == null || candidate.SourceIds.Length == 0) continue;
                    if (Array.IndexOf(candidate.SourceIds, module.Id) >= 0) {
                        visible = true;
                        break;
                    }
                }
            }
            if (!visible) return false;
            if (StationPlacementPreview.TryOrientedSelectionBounds(view, module, out var center, out var size, out var rot, pad: 0f)) {
                var invRot = Quaternion.Inverse(rot);
                var localRay = new Ray(invRot * (ray.origin - center), invRot * ray.direction);
                return new Bounds(Vector3.zero, size).IntersectRay(localRay, out _);
            }
            var fallback = new StationBox(module.X, module.Y, module.Z,
                module.X + Math.Max(1, module.Width), module.Y + Math.Max(1, module.Depth),
                module.Z + Math.Max(1, module.Height));
            return WorldBoundsOf(fallback).IntersectRay(ray, out _);
        }

        /// <summary>A document-axis box as the world-space bounds a ray can be tested against.</summary>
        static Bounds WorldBoundsOf(StationBox box) {
            var a = StationCoordinates.Point(new Vector3((float)box.X0, (float)box.Y0, (float)box.Z0));
            var b = StationCoordinates.Point(new Vector3((float)box.X1, (float)box.Y1, (float)box.Z1));
            var bounds = new Bounds();
            bounds.SetMinMax(Vector3.Min(a, b), Vector3.Max(a, b));
            return bounds;
        }

        /// <summary>Arbitrary canvas-pixel coordinates as the Unity screen point a ray starts at.</summary>
        static Vector2 ScreenPointOf(in StationPointerEvent pointer, float x, float y) {
            float width = Mathf.Max(1f, Screen.width);
            float height = Mathf.Max(1f, Screen.height);
            return new Vector2(
                Mathf.Clamp(x / pointer.Width, 0f, 1f) * width,
                (1f - Mathf.Clamp(y / pointer.Height, 0f, 1f)) * height);
        }

        /// <summary>
        /// The reference's click-versus-drag test: a **deliberate** press (160 ms held and
        /// more than 4 px of travel) becomes a rectangle; a quick press stays one cell even
        /// when the pointer jitters.
        /// </summary>
        static bool IsDeliberate(StationCellGesture current, StationPointerEvent pointer) {
            if (current.Kind == StationCellGestureKind.ModuleRun && current.Remove) {
                // Erase runs (fence / tactile / court-divider / generic line delete) start
                // dragging as soon as the pointer moves past DragPixels, matching DeleteTool
                // sweep and TactileTool erase.
                float rdx = pointer.X - current.PressX, rdy = pointer.Y - current.PressY;
                return Mathf.Sqrt(rdx * rdx + rdy * rdy) > StationCellPlanner.DragPixels;
            }
            if (pointer.TimeMs < 0 || current.PressTimeMs < 0) {
                // No client clock (a synthetic event): treat the gesture as a quick press, which
                // is the safe answer — a single cell, never an accidental rectangle.
                return false;
            }
            double held = pointer.TimeMs - current.PressTimeMs;
            if (held < StationCellPlanner.LongPressMs) return false;
            float dx = pointer.X - current.PressX, dy = pointer.Y - current.PressY;
            return Mathf.Sqrt(dx * dx + dy * dy) > StationCellPlanner.DragPixels;
        }

        /// <summary>The ghost under a still pointer, per committed tool.</summary>
        static StationCellPreview HoverPreview(StationCellEditWorld worldRef, StationSceneHit hit,
            StationCellToolSettings settings) {
            var tool = StationToolSelection.Active;
            int buildAxis = StationToolSelection.BuildAxis;
            if (string.Equals(tool, "wall", StringComparison.Ordinal)) {
                var column = StationCellPlanner.StoreyWallRun(new[] { hoverCell }, worldRef.LevelBase, worldRef.StoreyHeight, worldRef.Floors);
                var wallPreview = new StationCellPreview {
                    Kind = "wall",
                    Cursor = hoverCell,
                    BuildAxis = buildAxis,
                    Check = settings.Shape.IsFull ? StationCellPlanner.CheckBlockCells(worldRef, column, buildAxis)
                        : StationCellPlanner.CheckCutCells(worldRef, column, settings.Shape, buildAxis),
                    Shape = settings.Shape,
                };
                if (settings.Shape.IsFull && (buildAxis != 0 || (worldRef.Index?.PlanIndex != null && worldRef.Index.PlanIndex.HasPlans))) {
                    var manual = StationManualWall.Plan(worldRef.Index, worldRef, new[] { hoverCell }, buildAxis);
                    wallPreview.ShapedTiles.AddRange(manual.Tiles);
                    foreach (var hk in manual.Hidden) wallPreview.HiddenCells.Add(hk);
                }
                return wallPreview;
            }
            if (string.Equals(tool, "delete", StringComparison.Ordinal)) {
                var targetModule = hit?.EquipmentModule(worldRef.Index);
                if (targetModule != null && !StationRailPlanner.IsBarePlatformEdge(targetModule)) {
                    var previewOut = new StationCellPreview { Kind = "delete", Cursor = hoverCell };
                    if (string.Equals(targetModule.Type, "lift", StringComparison.Ordinal)) {
                        var trimEnd = StationLiftRules.ExtensionAtPoint(targetModule, hit.ModulePoint.Z);
                        if (trimEnd != StationLiftTrimEnd.None) {
                            previewOut.LiftTrimModuleId = targetModule.Id;
                            previewOut.LiftTrimEnd = trimEnd;
                            previewOut.LiftTrimDraft = StationLiftRules.ExtensionPreviewDraft(targetModule, trimEnd);
                            previewOut.ModuleIds.Add(targetModule.Id);
                            return previewOut;
                        }
                    }
                    foreach (var id in StationModuleTeardown.Expand(worldRef.Index, new[] { targetModule.Id })) {
                        if (worldRef.Index.TryGetModule(id, out _)) previewOut.ModuleIds.Add(id);
                    }
                    if (previewOut.ModuleIds.Count == 0) previewOut.ModuleIds.Add(targetModule.Id);
                    return previewOut;
                }
                var erase = new StationCellPreview { Kind = "erase", Cursor = hoverCell, MatchCursorShape = true };
                erase.Check.Cells.Add(hoverCell);
                if (worldRef.IsFloor(hoverCell.X, hoverCell.Y, hoverCell.Z)) {
                    erase.Check.Accepted.Add(hoverCell);
                    ApplyEraseSelectionPreview(worldRef, erase, hoverCell, hit != null && hit.HasCell
                        ? new Metro.Sim.PlanPoint(hit.Cell.Point.X, hit.Cell.Point.Y)
                        : (Metro.Sim.PlanPoint?)null);
                }
                return erase;
            }
            var cells = new List<StationCellKey> { hoverCell };
            if (settings.SuspendedCeiling) return CeilingPreview(worldRef, cells, buildAxis);
            if (!settings.Shape.IsFull) return CutPreview(worldRef, cells, settings.Shape, buildAxis);
            return new StationCellPreview {
                Kind = "add",
                Cursor = hoverCell,
                BuildAxis = buildAxis,
                Check = StationCellPlanner.CheckBlockCells(worldRef, cells, buildAxis),
                Length = 1,
                Width = 1,
            };
        }

        static void ApplyEraseSelectionPreview(StationCellEditWorld worldRef, StationCellPreview plan,
            StationCellKey anchor, Metro.Sim.PlanPoint? pressPoint) {
            var sel = StationEraseSelection.Analyze(worldRef.Index, plan.Check.Accepted, anchor, pressPoint);
            if (sel.IsPartial) {
                var patch = sel.RemainingFullRemoves.Count > 0
                    ? StationCellPlanner.PlanRemoveCells(worldRef, sel.RemainingFullRemoves)
                    : new StationCellPatch();
                sel.AppendPartialWrites(patch);
                plan.ShapedTiles.AddRange(sel.Picked);
                for (int i = 0; i < sel.Picked.Count; i++) {
                    if (sel.Picked[i].Key == plan.Cursor) { plan.CursorShape = sel.Picked[i]; break; }
                }
                SetPreviewPatch(plan, patch);
            } else {
                SetPreviewPatch(plan, StationCellPlanner.PlanRemoveCells(worldRef, plan.Check.Accepted));
            }
        }

        static void PopulateFloorShapedPreview(StationCellEditWorld worldRef, StationCellPreview plan,
            StationCellPatch patch, int z) {
            if (worldRef?.Index == null || plan == null || patch == null) return;
            var exposedFloor = new HashSet<StationCellKey>();
            for (int i = 0; i < patch.Writes.Count; i++) {
                var w = patch.Writes[i];
                var prev = worldRef.Index.GetCell(w.Key);
                if (w.Mode == StationCellWriteMode.Remove || (w.Mode == StationCellWriteMode.Set && w.Void)) {
                    if (prev != null) {
                        plan.HiddenCells.Add(w.Key);
                        if (w.Key.Z == z + 1 && prev.HasTag(StationCellPlanner.AutoWallTag)) {
                            exposedFloor.Add(new StationCellKey(w.Key.X, w.Key.Y, z));
                        }
                    }
                    continue;
                }
                if (prev != null) plan.HiddenCells.Add(w.Key);
                static double[][] ClonePatches(double[][] src) {
                    if (src == null) return null;
                    var copy = new double[src.Length][];
                    for (int pi = 0; pi < src.Length; pi++) copy[pi] = src[pi] != null ? (double[])src[pi].Clone() : null;
                    return copy;
                }
                StationCellPlanDraft draft;
                if (w.Mode == StationCellWriteMode.PatchPlan && prev != null) {
                    draft = StationCellPlanDraft.FromRecord(prev);
                    draft.Axis = w.Axis;
                    draft.Plan = w.Plan != null ? (double[])w.Plan.Clone() : null;
                    draft.PlanUv = w.PlanUv != null ? (double[])w.PlanUv.Clone() : null;
                    draft.Patches = w.HasPatches ? ClonePatches(w.Patches) : null;
                } else {
                    var tags = new string[w.Tags != null ? w.Tags.Count : 0];
                    for (int ti = 0; ti < tags.Length; ti++) tags[ti] = w.Tags[ti];
                    draft = new StationCellPlanDraft {
                        X = w.Key.X,
                        Y = w.Key.Y,
                        Z = w.Key.Z,
                        Axis = w.Axis,
                        Plan = w.Plan != null ? (double[])w.Plan.Clone() : null,
                        PlanUv = w.PlanUv != null ? (double[])w.PlanUv.Clone() : null,
                        Patches = w.HasPatches ? ClonePatches(w.Patches) : null,
                        Tags = tags,
                    };
                }
                plan.ShapedTiles.Add(draft);
            }
            foreach (var fk in exposedFloor) {
                var fc = worldRef.Index.GetCell(fk);
                if (fc != null && fc.IsSolid && plan.HiddenCells.Add(fk)) {
                    plan.ShapedTiles.Add(StationCellPlanDraft.FromRecord(fc));
                }
            }
        }

        /// <summary>The live plan for an armed gesture, in the reference's own order.</summary>
        static StationCellPreview Plan(StationCellEditWorld worldRef, StationCellGesture current) {
            using var sample = StationEditProfiling.Measure("StationEdit.CellPlan");
            int liveAxis = current.Remove ? current.EraseAxis : StationToolSelection.BuildAxis;
            if (current.PlannedCells != null && current.PlannedWorld == worldRef &&
                current.PlannedTarget.Equals(current.Target) && current.PlannedDragging == current.Dragging &&
                current.PlannedShift == current.Shift && current.PlannedBuildAxis == liveAxis &&
                current.PlannedSettingsGeneration == StationToolSelection.SettingsGeneration) return current.PlannedCells;

            var plan = PlanCandidates(worldRef, current);
            if (plan.OverLimit) return plan;
            if (plan.Kind == "erase" || (current.Kind == StationCellGestureKind.Wall && current.Remove)) {
                plan.MatchCursorShape = true;
                ApplyEraseSelectionPreview(worldRef, plan, current.Anchor, current.HasErasePoint
                    ? new Metro.Sim.PlanPoint(current.ErasePoint.X, current.ErasePoint.Y)
                    : (Metro.Sim.PlanPoint?)null);
            } else if (plan.Kind == "floor") {
                int axis = StationToolSelection.BuildAxis;
                plan.BuildAxis = axis;
                var floorPatch = StationCellPlanner.PlanAutoFloor(worldRef, plan.Check.Accepted, axis, plan.Check.Cells);
                SetPreviewPatch(plan, floorPatch);
                bool hasMixedGrid = (axis != 0 || (worldRef.Index?.PlanIndex != null && worldRef.Index.PlanIndex.HasPlans));
                if (hasMixedGrid) {
                    bool otherAutoFloor = false;
                    if (worldRef.TryGetAutoFloorsAt(current.Anchor.Z, out var autoFloors) && autoFloors != null) {
                        foreach (var xy in autoFloors) {
                            var c = worldRef.Index.GetCell(xy.X, xy.Y, current.Anchor.Z);
                            if (c != null && c.Axis != axis) {
                                otherAutoFloor = true;
                                break;
                            }
                        }
                    }
                    if (otherAutoFloor) PopulateFloorShapedPreview(worldRef, plan, floorPatch, current.Anchor.Z);
                }
                if (plan.Check.Cells.Count + plan.AutoWalls.Count > StationCellPlanner.MaxDragCells) {
                    var tooLarge = new StationCellPreview {
                        Kind = "floor",
                        Cursor = current.Target,
                        BuildAxis = axis,
                        Notice = "over-limit",
                        OverLimit = true,
                        Length = plan.Length,
                        Width = plan.Width,
                    };
                    tooLarge.Check.Cells.AddRange(plan.Check.Cells);
                    tooLarge.Check.Cells.AddRange(plan.AutoWalls);
                    tooLarge.Check.Blocked.AddRange(plan.Check.Cells);
                    tooLarge.Check.Blocked.AddRange(plan.AutoWalls);
                    return tooLarge;
                }
            }
            if (plan.Patch != null) {
                current.PlannedCells = plan;
                current.PlannedWorld = worldRef;
                current.PlannedTarget = current.Target;
                current.PlannedDragging = current.Dragging;
                current.PlannedShift = current.Shift;
                current.PlannedBuildAxis = liveAxis;
                current.PlannedSettingsGeneration = StationToolSelection.SettingsGeneration;
            }
            return plan;
        }

        static void SetPreviewPatch(StationCellPreview plan, StationCellPatch patch) {
            plan.Patch = patch;
            plan.ModuleIds.AddRange(patch.RemoveModuleIds);
            var removed = new HashSet<StationCellKey>();
            foreach (var write in patch.Writes) {
                if (write.Mode == StationCellWriteMode.Remove) removed.Add(write.Key);
                else if (write.Mode == StationCellWriteMode.Set && write.Void) removed.Add(write.Key);
                else if (write.Mode == StationCellWriteMode.Set && write.Tags.Contains(StationCellPlanner.AutoWallTag)) {
                    removed.Remove(write.Key);
                    plan.AutoWalls.Add(write.Key);
                }
            }
            plan.RemovedCells.AddRange(removed);
        }

        static StationCellPreview PlanCandidates(StationCellEditWorld worldRef, StationCellGesture current) {
            var anchor = current.Anchor;
            var target = current.Target;
            var cursor = current.Dragging ? target : anchor;
            int z = anchor.Z;
            int axis = current.Remove ? current.EraseAxis : StationToolSelection.BuildAxis;
            if (current.Kind == StationCellGestureKind.Wall) return PlanWall(worldRef, current, cursor);
            if (current.Kind == StationCellGestureKind.Delete) return PlanDelete(worldRef, current, cursor);
            if (current.Kind == StationCellGestureKind.ModuleRun) return PlanModuleRun(worldRef, current, cursor);
            if (current.Remove) {
                var frame = StationEditFrame.Create(worldRef.Index, anchor, target);
                var rect = current.Dragging
                    ? frame.Rectangle(z, current.Shift)
                    : new List<StationCellKey> { anchor };
                int removeAxis = StationEditFrame.RemovalAxis(worldRef.Index, anchor);
                var solid = new List<StationCellKey>();
                foreach (var cell in rect) {
                    if (worldRef.IsFloor(cell.X, cell.Y, cell.Z) &&
                        StationEditFrame.RemovalAxis(worldRef.Index, cell) == removeAxis) {
                        solid.Add(cell);
                    }
                }
                var check = new StationCellPreview {
                    Kind = "erase",
                    Cursor = cursor,
                    MatchCursorShape = true,
                    Length = current.Dragging ? frame.Dx : 1,
                    Width = current.Dragging ? frame.Dy : 1,
                };
                check.Check.Accepted.AddRange(solid);
                check.Check.Cells.AddRange(rect);
                return check;
            }
            if (current.Ceiling) {
                OrientedSpan(anchor, target, axis, out int cLen, out int cWid);
                var cells = current.Dragging
                    ? StationCellPlanner.RectCells(anchor, target, z, current.Shift, axis)
                    : new List<StationCellKey> { anchor };
                int ceilingBudget = OrientedDragCount(anchor, target, current.Shift, axis);
                if (current.Dragging && ceilingBudget > StationCellPlanner.MaxDragCells) {
                    var tooLarge = new StationCellPreview {
                        Kind = "ceiling",
                        Cursor = target,
                        BuildAxis = axis,
                        Notice = "over-limit",
                        OverLimit = true,
                        Length = cLen,
                        Width = cWid,
                    };
                    tooLarge.Check.Cells.AddRange(cells);
                    tooLarge.Check.Blocked.AddRange(cells);
                    return tooLarge;
                }
                var ceiling = CeilingPreview(worldRef, cells, axis);
                ceiling.Cursor = cursor;
                ceiling.Length = current.Dragging ? cLen : 1;
                ceiling.Width = current.Dragging ? cWid : 1;
                return ceiling;
            }
            if (current.IsCut) {
                // 半墙 / 薄墙角 / 三角: one piece per click, a ridge-locked line per drag — the
                // only axis read off the target, so a run can never turn across its own cut.
                bool canDragLine = current.Shape.Kind != StationShapeKind.CenterCorner;
                var side = current.Shape.Side;
                var line = current.Dragging && canDragLine
                    ? OrientedCutLine(anchor, target, z, side, axis)
                    : new List<StationCellKey> { anchor };
                int count = canDragLine ? OrientedCutCount(anchor, target, z, side, axis) : 1;
                if (current.Dragging && count > StationCellPlanner.MaxDragCells) {
                    var tooLarge = new StationCellPreview {
                        Kind = "cut",
                        Cursor = new StationCellKey(target.X, target.Y, z),
                        BuildAxis = axis,
                        Notice = "over-limit",
                        OverLimit = true,
                        Shape = current.Shape,
                    };
                    tooLarge.Check.Shape = current.Shape;
                    tooLarge.Check.Blocked.AddRange(line);
                    tooLarge.Check.Cells.AddRange(line);
                    return tooLarge;
                }
                OrientedSpan(anchor, target, axis, out int cutLen, out int cutWid);
                var cut = CutPreview(worldRef, line, current.Shape, axis);
                cut.Cursor = cursor;
                cut.Length = current.Dragging ? cutLen : 1;
                cut.Width = current.Dragging ? cutWid : 1;
                return cut;
            }
            OrientedSpan(anchor, target, axis, out int length, out int width);
            if (!current.Dragging) { length = 1; width = 1; }
            var cellsPlain = current.Dragging
                ? StationCellPlanner.RectCells(anchor, target, z, current.Shift, axis)
                : new List<StationCellKey> { anchor };
            int budget = OrientedDragCount(anchor, target, current.Shift, axis);
            if (current.Dragging && budget > StationCellPlanner.MaxDragCells) {
                var tooLarge = new StationCellPreview {
                    Kind = current.Dragging && current.AutoWalls ? "floor" : "add",
                    Cursor = target,
                    BuildAxis = axis,
                    Notice = "over-limit",
                    OverLimit = true,
                    Length = length,
                    Width = width,
                };
                tooLarge.Check.Cells.AddRange(cellsPlain);
                tooLarge.Check.Blocked.AddRange(cellsPlain);
                return tooLarge;
            }
            var add = new StationCellPreview {
                Kind = current.Dragging && current.AutoWalls ? "floor" : "add",
                Cursor = cursor,
                BuildAxis = axis,
                Length = length,
                Width = width,
            };
            add.Check = StationCellPlanner.CheckBlockCells(worldRef, cellsPlain, axis);
            return add;
        }

        /// <summary>The 墙 tool's plan: a storey-high run of columns, or the columns it lifts.</summary>
        static StationCellPreview PlanWall(StationCellEditWorld worldRef, StationCellGesture current,
            StationCellKey cursor) {
            var anchor = current.Anchor;
            var target = current.Target;
            int z = anchor.Z;
            if (current.Remove) {
                var frame = StationEditFrame.Create(worldRef.Index, anchor, target);
                var line = current.Dragging
                    ? frame.World(StationCellPlanner.StraightLineCells(frame.A, frame.B, z))
                    : new List<StationCellKey> { anchor };
                int removeAxis = StationEditFrame.RemovalAxis(worldRef.Index, anchor);
                var columns = StationCellPlanner.StoreyColumnsAt(worldRef, line, removeAxis);
                var previewOut = new StationCellPreview {
                    Kind = "delete",
                    Cursor = line.Count > 0 ? line[line.Count - 1] : cursor,
                    MatchCursorShape = true,
                    Length = current.Dragging ? frame.Dx : 1,
                    Width = current.Dragging ? frame.Dy : 1,
                };
                previewOut.Check.Accepted.AddRange(columns);
                return previewOut;
            }
            int buildAxis = StationToolSelection.BuildAxis;
            OrientedSpan(anchor, target, buildAxis, out int wallLen, out int wallWid);
            var runLine = current.Dragging
                ? StationCellPlanner.StraightLineCells(anchor, target, z, buildAxis)
                : new List<StationCellKey> { anchor };
            var courses = StationCellPlanner.StoreyWallRun(runLine, worldRef.LevelBase, worldRef.StoreyHeight, worldRef.Floors);
            if (courses.Count > StationCellPlanner.MaxDragCells) {
                var tooLarge = new StationCellPreview {
                    Kind = "wall",
                    Cursor = cursor,
                    BuildAxis = buildAxis,
                    Notice = "over-limit",
                    OverLimit = true,
                    Length = current.Dragging ? wallLen : 1,
                    Width = current.Dragging ? wallWid : 1,
                };
                tooLarge.Check.Shape = current.Shape;
                tooLarge.Check.Blocked.AddRange(courses);
                tooLarge.Check.Cells.AddRange(courses);
                return tooLarge;
            }
            var wallPreview = new StationCellPreview {
                Kind = "wall",
                Cursor = runLine.Count > 0 ? runLine[runLine.Count - 1] : cursor,
                BuildAxis = buildAxis,
                Check = current.Shape.IsFull ? StationCellPlanner.CheckBlockCells(worldRef, courses, buildAxis)
                    : StationCellPlanner.CheckCutCells(worldRef, courses, current.Shape, buildAxis),
                Shape = current.Shape,
                Length = current.Dragging ? wallLen : 1,
                Width = current.Dragging ? wallWid : 1,
            };
            if (current.Shape.IsFull && (buildAxis != 0 || (worldRef.Index?.PlanIndex != null && worldRef.Index.PlanIndex.HasPlans))) {
                var manual = StationManualWall.Plan(worldRef.Index, worldRef, runLine, buildAxis);
                wallPreview.ShapedTiles.AddRange(manual.Tiles);
                foreach (var hk in manual.Hidden) wallPreview.HiddenCells.Add(hk);
                wallPreview.Patch = manual.Patch;
            }
            return wallPreview;
        }

        /// <summary>
        /// The run tools' plan (plan 27 §5): the straight line of panels/equipment the release
        /// would lay (or lift), each cell resolved by the one candidate resolver — so a panel that
        /// meets a 闸机 or a reserved opening is refused by the same rules a single placement is.
        /// </summary>
        static StationCellPreview PlanModuleRun(StationCellEditWorld worldRef, StationCellGesture current,
            StationCellKey cursor) {
            var anchor = current.Anchor;
            var target = current.Target;
            if (current.Remove && current.GenericLineRemove) {
                var removePlan = StationModuleRuns.PlanGenericRemove(worldRef.Index, anchor, target,
                    current.Dragging, current.LineRemoveId, current.EraseAxis);
                OrientedSpan(anchor, target, current.EraseAxis, out int rLen, out int rWid);
                var removePreview = new StationCellPreview {
                    Kind = "run",
                    Cursor = cursor,
                    CursorFloor = cursor,
                    ShowCursor = current.ShowCursor,
                    RunPlan = removePlan,
                    Length = current.Dragging ? rLen : 1,
                    Width = current.Dragging ? rWid : 1,
                };
                if (string.Equals(removePlan.Reason, "over-limit", StringComparison.Ordinal)) {
                    removePreview.Notice = "over-limit";
                    removePreview.OverLimit = true;
                    return removePreview;
                }
                var removePatch = new StationCellPatch();
                foreach (var id in StationModuleTeardown.Expand(worldRef.Index, removePlan.RemoveIds)) {
                    if (!worldRef.Index.TryGetModule(id, out _)) continue;
                    if (removePatch.RemoveModuleIds.Contains(id)) continue;
                    removePatch.RemoveModuleIds.Add(id);
                    if (!removePlan.RemoveIds.Contains(id)) removePlan.RemoveIds.Add(id);
                    removePatch.Changed++;
                }
                removePreview.Check = StationModuleRuns.ToCheck(removePlan);
                removePreview.ModuleIds.AddRange(removePlan.RemoveIds);
                removePreview.Patch = removePatch;
                return removePreview;
            }
            if (!current.Remove && !current.Dragging && current.SingleClickPlan != null &&
                current.SettingsGeneration == StationToolSelection.SettingsGeneration) {
                var single = current.SingleClickPlan;
                var singlePlan = new StationModuleRunPlan {
                    Kind = "add",
                    EffectiveRotation = single.Candidate != null ? single.Candidate.Rotation : 0,
                    Step = 1,
                    Reason = single.Reason ?? "",
                };
                if (single.Ok && single.Candidate != null) {
                    var draft = single.Candidate.Clone();
                    draft.Id = StationModulePlacement.NextId(worldRef.Index, draft.Type);
                    StationAdPosters.RollFor(draft);
                    singlePlan.Accepted.Add(draft);
                    if (single.OppositeTv != null) {
                        var opposite = single.OppositeTv.Clone();
                        opposite.Id = StationModulePlacement.NextId(worldRef.Index, "tv", draft.Id);
                        StationAdPosters.RollFor(opposite);
                        singlePlan.Accepted.Add(opposite);
                    }
                    singlePlan.AcceptedCells.Add(anchor);
                } else {
                    singlePlan.Blocked.Add(anchor);
                    singlePlan.ColliderIds.AddRange(single.ColliderIds);
                }
                var singlePreview = new StationCellPreview {
                    Kind = "run",
                    Cursor = anchor,
                    CursorFloor = new StationCellKey(anchor.X, anchor.Y, anchor.Z - 1),
                    ShowCursor = current.ShowCursor,
                    RunPlan = singlePlan,
                    Check = StationModuleRuns.ToCheck(singlePlan),
                    Patch = StationModuleRuns.ToPatch(singlePlan),
                    Length = 1,
                    Width = 1,
                };
                return singlePreview;
            }
            var template = ResolveRunTemplate(current);
            var line = StationModuleRuns.RunSlots(worldRef.Index, template, anchor, target, current.Dragging,
                current.Remove, out _, out _);
            var lastSlot = line.Count > 0 ? line[line.Count - 1] : cursor;
            var cursorFloor = current.Remove
                ? new StationCellKey(lastSlot.X, lastSlot.Y, lastSlot.Z)
                : new StationCellKey(lastSlot.X, lastSlot.Y, lastSlot.Z - 1);
            OrientedSpan(anchor, target, template.Axis, out int runLen, out int runWid);
            var previewOut = new StationCellPreview {
                Kind = "run",
                Cursor = cursor,
                CursorFloor = cursorFloor,
                BuildAxis = template.Axis,
                ShowCursor = current.ShowCursor,
                Length = current.Dragging ? runLen : 1,
                Width = current.Dragging ? runWid : 1,
            };
            if (line.Count > StationModuleRuns.MaxRunCells) {
                previewOut.Notice = "over-limit";
                previewOut.OverLimit = true;
                previewOut.Check.Blocked.AddRange(line);
                previewOut.Check.Cells.AddRange(line);
                return previewOut;
            }
            var plan = StationModuleRuns.PlanRun(worldRef.Index, template, anchor, target, current.Dragging, current.Remove);
            current.LastEffectiveRotation = StationFootprints.NormRot(plan.EffectiveRotation);
            previewOut.RunPlan = plan;
            previewOut.Check = StationModuleRuns.ToCheck(plan);
            var patch = StationModuleRuns.ToPatch(plan);
            previewOut.Patch = patch;
            if (current.Remove) {
                // An erase run shows the pieces it lifts: every accepted cell is one panel going
                // away, so the red/blue split reads as "what this release does".
                previewOut.Check.Accepted.Clear();
                previewOut.Check.Accepted.AddRange(plan.AcceptedCells);
                previewOut.ModuleIds.AddRange(plan.RemoveIds);
            }
            return previewOut;
        }

        static StationPlacementRequest ResolveRunTemplate(StationCellGesture current) {
            if (current.Remove && current.Run != null) return current.Run;
            if (current.Run != null) {
                // Keep wall-face and stacked-curtain orientation metadata from press while following live R / lineSpacing edits.
                var live = current.Run;
                if (!live.HasWallLine && !live.LockStackRotation) {
                    int settingRot = StationToolSelection.SettingInt("rotation", current.LastSettingsRotation);
                    if (current.Dragging &&
                        StationModuleRuns.HasDefinedAxisDirection(live.ToolType) &&
                        settingRot != current.LastSettingsRotation) {
                        int delta = ((settingRot - current.LastSettingsRotation) % 4 + 4) % 4;
                        int from = current.HasManualRotation ? current.ManualRotation : current.LastEffectiveRotation;
                        current.ManualRotation = (from + delta) % 4;
                        current.HasManualRotation = true;
                        current.LastEffectiveRotation = current.ManualRotation;
                    }
                    current.LastSettingsRotation = settingRot;
                    live.ManualRotation = current.HasManualRotation;
                    live.Rotation = current.HasManualRotation ? current.ManualRotation : settingRot;
                }
                live.CalligraphyAxis = StationToolSelection.Setting("calligraphyAxis");
                live.CalligraphyEnglish = StationToolSelection.SettingBool("calligraphyEnglish");
                live.CalligraphyColour = StationToolSelection.Setting("calligraphyColour");
                live.LineSpacing = StationModuleRuns.ClampSpacing(StationToolSelection.SettingInt("lineSpacing", live.LineSpacing));
                live.TactileColour = StationToolSelection.Setting("tactileColour");
                live.ModuleAlign = StationToolSelection.Setting("moduleAlign");
                if (!live.HasWallLine && !live.LockStackRotation && !StationModuleFamilies.IsWallPalette(live.ToolType)) {
                    live.Axis = StationToolSelection.BuildAxis;
                }
                return live;
            }
            return RunTemplate();
        }

        /// <summary>The armed run's settings as one placement template (its hit is per cell).</summary>
        static StationPlacementRequest RunTemplate() {
            string toolType = StationToolSelection.Setting("moduleType");
            int width = StationToolSelection.SettingInt("width", 0);
            if (string.Equals(toolType, "curtain-wall", StringComparison.Ordinal)) {
                int cw = StationToolSelection.SettingInt("curtainWidth", 0);
                if (cw > 0) width = cw;
            } else if (string.Equals(toolType, "mirror", StringComparison.Ordinal)) {
                int mw = StationToolSelection.SettingInt("mirrorWidth", 0);
                if (mw > 0) width = mw;
            }
            return new StationPlacementRequest {
                ToolType = toolType,
                Variant = StationToolSelection.Setting("variant"),
                Rotation = StationToolSelection.SettingInt("rotation", 0),
                Axis = StationModuleFamilies.IsWallPalette(toolType) ? 0 : StationToolSelection.BuildAxis,
                Width = width,
                LineId = StationToolSelection.Setting("lineId"),
                CurtainHeight = StationToolSelection.SettingInt("curtainHeight", 4),
                MirrorHeight = StationToolSelection.SettingInt("mirrorHeight", 1),
                DoorHeight = StationToolSelection.SettingInt("doorHeight", 2),
                LineSpacing = StationModuleRuns.ClampSpacing(StationToolSelection.SettingInt("lineSpacing", 0)),
                PillarLength = StationToolSelection.SettingInt("pillarLength", StationPillarPlanning.DefaultLength),
                LightPosition = StationToolSelection.SettingInt("lightPosition", 0),
                GateDoor = StationToolSelection.Setting("gateDoor"),
                GateDir = StationToolSelection.Setting("gateDir"),
                ExitLightArrow = StationToolSelection.Setting("exitLightArrow"),
                LiftStyle = StationToolSelection.Setting("liftStyle"),
                BalustradeStyle = StationToolSelection.Setting("balustradeStyle"),
                TactileColour = StationToolSelection.Setting("tactileColour"),
                GuideExitId = StationToolSelection.Setting("guideExitId"),
                CalligraphyAxis = StationToolSelection.Setting("calligraphyAxis"),
                CalligraphyEnglish = StationToolSelection.SettingBool("calligraphyEnglish"),
                CalligraphyColour = StationToolSelection.Setting("calligraphyColour"),
                PsdEndHeight = StationToolSelection.Setting("psdEndHeight"),
                ModuleAlign = StationToolSelection.Setting("moduleAlign"),
                ModuleSpanAlign = StationToolSelection.Setting("moduleSpanAlign"),
            };
        }

        /// <summary>The 删除 tool's plan: the pieces it takes, or the blocks it digs.</summary>
        static StationCellPreview PlanDelete(StationCellEditWorld worldRef, StationCellGesture current,
            StationCellKey cursor) {
            if (current.HasModules) {
                var previewOut = new StationCellPreview { Kind = "delete", Cursor = cursor };
                if (current.LiftTrimEnd != StationLiftTrimEnd.None && current.ModuleIds.Count == 1 &&
                    worldRef.Index.TryGetModule(current.ModuleIds[0], out var liftMod) &&
                    liftMod != null && string.Equals(liftMod.Type, "lift", StringComparison.Ordinal)) {
                    previewOut.LiftTrimModuleId = liftMod.Id;
                    previewOut.LiftTrimEnd = current.LiftTrimEnd;
                    previewOut.LiftTrimDraft = StationLiftRules.ExtensionPreviewDraft(liftMod, current.LiftTrimEnd);
                    previewOut.ModuleIds.Add(liftMod.Id);
                    return previewOut;
                }
                foreach (var id in StationModuleTeardown.Expand(worldRef.Index, current.ModuleIds)) {
                    if (worldRef.Index.TryGetModule(id, out _)) previewOut.ModuleIds.Add(id);
                }
                if (previewOut.ModuleIds.Count == 0) previewOut.ModuleIds.AddRange(current.ModuleIds);
                return previewOut;
            }
            var anchor = current.Anchor;
            var target = current.Target;
            int z = anchor.Z;
            var frame = StationEditFrame.Create(worldRef.Index, anchor, target);
            List<StationCellKey> rect;
            int length, width;
            if (current.HasVerticalFace) {
                rect = current.Dragging
                    ? frame.Vertical(current.VerticalFace, current.Shift)
                    : new List<StationCellKey> { anchor };
                bool fixedX = current.VerticalFace == StationFace.E || current.VerticalFace == StationFace.W;
                length = current.Dragging ? (fixedX ? frame.Dy : frame.Dx) : 1;
                width = current.Dragging ? Math.Abs(target.Z - anchor.Z) + 1 : 1;
            } else {
                rect = current.Dragging
                    ? frame.Rectangle(z, current.Shift)
                    : new List<StationCellKey> { anchor };
                length = current.Dragging ? frame.Dx : 1;
                width = current.Dragging ? frame.Dy : 1;
            }
            int removeAxis = StationEditFrame.RemovalAxis(worldRef.Index, anchor);
            var previewErase = new StationCellPreview {
                Kind = "erase",
                Cursor = cursor,
                MatchCursorShape = true,
                Length = length,
                Width = width,
            };
            previewErase.Check.Cells.AddRange(rect);
            foreach (var cell in rect) {
                if (worldRef.IsFloor(cell.X, cell.Y, cell.Z) &&
                    StationEditFrame.RemovalAxis(worldRef.Index, cell) == removeAxis) {
                    previewErase.Check.Accepted.Add(cell);
                }
            }
            return previewErase;
        }

        static StationCellPreview CutPreview(StationCellEditWorld worldRef, List<StationCellKey> cells,
            StationCellShape shape, int buildAxis = 0) {
            return new StationCellPreview {
                Kind = "cut",
                Cursor = cells.Count > 0 ? cells[0] : default,
                BuildAxis = buildAxis,
                Check = StationCellPlanner.CheckCutCells(worldRef, cells, shape, buildAxis),
                Shape = shape,
            };
        }

        static StationCellPreview CeilingPreview(StationCellEditWorld worldRef, List<StationCellKey> cells, int buildAxis = 0) {
            return new StationCellPreview {
                Kind = "ceiling",
                Cursor = cells.Count > 0 ? cells[0] : default,
                BuildAxis = buildAxis,
                Check = StationCellPlanner.CheckBlockCells(worldRef, cells, buildAxis),
            };
        }

        /// <summary>
        /// Rebuild the ghost the pointer already aims at: `R`/`Tab`, a new tool, a changed
        /// setting, a view or camera change and a commit all move what the still pointer is
        /// over, and nothing else would redraw it.
        ///
        /// It resolves the **same** fresh ray and the same full hit a pointer move would
        /// (plan 28 §2), rather than re-planning against a cached coordinate: a camera move, a
        /// storey switch or a tool returning to 方块 must land the ghost where the click would
        /// land, including when no pointer move ever arrives after the change.
        /// </summary>
        public static bool RefreshHover(StationGameHost host) {
            if (host == null || !host.IsLoaded) return false;
            if (!StationPointerRouter.CellToolActive) return false;
            StationEditScene.ResolveView(host, out _, out var camera, out var activeLevel, out var visibility);
            var worldRef = World(host);
            if (camera == null || worldRef == null) return false;
            if (StationEditSession.HasPointer) {
                var ray = camera.ScreenPointToRay(StationEditSession.PointerScreen());
                // The stationary refresh evaluates exactly the plane the live move would
                // (plan 29 §1), so a camera/storey change over the void lands the same ghost.
                var hit = StationEditScene.PickRay(host, host.Coordinator?.World, camera, ray, activeLevel, visibility,
                    StationPointerRouter.NeedsWorkPlane(StationToolSelection.Active), out _, out _);
                if (hit != null) {
                    Aim(host, hit, StationEditSession.Pointer);
                    StationEditSession.Cells = preview;
                    return true;
                }
                Miss();
                return false;
            }
            // No pointer in the stage (the shell parked it): re-plan the cached cell so the
            // settings change still reaches the published plan, but draw nothing.
            if (gesture != null || !hasHover || hoverRevision != host.CurrentRevision) return false;
            preview = HoverPreview(worldRef, null, StationCellToolSettings.Read());
            StationEditSession.Cells = preview;
            return true;
        }

        /// <summary>
        /// The pointer resolved no surface at all (off the station, past the skybox): the
        /// reference's `cancelPreview` drops what was drawn while a held gesture keeps its
        /// anchor, so no stale ghost promises an edit the pointer is no longer aiming at.
        /// </summary>
        public static void Miss() {
            if (gesture == null) {
                hasHover = false;
                preview = new StationCellPreview();
            }
            StationEditSession.Cells = null;
        }

        // ----------------------------------------------------------------- release

        /// <summary>
        /// Commit the gesture's plan. Returns false with a reason when the release is not a
        /// cell edit (a miss with nothing aimed, a stale press, an over-limit drag).
        /// </summary>
        public static bool Finish(StationGameHost host, StationSceneHit hit, StationPointerEvent pointer,
            out string code, out string reason, string commandId = null, Ray ray = default) {
            using var sample = StationEditProfiling.Measure("StationEdit.CellFinish");
            code = null;
            reason = null;
            var current = gesture;
            gesture = null;
            if (current == null) { reason = "no-gesture"; return false; }
            if (host == null || !host.IsLoaded) { reason = "no-session"; return false; }
            if (current.Revision != host.CurrentRevision) {
                // The station moved under the press (an undo, another client): the release must
                // not apply a plan built against a document that no longer exists.
                preview = new StationCellPreview();
                reason = "stale-revision";
                return false;
            }
            var worldRef = World(host);
            if (worldRef == null) { reason = "no-session"; return false; }
            // The release's own aim decides `dragging`: the reference re-tests held time and
            // travel at the release, not at the last move, so a slow click that never moved is
            // still one cell.
            current.Dragging = IsDeliberate(current, pointer);
            if (current.Kind == StationCellGestureKind.Block) {
                var target = ResolveBlockDragTarget(worldRef, current, hit, ray);
                if (target.HasValue) current.Target = target.Value;
            } else if (current.Kind == StationCellGestureKind.Wall) {
                var wallAim = hit != null
                    ? WallTarget(worldRef, hit, current.Remove, WantsWorkPlane(current.Tool),
                        StationToolSelection.BuildAxis, StationCellToolSettings.Read().WallSnapCycle)
                    : null;
                if (!wallAim.HasValue && current.Remove &&
                    TryRayHorizontalCell(ray, current.Anchor.Z + 1f, current.Anchor.Z, out var projectedWall)) {
                    wallAim = projectedWall;
                }
                if (wallAim.HasValue) current.Target = wallAim.Value;
            } else if (current.Kind == StationCellGestureKind.Delete && !current.Sweep) {
                var deleteAim = hit != null ? AnchorFor(hit, true) : null;
                if (!deleteAim.HasValue &&
                    TryRayHorizontalCell(ray, current.Anchor.Z + 1f, current.Anchor.Z, out var projectedDelete)) {
                    deleteAim = projectedDelete;
                }
                if (deleteAim.HasValue) current.Target = deleteAim.Value;
            } else if (current.Kind == StationCellGestureKind.ModuleRun) {
                var runAim = ModuleRunTargetFor(current, hit, ray);
                if (runAim.HasValue) current.Target = runAim.Value;
            }
            if (current.Kind == StationCellGestureKind.Delete && current.Sweep) {
                // The release is one final segment past the last delivered move: a fast drag
                // must take the pieces it crossed on the way to the release, not only the ones
                // an intermediate `pointer.move` happened to pass over.
                var finishModule = hit?.EquipmentModule(worldRef.Index);
                if (finishModule != null && MatchesSweep(current, finishModule)) {
                    CollectModule(current, finishModule.Id);
                }
                SweepScreenPath(host, worldRef, current, pointer);
                current.LastAimX = pointer.X;
                current.LastAimY = pointer.Y;
                current.HasLastAim = true;
            }
            var plan = Plan(worldRef, current);
            preview = plan;
            StationEditSession.Cells = plan;
            if (plan.OverLimit) { reason = "over-limit"; return false; }
            StationCellPatch patch;
            if (plan.Patch != null) {
                patch = plan.Patch;
                if (current.Kind == StationCellGestureKind.ModuleRun && !patch.HasWork) {
                    reason = !string.IsNullOrEmpty(plan.Check.Reason) ? plan.Check.Reason : "nothing-to-do";
                    return false;
                }
            } else if (current.Kind == StationCellGestureKind.ModuleRun) {
                var runTemplate = ResolveRunTemplate(current);
                var runPlan = StationModuleRuns.PlanRun(worldRef.Index, runTemplate,
                    current.Anchor, current.Target, current.Dragging, current.Remove);
                patch = StationModuleRuns.ToPatch(runPlan);
                if (!patch.HasWork) {
                    reason = runPlan.Reason.Length > 0 ? runPlan.Reason : "nothing-to-do";
                    return false;
                }
            } else if (current.Kind == StationCellGestureKind.Wall) {
                int wallAxis = StationToolSelection.BuildAxis;
                var line = current.Dragging
                    ? StationCellPlanner.StraightLineCells(current.Anchor, current.Target, current.Anchor.Z, wallAxis)
                    : new List<StationCellKey> { current.Anchor };
                patch = current.Shape.IsFull
                    ? StationCellPlanner.PlanWalls(worldRef, line, null, 0, wallAxis)
                    : StationCellPlanner.PlanCut(worldRef,
                        StationCellPlanner.StoreyWallRun(line, worldRef.LevelBase, worldRef.StoreyHeight, worldRef.Floors), current.Shape, wallAxis);
            } else if (current.Kind == StationCellGestureKind.Delete) {
                if (current.Sweep) {
                    if (current.LiftTrimEnd != StationLiftTrimEnd.None && current.ModuleIds.Count == 1 &&
                        host.Index.TryGetModule(current.ModuleIds[0], out var trimLift) &&
                        trimLift != null && string.Equals(trimLift.Type, "lift", StringComparison.Ordinal)) {
                        if (!StationLiftTool.TryCommitTrim(host, trimLift,
                                bottom: current.LiftTrimEnd == StationLiftTrimEnd.Bottom,
                                commandId, out code, out reason)) {
                            return false;
                        }
                        preview = new StationCellPreview();
                        StationEditSession.Cells = null;
                        hasHover = false;
                        return true;
                    }
                    // The ids the **preview actually collected**, plus the dependent records
                    // that cannot stand without them (a 站名 hung on a removed post), in one
                    // patch: one revision and one undo frame for the whole sweep (plan 30 §2).
                    // A `platform-edge` strips only its physical screen (`cfg.psd = "none"`) and
                    // records the side on its parent track (`Equipment.ts:removeModule` §5.9).
                    patch = new StationCellPatch();
                    var seenRemoved = new HashSet<string>(StringComparer.Ordinal);
                    foreach (var id in StationModuleTeardown.Expand(host.Index, current.ModuleIds)) {
                        if (!host.Index.TryGetModule(id, out var targetMod) || targetMod == null) continue;
                        AppendModuleRemoval(host.Index, targetMod, patch, seenRemoved);
                    }
                    if (!patch.HasWork && patch.RemoveModuleIds.Count == 0) { reason = "nothing-to-do"; return false; }
                } else {
                    reason = "nothing-to-do";
                    return false;
                }
            } else if (plan.Kind == "cut") {
                if (plan.Check.Accepted.Count == 0) { reason = PlacementRefusalReason(plan.Check); return false; }
                patch = StationCellPlanner.PlanCut(worldRef, plan.Check.Accepted, current.Shape, StationToolSelection.BuildAxis);
            } else if (plan.Kind == "ceiling") {
                if (plan.Check.Accepted.Count == 0) { reason = PlacementRefusalReason(plan.Check); return false; }
                patch = StationCellPlanner.PlanSuspendedCeiling(worldRef, plan.Check.Accepted, StationToolSelection.BuildAxis);
            } else {
                if (plan.Check.Accepted.Count == 0) { reason = PlacementRefusalReason(plan.Check); return false; }
                patch = StationCellPlanner.PlanAddCells(worldRef, plan.Check.Accepted, StationToolSelection.BuildAxis);
            }
            if (!patch.HasWork && patch.RemoveModuleIds.Count == 0) {
                // An erase that changed nothing is the one true no-op. A placement that laid
                // nothing must still name the cell's own verdict (`equipment`, `opening`,
                // `track`) — or say a block is already there — because `nothing-to-do` reads as
                // "nothing to remove" in the shell and belongs to the erase tools only.
                reason = plan.Kind == "erase" ? "nothing-to-do" : PlacementRefusalReason(plan.Check);
                return false;
            }
            if (!StationEditSession.TryApplyCells(host, patch, plan.Kind, commandId, out _, out code)) {
                reason = code;
                return false;
            }
            preview = new StationCellPreview();
            StationEditSession.Cells = null;
            // A committed gesture leaves the pointer over the cell it just built, so the next
            // hover re-aims from the committed geometry instead of the old ghost.
            hasHover = false;
            return true;
        }

        /// <summary>
        /// The refusal a placement publishes when its candidate list holds nothing: the
        /// cell's own block verdict (`equipment`, `opening`, `track`), or `occupied` when the
        /// cell already holds a block / the street. Never `nothing-to-do` — that code reads as
        /// "nothing to remove" in the shell and belongs to the erase tools only.
        /// </summary>
        static string PlacementRefusalReason(StationCellCheck check) =>
            check != null && !string.IsNullOrEmpty(check.Reason) ? check.Reason : "occupied";

        /// <summary>
        /// Append one placed module's full tool-owned teardown into <paramref name="patch"/>:
        /// tracks strip their derived platform-edge screens, bridge piers and tunnel shells;
        /// facility rooms strip their auto-furniture and shop walls; non-block stairs drop
        /// legacy landings; platform-edge screens strip only their physical PSD (`cfg.psd = "none"`).
        /// </summary>
        internal static void AppendModuleRemoval(StationIndex index, StationModuleRecord targetMod,
            StationCellPatch patch, HashSet<string> seenRemoved = null) {
            if (index == null || targetMod == null || patch == null) return;
            seenRemoved ??= new HashSet<string>(StringComparer.Ordinal);
            void AddId(string id) {
                if (string.IsNullOrEmpty(id) || !seenRemoved.Add(id)) return;
                if (!patch.RemoveModuleIds.Contains(id)) {
                    patch.RemoveModuleIds.Add(id);
                    patch.Changed++;
                }
            }
            if (string.Equals(targetMod.Type, "platform-edge", StringComparison.Ordinal)) {
                if (!seenRemoved.Contains(targetMod.Id)) {
                    StationRailPlanner.PlanRemovePsd(index, targetMod, patch);
                }
                return;
            }
            if (string.Equals(targetMod.Type, "track", StringComparison.Ordinal)) {
                var railRemoval = StationRailPlanner.PlanRemoval(index, targetMod.Id);
                foreach (var removeId in StationModuleTeardown.Expand(index, railRemoval.RemoveModuleIds)) AddId(removeId);
                foreach (var write in StationTunnelShell.Strip(index, targetMod.Id)) patch.Add(write);
                return;
            }
            if (StationFacilityRules.IsFacility(targetMod.Type)) {
                var roomRemoval = StationFacilityPlanner.PlanRemoval(index, targetMod.Id);
                foreach (var removeId in StationModuleTeardown.Expand(index, roomRemoval.Removes)) AddId(removeId);
                foreach (var cell in roomRemoval.DropCells) patch.Add(StationCellWrite.Drop(cell));
                return;
            }
            if (string.Equals(targetMod.Type, "stair", StringComparison.Ordinal) && !targetMod.Config.Bool("block")) {
                AddId(targetMod.Id);
                foreach (var drop in StationRampCarve.PlanLegacyLandingCleanup(index, targetMod)) {
                    patch.Add(StationCellWrite.Drop(drop));
                }
                return;
            }
            AddId(targetMod.Id);
        }

        /// <summary>Drop the gesture and its ghost (Escape, a right tap, a leave, a world change).</summary>
        public static void Cancel() {
            gesture = null;
            preview = new StationCellPreview();
            StationEditSession.Cells = null;
        }

        /// <summary>A pointer leave parks the ghost but keeps a carried gesture's aim.</summary>
        public static void Leave() {
            if (gesture != null) return;
            hasHover = false;
            preview = new StationCellPreview();
            StationEditSession.Cells = null;
        }

        /// <summary>Publish the aimed preview into the session snapshot (after each event).</summary>
        public static void Publish() {
            StationEditSession.Cells = HasGesture || preview.HasPlan ? preview : null;
        }
    }

    /// <summary>`pointerInput.ts`'s modifier bit for Shift.</summary>
    public static class StationPointerModifiers {
        public const int Alt = 1;
        public const int Ctrl = 2;
        public const int Meta = 4;
        public const int Shift = 8;
    }

    /// <summary>The cell tools' settings, read from the committed <c>tool.set</c> payload.</summary>
    public readonly struct StationCellToolSettings {
        public readonly bool HalfWall;
        public readonly bool HalfCorner;
        public readonly bool HalfWallCenter;
        public readonly bool Triangles;
        public readonly StationTriangleKind TriKind;
        public readonly int WallSnapCycle;
        public readonly bool AutoWalls;
        public readonly bool SuspendedCeiling;

        StationCellToolSettings(bool halfWall, bool halfCorner, bool halfWallCenter, bool triangles, StationTriangleKind triKind,
            int cycle, bool autoWalls, bool suspendedCeiling) {
            HalfWall = halfWall; HalfCorner = halfCorner; HalfWallCenter = halfWallCenter; Triangles = triangles; TriKind = triKind;
            WallSnapCycle = cycle; AutoWalls = autoWalls; SuspendedCeiling = suspendedCeiling;
        }

        /// <summary>The four cut sides in the reference's clockwise order A=N, B=E, C=S, D=W.</summary>
        public static readonly StationWallSide[] Sides = {
            StationWallSide.N, StationWallSide.E, StationWallSide.S, StationWallSide.W,
        };

        /// <summary>
        /// The piece a click lays in a cut mode, or <see cref="StationCellShape.Full"/> for
        /// whole blocks (`geometry/walls.ts:cutShapeFor`). Every cut piece uses an **absolute**
        /// side, so a neighbour or the pointer's position never changes the chosen direction.
        /// </summary>
        public StationCellShape Shape {
            get {
                var side = Sides[((WallSnapCycle % 4) + 4) % 4];
                if (HalfWall) {
                    if (HalfWallCenter) {
                        return HalfCorner
                            ? StationCellShape.CenterCorner()
                            : StationCellShape.CenterHalf(side == StationWallSide.E || side == StationWallSide.W);
                    }
                    return HalfCorner ? StationCellShape.Corner(side) : StationCellShape.Half(side);
                }
                if (Triangles) return StationCellShape.Wedge(TriKind, side);
                return StationCellShape.Full;
            }
        }

        public static StationCellToolSettings Read() {
            var triKind = StationToolSelection.Setting("triKind");
            var align = StationToolSelection.Setting("halfWallAlign");
            return new StationCellToolSettings(
                StationToolSelection.SettingBool("halfWall"),
                StationToolSelection.SettingBool("halfCorner"),
                string.Equals(align, "center", StringComparison.Ordinal),
                StationToolSelection.SettingBool("triangles"),
                triKind switch {
                    "lower" => StationTriangleKind.Lower,
                    "plan" => StationTriangleKind.Plan,
                    _ => StationTriangleKind.Upper,
                },
                StationToolSelection.SettingInt("wallSnapCycle", 0),
                StationToolSelection.SettingBool("autoWalls"),
                StationToolSelection.SettingBool("suspendedCeiling"));
        }
    }

    /// <summary>
    /// The carve's reserved openings, injected into the pure planner (plan 27 §3: "the exact
    /// ramp cut/retained-wedge rules"). `Metro.Build` cannot reference `Metro.View`, where the
    /// carve tables live, so this adapter is the one seam.
    /// </summary>
    public sealed class StationCellReservations : IStationPreparedReservations {
        readonly StationIndex index;
        readonly Metro.View.StationRampOpenings.PreparedRampOpenings prepared;

        public StationCellReservations() { }

        public StationCellReservations(StationIndex index)
            : this(index, Metro.View.StationRampOpenings.PrepareOpenings(index)) { }

        StationCellReservations(StationIndex index, Metro.View.StationRampOpenings.PreparedRampOpenings prepared) {
            this.index = index;
            this.prepared = prepared;
        }

        public IStationPreparedReservations Bind(StationIndex nextIndex) {
            if (nextIndex == null) return this;
            if (ReferenceEquals(index, nextIndex) && prepared != null) return this;
            return new StationCellReservations(nextIndex, Metro.View.StationRampOpenings.PrepareOpenings(nextIndex));
        }

        public IStationPreparedReservations WithDelta(StationIndex nextIndex, StationIndexDelta delta) {
            if (nextIndex == null) return this;
            if (prepared == null || delta == null) return Bind(nextIndex);
            bool rampTouched = false;
            for (int i = 0; i < delta.RemovedModules.Count && !rampTouched; i++) {
                var oldMod = index?.GetModule(delta.RemovedModules[i]);
                if (IsRampOrExit(oldMod?.Type)) rampTouched = true;
            }
            for (int i = 0; i < delta.ChangedModules.Count && !rampTouched; i++) {
                var nextMod = delta.ChangedModules[i];
                var oldMod = index?.GetModule(nextMod.Id);
                if (IsRampOrExit(nextMod.Type) || IsRampOrExit(oldMod?.Type)) rampTouched = true;
            }
            return rampTouched
                ? new StationCellReservations(nextIndex, Metro.View.StationRampOpenings.PrepareOpenings(nextIndex))
                : new StationCellReservations(nextIndex, prepared);
        }

        public IStationPreparedReservations WithoutModules(HashSet<string> removedModuleIds) {
            if (removedModuleIds == null || removedModuleIds.Count == 0 || index == null) return this;
            bool rampTouched = false;
            foreach (var id in removedModuleIds) {
                var m = index.GetModule(id);
                if (IsRampOrExit(m?.Type)) { rampTouched = true; break; }
            }
            return rampTouched
                ? new StationCellReservations(index, Metro.View.StationRampOpenings.PrepareOpenings(index, removedModuleIds))
                : this;
        }

        public HashSet<StationCellKey> OpeningsAt(int z) =>
            prepared != null ? prepared.AtLevel(z) : new HashSet<StationCellKey>();

        public bool IsOpeningAt(int x, int y, int z, int axis) =>
            prepared != null && prepared.IsOpeningAt(x, y, z, axis);

        public HashSet<StationCellKey> OpeningsAtLevel(int z, IReadOnlyList<StationModuleRecord> modules) =>
            Metro.View.StationRampOpenings.RampOpeningsAtLevel(modules, z);

        static bool IsRampOrExit(string type) =>
            type == "exit" || type == "stair" || type == "escalator" || type == "lift";
    }
}

using System;
using System.Collections.Generic;
using Metro.Sim;

namespace Metro.Build {
    /// <summary>
    /// A module being placed or carried, before it reaches the save. It mirrors the
    /// authored v1 record — type, anchor, turn, run dimensions, the flattened
    /// <c>cfg</c> — so the same value drives the ghost, the refusal and the commit
    /// (plan 16 §1.4: "preview and commit pass one candidate").
    ///
    /// The document layer owns the JSON: this type keeps scalars as their save text
    /// (exactly what <see cref="ModuleConfig"/> reads) and arrays/objects as raw JSON,
    /// flagged in <see cref="JsonKeys"/>, so <c>Metro.Build</c> stays free of Newtonsoft.
    /// </summary>
    public sealed class StationEditDraft {
        public string Id = "";
        public string Type = "";
        public int X;
        public int Y;
        public int Z;
        public double? ExactZ;
        public int Rotation;
        /// <summary>Optional exact fractional rotation (quarter-turns) for angled tracks/edges.</summary>
        public double? ExactRotation;
        /// <summary>Fine orientation angle in degrees `[0, 89]` for freestanding fixtures.</summary>
        public int Axis;
        /// <summary>Sub-cell anchor offset for angled rails and oriented fittings.</summary>
        public bool HasRailOffset;
        public double RailOffsetX;
        public double RailOffsetY;
        /// <summary>Turnout diversion metadata for curved track branches.</summary>
        public Metro.Sim.TrackDiversion Diversion;
        /// <summary>Open trench side (`1` or `-1`) for stock rails adjoining a turnout; `0` otherwise.</summary>
        public int JunctionSide;
        public int Width = 1;
        public int Depth = 1;
        public int Height = 1;
        public bool CeilingAnchored;
        public StationPoint? From;
        public StationPoint? To;
        /// <summary>Authored <c>h</c> of a hanging panel (a 站名's printed height), 0 when absent.</summary>
        public double PanelHeight;
        /// <summary>A floor-mark's <c>cfg.offset</c>, metres.</summary>
        public double OffsetX;
        public double OffsetY;
        /// <summary>The placed record this draft moved, for a carried piece; empty for a fresh one.</summary>
        public string SourceId = "";
        /// <summary>Scalar `cfg` values, in save text (`"true"`, `"2"`, `"steel-1"`).</summary>
        public readonly Dictionary<string, string> Config = new Dictionary<string, string>(StringComparer.Ordinal);
        /// <summary>Keys in <see cref="Config"/> whose text is a raw JSON array/object.</summary>
        public readonly HashSet<string> JsonKeys = new HashSet<string>(StringComparer.Ordinal);

        public string Text(string key) => Config.TryGetValue(key, out var value) ? value : "";
        public bool Bool(string key, bool fallback = false) {
            var text = Text(key);
            if (text.Length == 0) return fallback;
            if (string.Equals(text, "true", StringComparison.OrdinalIgnoreCase)) return true;
            if (string.Equals(text, "false", StringComparison.OrdinalIgnoreCase)) return false;
            return fallback;
        }
        public double Number(string key, double fallback = 0) =>
            double.TryParse(Text(key), System.Globalization.NumberStyles.Float,
                System.Globalization.CultureInfo.InvariantCulture, out var value) ? value : fallback;
        public void Set(string key, string value) { Config[key] = value ?? ""; JsonKeys.Remove(key); }
        public void SetJson(string key, string json) { Config[key] = json ?? ""; JsonKeys.Add(key); }
        public void Set(bool value, string key) => Set(key, value ? "true" : "false");
        public void Set(int value, string key) => Set(key, value.ToString(System.Globalization.CultureInfo.InvariantCulture));

        public double EffectiveRotation => Metro.Sim.StationBlockAxis.ModuleRot(ExactRotation ?? Rotation, Axis);
        public int EffectiveAxisDegrees => Metro.Sim.StationBlockAxis.ModuleAxisDegrees(ExactRotation ?? Rotation, Axis);

        public void ApplyOrientedAnchor(int x, int y, int axis) {
            X = x;
            Y = y;
            Metro.Sim.StationBlockAxis.OrientedModuleAnchor(x, y, axis, out HasRailOffset, out RailOffsetX, out RailOffsetY, out Axis);
        }

        public StationEditDraft Clone() {
            var copy = new StationEditDraft {
                Id = Id, Type = Type, X = X, Y = Y, Z = Z, ExactZ = ExactZ,
                Rotation = Rotation, ExactRotation = ExactRotation, Axis = Axis,
                HasRailOffset = HasRailOffset, RailOffsetX = RailOffsetX, RailOffsetY = RailOffsetY,
                Diversion = Diversion, JunctionSide = JunctionSide,
                Width = Width, Depth = Depth, Height = Height, CeilingAnchored = CeilingAnchored,
                From = From, To = To, PanelHeight = PanelHeight, OffsetX = OffsetX, OffsetY = OffsetY,
                SourceId = SourceId,
            };
            foreach (var pair in Config) copy.Config[pair.Key] = pair.Value;
            foreach (var key in JsonKeys) copy.JsonKeys.Add(key);
            return copy;
        }

        public override string ToString() => Type + " " + Id + " at " + X + "," + Y + "," + Z + " rot " + Rotation;
    }

    /// <summary>
    /// The whole-cell hit one pointer event resolved, in document axes. Port of
    /// <c>render/pickCell.ts</c>: <see cref="Cell"/> is the block the drawn surface
    /// belongs to and <see cref="Place"/> is the neighbouring cell a placement
    /// against that surface takes.
    /// </summary>
    public readonly struct StationPlacementHit {
        readonly bool hasCell;

        public StationPlacementHit(int x, int y, int z, int px, int py, int pz, bool solid,
            StationPoint point, double surfaceZ)
            : this(x, y, z, px, py, pz, solid, point, surfaceZ,
                (px != x || py != y || pz != z) ? new StationPoint(px - x, py - y, pz - z) : new StationPoint(0, 0, 1)) {
        }

        public StationPlacementHit(int x, int y, int z, int px, int py, int pz, bool solid,
            StationPoint point, double surfaceZ, StationPoint normal) {
            hasCell = true;
            X = x; Y = y; Z = z; PlaceX = px; PlaceY = py; PlaceZ = pz;
            Solid = solid; Point = point; SurfaceZ = surfaceZ; Normal = normal;
        }

        public int X { get; }
        public int Y { get; }
        public int Z { get; }
        public int PlaceX { get; }
        public int PlaceY { get; }
        public int PlaceZ { get; }
        public bool Solid { get; }
        /// <summary>The world hit point in document metres, for a mark's sub-cell aim.</summary>
        public StationPoint Point { get; }
        /// <summary>The hit surface's elevation (the block's top for a top hit).</summary>
        public double SurfaceZ { get; }
        /// <summary>The axis-snapped outward face step (`render/pickCell.ts:faceStep`).</summary>
        public StationPoint Normal { get; }
        public bool HasCell => hasCell;
        public static StationPlacementHit None => default;

        /// <summary>
        /// Snap an arbitrary geometric surface normal to its dominant cell axis (`render/pickCell.ts:faceStep`).
        /// </summary>
        public static void FaceStep(StationPoint normal, out int stepX, out int stepY, out int stepZ) {
            double ax = Math.Abs(normal.X), ay = Math.Abs(normal.Y), az = Math.Abs(normal.Z);
            if (az >= ax && az >= ay) {
                stepX = 0; stepY = 0; stepZ = normal.Z >= 0 ? 1 : -1;
                return;
            }
            if (ax >= ay) {
                stepX = normal.X >= 0 ? 1 : -1; stepY = 0; stepZ = 0;
                return;
            }
            stepX = 0; stepY = normal.Y >= 0 ? 1 : -1; stepZ = 0;
        }

        /// <summary>
        /// Build a placement hit directly from an authored cell face record (`cellKey` + `face`),
        /// keeping the face's exact cell rather than reconstructing it by stepping inside.
        /// </summary>
        public static StationPlacementHit FromCellFace(int x, int y, int z, int stepX, int stepY, int stepZ,
            bool solid, StationPoint point) {
            double surfaceZ = stepZ > 0 ? z + 1 : point.Z;
            return new StationPlacementHit(x, y, z, x + stepX, y + stepY, z + stepZ, solid, point, surfaceZ,
                new StationPoint(stepX, stepY, stepZ));
        }

        /// <summary>
        /// Port of <c>render/pickCell.ts:pickCells</c> from a hit point and geometric triangle normal:
        /// steps a hair inside along the un-snapped geometric normal to identify the host cell, then
        /// snaps the placement step to the dominant axis.
        /// </summary>
        public static StationPlacementHit FromNormal(StationPoint point, StationPoint normal, bool solid) {
            const double inside = 0.02;
            double len = Math.Sqrt(normal.X * normal.X + normal.Y * normal.Y + normal.Z * normal.Z);
            if (len <= 1e-9) {
                normal = new StationPoint(0, 0, 1);
                len = 1.0;
            }
            int x = (int)Math.Floor(point.X - normal.X / len * inside);
            int y = (int)Math.Floor(point.Y - normal.Y / len * inside);
            int z = (int)Math.Floor(point.Z - normal.Z / len * inside);
            FaceStep(normal, out var stepX, out var stepY, out var stepZ);
            double surfaceZ = stepZ > 0 ? z + 1 : point.Z;
            return new StationPlacementHit(x, y, z, x + stepX, y + stepY, z + stepZ, solid, point, surfaceZ,
                new StationPoint(stepX, stepY, stepZ));
        }

        /// <summary>
        /// The whole cells a solid hit names, from the hit point and the face step. The
        /// block is read a hair inside the surface, then the placement step is applied to
        /// whole cells only (<c>pickCells</c>); a fraction never reaches a tool.
        /// </summary>
        public static StationPlacementHit FromSurface(StationPoint point, int stepX, int stepY, int stepZ, bool solid) {
            const double inside = 0.02;
            double len = Math.Sqrt(stepX * stepX + stepY * stepY + stepZ * stepZ);
            if (len <= 0) len = 1;
            int x = (int)Math.Floor(point.X - stepX / len * inside);
            int y = (int)Math.Floor(point.Y - stepY / len * inside);
            int z = (int)Math.Floor(point.Z - stepZ / len * inside);
            double surfaceZ = stepZ > 0 ? z + 1 : point.Z;
            return new StationPlacementHit(x, y, z, x + stepX, y + stepY, z + stepZ, solid, point, surfaceZ,
                new StationPoint(stepX, stepY, stepZ));
        }
    }

    /// <summary>What a tool asks the resolver: the pointer hit, the tool's settings and, for a move, the carried record.</summary>
    public sealed class StationPlacementRequest {
        /// <summary>The palette/type id the tool would place (`bench-steel-1`, `fence`, …).</summary>
        public string ToolType = "";
        public string Variant = "";
        /// <summary>The turn the player chose (R), in document quarter turns.</summary>
        public int Rotation;
        /// <summary>Session build orientation angle in degrees (`0..89`) for freestanding pieces.</summary>
        public int Axis;
        /// <summary>
        /// Run width cells for the families whose palette cycles it. Zero means "the
        /// palette id decides": a bench id already names its 1 m or 2 m run, so a caller
        /// that omits the width must not override it.
        /// </summary>
        public int Width;
        public int ExitWidth;
        public string LineId = "";
        public StationPlacementHit Hit = StationPlacementHit.None;
        /// <summary>The record a 移动 carries; null for a fresh placement.</summary>
        public StationModuleRecord Carried;
        /// <summary>The rectangular light's in-cell position, when set by the current tool or carry.</summary>
        public int? LightPosition;
        /// <summary>The carried record's document index (its own cfg travels unchanged).</summary>
        public int CarriedRotation;
        /// <summary>A fresh id for a placement; the carried id for a move.</summary>
        public string Id = "";
        /// <summary>
        /// The ramp a fresh exit was dropped on (the source's `pickSnapRamp` result,
        /// `EquipmentTool.buildPlacementModule`'s `targetRamp`). Empty when the pointer hit
        /// no supported ramp; `Resolve` then keeps the unsnapped candidate, exactly as
        /// `snapExitToRamp(mod, targetRamp) ?? mod` does.
        /// </summary>
        public string TargetModuleId = "";
        /// <summary>A ramp's chosen run length in cells (`rampSnapSpec`); 0 reads the tool
        /// family's own default (楼梯 长 8 cells, 扶梯 长 9 at 30°).</summary>
        public double RunLength;
        /// <summary>A ramp's chosen climb in metres; 0 reads the 长 5 m rung.</summary>
        public double RunRise;
        /// <summary>Ramp span family (`single` | `double` | `triple`).</summary>
        public string RampSpan = "single";
        /// <summary>Ramp length rung (`ultra-short` | `short` | `medium` | `long` | `ultra-long`).</summary>
        public string RampLengthId = "";
        /// <summary>Stair width setting in metres (0 = narrow default).</summary>
        public double StairWidth;
        public string StairLift = "";
        /// <summary>Stair style override when <see cref="ToolType"/> is bare <c>stair</c>.</summary>
        public string StairStyle = "";
        /// <summary>True when an escalator travels down (<c>from</c> = top, <c>to</c> = base).</summary>
        public bool EscalatorDown;
        /// <summary>Escalator plan width in blocks (1..3; 0 = narrow).</summary>
        public int EscalatorWidth;
        /// <summary>
        /// A 楼梯块's chosen height in metres (`stairBlockHeight`): 1 is the tall block and
        /// 0.5 the low one. Zero reads the family's own default.
        /// </summary>
        public double BlockHeight;
        /// <summary>A lift's floor interval in metres (`liftInterval`): 5 by default, 3–7 arming.</summary>
        public int LiftInterval;        /// <summary>True for the 大 3 × 3 lift shaft (`liftSize === 'large'`).</summary>
        public bool LiftSizeLarge;
        /// <summary>
        /// A 支柱's armed section length in metres (`pillarLength`, one of 2–6; 0 reads the
        /// storey height). A fresh post is born this tall and a press on an existing post grows
        /// it by exactly this much (`extendedPillar`).
        /// </summary>
        public int PillarLength;
        /// <summary>A 自动步道's level run in cells (`walkwayLength`: 30 / 60 / 90).</summary>
        public int WalkwayRun;
        /// <summary>True when a walkway travels <c>down</c> (its `from` is the far end).</summary>
        public bool WalkwayDown;
        /// <summary>
        /// A 屋顶 plate's snap (`roofPlateSnap`): <c>lower</c> or <c>upper</c> pins the thin
        /// slab to the bottom or the top half of the cell it was dropped on. Empty leaves the
        /// piece at its default height.
        /// </summary>
        public string RoofPlateSnap = "";
        /// <summary>
        /// A 玻璃幕墙's chosen panel height in metres (`createModule`'s `curtainHeight`): 4 is
        /// the catalogue's own piece and leaves the override out of the save, 2 and 3 carry it.
        /// </summary>
        public int CurtainHeight = 4;
        /// <summary>Wall-hanging mirror height in metres (1–4, default 1).</summary>
        public int MirrorHeight = 1;
        /// <summary>Standing door height in metres (2 / 3 / 4, default 2).</summary>
        public int DoorHeight = 2;
        /// <summary>
        /// Empty blocks left between consecutive pieces in a dragged equipment run (`lineSpacing`,
        /// 0..6, `sim/lineSpacing.ts`). Zero places pieces back-to-back at their footprint span.
        /// </summary>
        public int LineSpacing;
        /// <summary>
        /// The **point** the ray met on the picked module, in document axes. `Hit` prefers the
        /// cell behind a model (see `PlacementHit`'s note), so it cannot say where along a
        /// curtain run the pointer landed; the door-to-curtain snap needs that point to choose
        /// the run cell it centres on.
        /// </summary>
        public StationPoint? ModulePoint;
        /// <summary>Optional composed front board JSON array for a fresh 指示牌 (`currentBoards.front`).</summary>
        public string SignFrontJson = "";
        /// <summary>Optional composed back board JSON array for a fresh 指示牌 (`currentBoards.back`).</summary>
        public string SignBackJson = "";
        /// <summary>Optional custom front face ground colour (`#rrggbb`, `currentBoards.frontBg`).</summary>
        public string SignFrontBg = "";
        /// <summary>Optional custom back face ground colour (`#rrggbb`, `currentBoards.backBg`).</summary>
        public string SignBackBg = "";
        /// <summary>Fare gate door mode (`lane` | `fence`, `gateDoor`).</summary>
        public string GateDoor = "";
        /// <summary>Fare gate travel direction (`both` | `in` | `out`, `gateDir`).</summary>
        public string GateDir = "";
        /// <summary>Emergency exit light arrow direction (`left` | `right` | `both`, `exitLightArrow`).</summary>
        public string ExitLightArrow = "";
        /// <summary>Lift cabin wall style (`steel` | `glass`, `liftStyle`).</summary>
        public string LiftStyle = "";
        public string BalustradeStyle = "";
        /// <summary>Tactile paving colour variant (`default` | `yellow` | `grey`, `tactileColour`).</summary>
        public string TactileColour = "";
        /// <summary>Optional exit id carried by a fresh guidepost (`guideExitId`).</summary>
        public string GuideExitId = "";
        public string CalligraphyAxis = "";
        public bool CalligraphyEnglish;
        public string CalligraphyColour = "";
        /// <summary>PSD end panel height (`half` | `full`, `psdEndHeight`).</summary>
        public string PsdEndHeight = "";
        /// <summary>Parking lot lines toggle (`parkingLines`, default true).</summary>
        public bool ParkingLines = true;
        /// <summary>Parking gate width (`3 | 4 | 6`, `parkingGateWidth`).</summary>
        public int ParkingGateWidth = 4;
        /// <summary>Parking gate boom open toggle (`parkingGateOpen`).</summary>
        public bool ParkingGateOpen;
        /// <summary>Optional alignment override (`default` | `center` | `edge` | `front`, `moduleAlign`).</summary>
        public string ModuleAlign = "";
        /// <summary>Optional lateral half-block span alignment for signs (`default` | `cell` | `seam`, `moduleSpanAlign`).</summary>
        public string ModuleSpanAlign = "";
        /// <summary>Skip PSD snapping when probing an unadjusted footprint.</summary>
        public bool SkipPsdCornerSnap;
        internal StationModuleRecord PreviousPsdEnd;
        /// <summary>When true, a dragged stacked 玻璃幕墙 row keeps the lower curtain's facing rotation.</summary>
        public bool LockStackRotation;
        /// <summary>When true, the player pressed R during a directional drag; skip auto-alignment and keep <see cref="Rotation"/>.</summary>
        public bool ManualRotation;
        /// <summary>When true, multi-cell dragged run slots skip single-click curtain stack clamping.</summary>
        public bool SkipCurtainStackSnap;
        /// <summary>Wall-line press metadata captured when dragging a wall-mounted run along a wall face.</summary>
        public bool HasWallLine;
        public int WallCourse;
        public int WallNormalX;
        public int WallNormalY;
        public bool HasWallLocalPoint;
        public double WallLocalX;
        public double WallLocalY;
        public double WallLocalZ;
    }

    /// <summary>One immutable answer: the candidate, its support, its collisions and a stable reason code.</summary>
    /// <summary>Cached aim input for a carried move so off-canvas rotation/light-position changes and confirmation can revalidate without a new scene pick (plan 40 §3).</summary>
    public readonly struct StationPlacementAimInput {
        public readonly bool HasValue;
        public readonly StationPlacementHit Hit;
        public readonly string TargetModuleId;
        public readonly StationPoint? ModulePoint;
        public readonly int CurtainHeight;
        public readonly int MirrorHeight;
        public readonly int DoorHeight;

        public StationPlacementAimInput(StationPlacementHit hit, string targetModuleId, StationPoint? modulePoint, int curtainHeight, int mirrorHeight = 1, int doorHeight = 2) {
            HasValue = hit.HasCell || !string.IsNullOrEmpty(targetModuleId);
            Hit = hit;
            TargetModuleId = targetModuleId ?? "";
            ModulePoint = modulePoint;
            CurtainHeight = curtainHeight;
            MirrorHeight = mirrorHeight > 0 ? mirrorHeight : 1;
            DoorHeight = StationFootprints.DoorHeightCells(doorHeight);
        }
    }

    public sealed class StationPlacementPlan {
        public bool Ok => string.IsNullOrEmpty(Reason);
        /// <summary>The normalized candidate, or null when the request never produced a piece.</summary>
        public StationEditDraft Candidate;
        public StationEditDraft OppositeTv;
        /// <summary>Stable refusal code (`floor`, `occupied`, `track`, `wall`, `ceiling`, `unsupported-family`, …).</summary>
        public string Reason = "";
        /// <summary>The module the piece stands on / hangs from, when the document names one.</summary>
        public string SupportId = "";
        /// <summary>Placed modules the candidate shares space with (the red preview set).</summary>
        public readonly List<string> ColliderIds = new List<string>();
        /// <summary>
        /// Neighbours whose clearance envelope this packet cannot derive. They are not
        /// turned into a refusal (a station-wide roof would refuse every piece); the
        /// report names them so a verifier can tell "checked" from "not checked yet".
        /// </summary>
        public readonly List<string> UnverifiedIds = new List<string>();
        /// <summary>The editing cell the plan resolved to (after any snap).</summary>
        public int CellX, CellY, CellZ;
        /// <summary>True when the plan came from a carried record rather than a fresh type.</summary>
        public bool IsMove;
        /// <summary>The aim input that produced this move plan, used for off-canvas revalidation.</summary>
        public StationPlacementAimInput AimInput;
        public override string ToString() =>
            (Ok ? "ok" : Reason) + " " + (Candidate == null ? "(no candidate)" : Candidate.ToString());
    }

    /// <summary>
    /// The candidate factory for the families the canvas editor can create from the
    /// palette. Ported from <c>build/model/Equipment.ts</c> (<c>createModule</c>) for
    /// the migrated families only: every other type says so (plan 16 §1.4 —
    /// "guard unsupported families before committing") instead of guessing a record.
    /// </summary>
    public static class StationModuleFamilies {
        /// <summary>A family's palette defaults, before the document's own rules run.</summary>
        public sealed class Family {
            public string Type = "";
            public string Variant = "";
            /// <summary>Run width in cells for a family whose palette cycles it.</summary>
            public int Width = 1;
            public bool Centred;
        }

        /// <summary>True for the two families an exit bay snaps into (`isSnapRamp`).</summary>
        public static bool IsRamp(string type) =>
            string.Equals(type, "stair", StringComparison.Ordinal) ||
            string.Equals(type, "escalator", StringComparison.Ordinal);

        /// <summary>True when a palette tool id builds a straight stair or escalator eligible for exit-bay snap.</summary>
        public static bool IsStraightRampPalette(string toolType, string stairStyleOverride = "") {
            if (string.Equals(toolType, "escalator", StringComparison.Ordinal)) return true;
            if (string.Equals(toolType, "stair-straight", StringComparison.Ordinal)) return true;
            if (string.Equals(toolType, "stair", StringComparison.Ordinal)) {
                return string.IsNullOrEmpty(stairStyleOverride) || string.Equals(stairStyleOverride, "straight", StringComparison.Ordinal);
            }
            return false;
        }

        /// <summary>
        /// The run and rise a fresh ramp is built at for the request: resolves the tool's span
        /// (<c>single</c>/<c>double</c>/<c>triple</c>) and length rung (<c>ultra-short</c>..<c>ultra-long</c>)
        /// via <see cref="StationRampRules.RampSpecFor"/> unless explicit numeric overrides were supplied.
        /// </summary>
        public static void RampSpec(StationPlacementRequest request, out double run, out double rise) {
            bool escalator = string.Equals(request?.ToolType, "escalator", StringComparison.Ordinal);
            StationRampRules.RampSpecFor(request?.RampSpan, request?.RampLengthId, escalator, out int specRun, out int specRise);
            run = specRun;
            rise = specRise;
            if (request != null && request.RunLength > 0) run = request.RunLength;
            if (request != null && request.RunRise > 0) rise = request.RunRise;
        }

        /// <summary>
        /// The palette id's bay count and cover, exactly as `createModule`'s exit branch reads
        /// them: the trailing digit names 1/3/4 bays (anything else is the reference two), and
        /// `-uncovered-` drops the canopy. A doorway/virtual id is not a head-house and is not
        /// a creatable family here.
        /// </summary>
        public static bool TryParseExit(string paletteId, out int bays, out bool covered) {
            bays = 2;
            covered = true;
            var id = paletteId ?? "";
            if (id == "exit") return true;
            bool coveredPrefix = id.StartsWith("exit-covered-", StringComparison.Ordinal);
            bool uncoveredPrefix = id.StartsWith("exit-uncovered-", StringComparison.Ordinal);
            if (!coveredPrefix && !uncoveredPrefix) return false;
            if (!int.TryParse(id.Substring(id.LastIndexOf('-') + 1), System.Globalization.NumberStyles.Integer,
                    System.Globalization.CultureInfo.InvariantCulture, out var count)) return false;
            if (count == 1 || count == 3 || count == 4) bays = count;
            covered = coveredPrefix;
            return true;
        }

        /// <summary>
        /// The first free A ~ Z among the station's exits (`nextExitLetter`). Bare
        /// letters, suffixed names (`A口`, `E1口`), and legacy `Exit A` prefixes all
        /// reserve their letter.
        /// </summary>
        public static string NextExitLetter(StationIndex index) {
            var used = new HashSet<string>(StringComparer.Ordinal);
            if (index != null) {
                foreach (var module in index.ModulesOfType("exit")) {
                    var name = module.Config.Text("name").Trim();
                    if (name.Length == 0) continue;
                    int pos = 0;
                    if (name.Length > 5 &&
                        name.StartsWith("exit", StringComparison.OrdinalIgnoreCase) &&
                        char.IsWhiteSpace(name[4])) {
                        pos = 5;
                        while (pos < name.Length && char.IsWhiteSpace(name[pos])) pos++;
                    }
                    if (pos >= name.Length) continue;
                    var letter = name.Substring(pos, 1).ToUpperInvariant();
                    if (letter.Length == 1 && letter[0] >= 'A' && letter[0] <= 'Z') used.Add(letter);
                }
            }
            for (char letter = 'A'; letter <= 'Z'; letter++) {
                var text = letter.ToString();
                if (!used.Contains(text)) return text;
            }
            return "";
        }

        // Canonical save names from Equipment.nextExitName: unified bare letter A ~ Z across all exit types.
        const string UnnamedExit = "未命名口";
        internal static string NextExitName(StationIndex index) {
            string letter = NextExitLetter(index);
            return letter.Length == 0 ? UnnamedExit : letter;
        }

        /// <summary>Bench variants, in palette order (<c>sim/benches.ts</c>).</summary>
        public static int BenchWidth(string variant) {
            switch (variant) {
                case "steel-2":
                case "seat-2":
                case "perforated-2":
                case "wood-2":
                    return 2;
                default:
                    return 1;
            }
        }

        /// <summary>Read a palette id into the family it builds, or false when no tool places it.</summary>
        public static bool TryParse(string paletteId, string variantOverride, int width, out Family family) {
            family = null;
            var id = paletteId ?? "";
            if (id.Length == 0) return false;
            var parsed = new Family();
            if (id == "bench" || id.StartsWith("bench-", StringComparison.Ordinal)) {
                parsed.Type = "bench";
                parsed.Variant = id == "bench" ? "steel-1" : id.Substring("bench-".Length);
                parsed.Width = BenchWidth(parsed.Variant);
                parsed.Centred = true;
            } else if (id == "fence" || id == "noise-barrier" || id == "noise-barrier-half" ||
                       id == "noise-barrier-railing" || id == "fence-gate" ||
                       id == "fence-steel-blue" || id == "fence-iron" ||
                       id == "fence-road-hoop" || id == "fence-street-picket") {
                parsed.Type = "fence";
                parsed.Variant = id == "noise-barrier" ? "sound-barrier"
                    : id == "noise-barrier-half" ? "sound-barrier-half"
                    : id == "noise-barrier-railing" ? "bridge-railing"
                    : id == "fence-gate" ? "gate"
                    : id == "fence-steel-blue" ? "steel-blue"
                    : id == "fence-road-hoop" || id == "fence-street-picket" ? id.Substring("fence-".Length)
                    : id == "fence-iron" ? "iron"
                    : "glass";
            } else if (id == "tactile-guide" || id == "tactile-warning" || id == "tactile-warning-strip" || id == "tactile") {
                parsed.Type = "tactile";
                parsed.Variant = id == "tactile-warning" ? "warning" : id == "tactile-warning-strip" ? "warning-strip" : "guide";
            } else if (id == "floor-mark-boarding" || id == "floor-mark-waiting" || id == "floor-mark-direction" || id == "floor-mark") {
                parsed.Type = "floor-mark";
                parsed.Variant = id == "floor-mark-waiting" ? "waiting" : id == "floor-mark-direction" ? "direction" : "boarding";
            } else if (id == "desk" || id == "desk-screening") {
                parsed.Type = "desk";
                parsed.Variant = id == "desk-screening" ? "screening" : "";
            } else if (id == "tvm" || id == "tvm-recharge" || id == "tvm-recharge-wall") {
                parsed.Type = "tvm";
                parsed.Variant = id == "tvm" ? "" : id.Substring("tvm-".Length);
            } else if (id == "vending" || id == "vending-wide" || id == "atm") {
                parsed.Type = "vending";
                parsed.Variant = id == "vending-wide" ? "wide" : id == "atm" ? "atm" : "";
            } else if (id == "bin" || id == "guidepost" ||
                       id == "xray-scanner" || id == "metal-detector" ||
                       id == "urinal" || id == "sink" || id == "tv" || id == "vent") {
                parsed.Type = id;
            } else if (id == "clock" || id == "clock-digital" || id == "clock-countdown") {
                parsed.Type = "clock";
                parsed.Variant = id == "clock" ? "" : id.Substring("clock-".Length);
            } else if (id == "cctv" || id == "cctv-ptz" || id == "cctv-dome" || id == "cctv-post") {
                parsed.Type = "cctv";
                parsed.Variant = id == "cctv-ptz" ? "ptz" : id == "cctv-dome" ? "dome" : id == "cctv-post" ? "post" : "bullet";
            } else if (id == "monitor" || id == "monitor-ceiling" || id == "monitor-wall") {
                parsed.Type = "monitor";
                parsed.Variant = id == "monitor-wall" ? "wall" : "ceiling";
                parsed.Width = id == "monitor-wall" ? 3 : 1;
                parsed.Centred = true;
            } else if (id == "mirror") {
                parsed.Type = "mirror";
                parsed.Width = StationFootprints.MirrorSpan(width);
                parsed.Centred = true;
            } else if (id == "curtain-wall") {
                // `createModule`'s curtain branch: the palette id names a 4 m high run whose
                // width comes from the action row (1–4 cells), and the run is centred on the
                // hovered cell like a 玻璃板's. Without this the curtain could not be placed or
                // moved at all, so a fitted door had nothing to snap to (plan 22 §2).
                parsed.Type = "glass";
                parsed.Variant = width >= 4 ? "4x4" : width == 3 ? "3x4" : width == 2 ? "2x4" : "1x4";
                parsed.Width = width >= 4 ? 4 : width == 3 ? 3 : width == 2 ? 2 : 1;
                parsed.Centred = true;
            } else if (id == "glass" || id.StartsWith("glass-", StringComparison.Ordinal)) {
                var variant = id == "glass" ? "1x1" : id.Substring("glass-".Length);
                parsed.Type = "glass";
                parsed.Variant = variant;
                parsed.Width = GlassWidth(variant);
                parsed.Centred = true;
            } else if (id == "door" || id.StartsWith("door-", StringComparison.Ordinal)) {
                // `createModule`'s door branch: the id names the variant, and a 双开 door grows
                // evenly either side of the pointer.
                var variant = id == "door" ? "steel-1" : id.Substring("door-".Length);
                parsed.Type = "door";
                parsed.Variant = variant;
                parsed.Width = DoorWidth(variant);
                parsed.Centred = true;
            } else if (StationTunnelRules.FixtureVariant(id) is string tunnelFixture) {
                parsed.Type = "tunnel-fixture";
                parsed.Variant = tunnelFixture;
            } else if (StationFootprints.TryParseExitLightPaletteId(id, out var exitLightVariant)) {
                parsed.Type = "exit-light";
                parsed.Variant = exitLightVariant;
            } else if (id == "light-wall" || id == "light-spot" || id == "light-circular" || id == "light-rectangular" || id == "light") {
                parsed.Type = "light";
                parsed.Variant = id == "light-wall" ? "wall" : id == "light-spot" ? "spot" : id == "light-rectangular" ? "rectangular" : "circular";
            } else if (id == "extinguisher" || id == "extinguisher-compact" || id == "extinguisher-glass") {
                parsed.Type = "extinguisher";
                parsed.Variant = id == "extinguisher-compact" ? "compact" : id == "extinguisher-glass" ? "glass" : "";
            } else if (id == "gate" || id == "gate-new") {
                parsed.Type = "gate";
                parsed.Variant = id == "gate-new" ? "new" : "old";
            } else if (id == "cubicle" || id == "cubicle-toilet") {
                parsed.Type = "cubicle";
                parsed.Variant = id == "cubicle-toilet" ? "toilet" : "";
            } else if (id == "court" || id == "court-pickleball" || id == "court-badminton" || id == "court-divider") {
                parsed.Type = "court";
                parsed.Variant = id == "court-divider" ? "divider" : id == "court-badminton" ? "badminton" : "pickleball";
            } else if (id == "building" || (id.StartsWith("building-", StringComparison.Ordinal) &&
                       StationFootprints.IsBuildingVariant(id.Substring("building-".Length)))) {
                parsed.Type = "building";
                parsed.Variant = id == "building" ? "short" : id.Substring("building-".Length);
            } else if (TryParseExit(id, out _, out _) || id == "exit-virtual" ||
                       (id.StartsWith("exit-doorway-", StringComparison.Ordinal) &&
                        id.Length == 14 && id[13] >= '1' && id[13] <= '4')) {
                parsed.Type = "exit";
                parsed.Variant = id;
            } else if (id == "stair" || id == "stair-straight" ||
                       id == "stair-right90" || id == "stair-left90" ||
                       id == "stair-right180" || id == "stair-left180" ||
                       id == "stair-leftForward" || id == "stair-centerForward" || id == "stair-rightForward") {
                parsed.Type = "stair";
                parsed.Variant = id == "stair" ? "" : id.Substring("stair-".Length);
            } else if (id == "stair-block") {
                // The 楼梯块: a solid stair box, not a flight (`createModule`'s stair-block
                // branch). Its height comes from the tool's own setting, not the palette id.
                parsed.Type = "stair-block";
            } else if (id == "escalator") {
                parsed.Type = "escalator";
            } else if (id == "lift") {
                parsed.Type = "lift";
            } else if (id == "walkway") {
                parsed.Type = "walkway";
            } else if (id == "roof") {
                // The 屋顶 tile: a 1 × 1 slab hung one storey above the cell it is dropped on
                // (`createModule`'s roof branch). The truss/canopy ids are separate families.
                parsed.Type = "roof";
            } else if (StationRoofRules.BayVariant(id) is string roofVariant) {
                // A truss bay: four cells along the run, its depth the tool's 4/8/12 breadth
                // (`supportedRoofWidth`), centred on the aim.
                parsed.Type = "roof";
                parsed.Variant = roofVariant;
                parsed.Width = StationRoofRules.Bay;
            } else if (id == "linemap" || id == "linemap-wall" || id == "linemap-stand") {
                // The 线网图 board: the palette id names the mount (`lineMapSpec`), and both
                // mounts are the same two-cell board — one on a wall, one on a floor totem.
                parsed.Type = "linemap";
                parsed.Variant = id == "linemap-stand" ? "stand" : "wall";
                parsed.Width = 2;
                parsed.Centred = true;
            } else if (id == "tree" || id.StartsWith("tree-", StringComparison.Ordinal)) {
                // Street tree / shrub variants (`sim/trees.ts`): one plan cell, variant selects species.
                parsed.Type = "tree";
                parsed.Variant = id == "tree" || id == "tree-ash" ? "" : id.Substring("tree-".Length);
            } else if (ParkedVehicleSpec.TryGet(id, out int parkedWidth, out _, out _)) {
                parsed.Type = "parked-vehicle";
                parsed.Variant = id.Substring("parked-".Length);
                parsed.Width = parkedWidth;
                parsed.Centred = true;
            } else if (id == "busstop-short" || id == "busstop-long") {
                // A bus shelter: four or eight cells along its run by two deep, centred on the
                // aim like a track piece.
                parsed.Type = "busstop";
                parsed.Variant = id == "busstop-long" ? "long" : "short";
                parsed.Width = id == "busstop-long" ? 8 : 4;
                parsed.Centred = true;
            } else if (id == "electrical-cabinet" || id == "electrical-cabinet-regulated" ||
                       id == "electrical-cabinet-automation" || id == "electrical-cabinet-distribution") {
                parsed.Type = "electrical-cabinet";
                if (id.Length > parsed.Type.Length) parsed.Variant = id.Substring(parsed.Type.Length + 1);
            } else if (id == "traffic-light" || id == "traffic-light-arm-3" || id == "traffic-light-arm-6" ||
                       id == "traffic-light-arm-9" || id == "traffic-light-arm-12" || id == "traffic-light-pedestrian") {
                parsed.Type = "traffic-light";
                if (id.Length > parsed.Type.Length) parsed.Variant = id.Substring(parsed.Type.Length + 1);
            } else if (id == "ac-unit" || id == "ac-unit-compact") {
                parsed.Type = "ac-unit";
                parsed.Variant = id == "ac-unit-compact" ? "compact" : "";
            } else if (StationParkingLot.IsParkingLotPalette(id)) {
                var arr = StationParkingLot.ArrangementFromPaletteId(id);
                var def = StationParkingLot.DefaultSize(arr);
                parsed.Type = "parking-lot";
                parsed.Variant = StationParkingLot.ArrangementKey(arr);
                parsed.Width = def.DefaultW;
                parsed.Centred = true;
            } else if (id == "parking-gate") {
                parsed.Type = "parking-gate";
                parsed.Width = StationParkingLot.DefaultParkingGateWidth;
                parsed.Centred = true;
            } else if (id == "rail-signal" || id == "street-lamp") {
                parsed.Type = id;
            } else if (id == "shelf" || id.StartsWith("shelf-", StringComparison.Ordinal)) {
                // A store shelf: the palette id names the variant, and the variant decides how
                // many cells the run fills (`shelfWidth`: 1, 2 for books/bags, 4 for the long
                // café back-bar). A bare id is the tall dark shelf.
                parsed.Type = "shelf";
                parsed.Variant = id == "shelf" ? "dark-tall" : id.Substring("shelf-".Length);
            } else if (id == "checkout" || id.StartsWith("checkout-", StringComparison.Ordinal)) {
                // A 收银台: the palette id names the counter style, and the tool's width
                // setting names the run length, clamped to the four catalogue lengths.
                parsed.Type = "checkout";
                parsed.Variant = id == "checkout" ? "" : id.Substring("checkout-".Length);
            } else if (id == "billboard" || id.StartsWith("billboard-", StringComparison.Ordinal)) {
                // A 广告牌: the palette id names the variant (a bare id is the small landscape),
                // and the variant decides the run width the piece fills.
                parsed.Type = "billboard";
                parsed.Variant = id == "billboard" ? "wide" : id.Substring("billboard-".Length);
                parsed.Width = BillboardWidth(parsed.Variant);
                parsed.Centred = true;
            } else if (id == "calligraphy" || id.StartsWith("calligraphy-", StringComparison.Ordinal)) {
                // A 站名: the palette id names the hand (`calligraphy-<style>`) or legacy
                // `calligraphy-<style>-<h|v>`; a bare id is 楷书. The panel is cut at placement (`StationCalligraphy`).
                parsed.Type = "calligraphy";
                var rest = id == "calligraphy" ? "kai" : id.Substring("calligraphy-".Length);
                parsed.Variant = rest.Length > 0 ? rest : "kai";
            } else if (id == "sign" || id == "sign-wall" || id == "sign-bracket" || id == "sign-ceiling") {
                // A 标识: the palette id names its mount  the hung board by default, or the wall
                // board  and it is born with a composed front (`defaultSignLayout`).
                parsed.Type = "sign";
                parsed.Variant = id == "sign" ? "" : id.Substring("sign-".Length);
            } else if (id == "pillar" || id == "pillar-slim" || id == "pillar-thick") {
                // A free-standing 支柱 (`createModule`'s pillar branch): one cell, one shaft, and
                // the palette id names its gauge. Its height is the tool's armed section.
                parsed.Type = "pillar";
                parsed.Variant = id == "pillar-thick" ? "thick" : "slim";
            } else if (id == "hanger-roof" || id == "hanger-post") {
                // A hanger: the palette id names its mount; roof hangers span 4/6/8 m and
                // post hangers span odd 3/5/7 m so the post stands centered on a single block.
                parsed.Type = "hanger";
                parsed.Variant = id == "hanger-post" ? "post" : "roof";
                parsed.Width = id == "hanger-post"
                    ? StationHangerRules.PostLength(width)
                    : (width == 6 || width == 8 ? width : 4);
                parsed.Centred = true;
            } else if (id == "tv-double") {
                // A double-sided placement adds two ordinary TV records on the same tile.
                parsed.Type = "tv";
            } else if (id == "psd-end" || id == "psd-end-cover") {
                // The 站台门 end piece (`createModule`'s psd-end branch): a half-height end
                // panel, or the full-height corner cover that caps a run.
                parsed.Type = "psd-end";
                parsed.Variant = id == "psd-end-cover" ? "cover" : "";
            } else {
                return false;
            }
            if (!string.IsNullOrEmpty(variantOverride)) parsed.Variant = variantOverride;
            if (width > 0 && (parsed.Type == "bench" || parsed.Type == "monitor")) parsed.Width = width;
            family = parsed;
            return true;
        }

        /// <summary>`glassSpec(variant).w`: how many cells a 玻璃板 size covers.</summary>
        public static int GlassWidth(string variant) {
            switch (variant) {
                case "2x1":
                case "2x2":
                case "2x4": return 2;
                case "3x1":
                case "3x2":
                case "3x4": return 3;
                case "4x4": return 4;
                default: return 1;
            }
        }

        /// <summary>`doorSpec(variant).w`: one leaf or two.</summary>
        public static int DoorWidth(string variant) =>
            variant == "steel-2" || variant == "wood-2" || variant == "glass-2" ? 2 : 1;

        /// <summary>`billboardSpec(variant).w`: the cells a board fills (the sized panels first).</summary>
        public static int BillboardWidth(string variant) {
            switch (variant ?? "") {
                case "16x9-2m": return 4;
                case "16x9-3m": return 6;
                case "16x9-4m": return 7;
                case "4x3-2m": return 3;
                case "4x3-3m": return 4;
                case "4x3-4m": return 6;
                case "panorama": return 3;
                case "standard":
                case "large": return 2;
                default: return 1;
            }
        }

        /// <summary>`shelfWidth`: the cells a shelf variant fills (books and bags two, the long café back-bar four).</summary>
        public static int ShelfWidth(string variant) {
            var name = variant ?? "";
            if (name == "books" || name == "bags" || name == "cafe-backbar-2") return 2;
            if (name == "cafe-backbar-4") return 4;
            return 1;
        }

        /// <summary>True for palette ids that adapt automatically between floor and wall surfaces.</summary>
        public static bool IsDualSurfacePalette(string paletteId) =>
            string.Equals(paletteId, "ac-unit-compact", StringComparison.Ordinal);

        /// <summary>
        /// True for the palette ids that hang on a wall face (`isWallMountedType`): the wall
        /// monitor, the wall sign, billboards, 站名, wall 线网图, the doorway exit and the
        /// floor-standing-free glass panels. Their creation ids are separate families.
        /// </summary>
        public static bool IsWallPalette(string paletteId) {
            var id = paletteId ?? "";
            if (StationTunnelRules.FixtureVariant(id) is string fixture) return fixture != "floor-conduit";
            if (id == "light-wall" || id == "light-spot" || id == "exit-light-wall" || id.StartsWith("exit-light-wall-", StringComparison.Ordinal) || id == "tvm-recharge-wall" || id == "urinal" || id == "mirror" || id == "monitor-wall" || id == "sign-wall" || id == "sign-bracket") return true;
            if (id == "billboard" || id.StartsWith("billboard-", StringComparison.Ordinal)) return true;
            if (id == "calligraphy" || id.StartsWith("calligraphy-", StringComparison.Ordinal)) return true;
            if (id.StartsWith("linemap-", StringComparison.Ordinal) && id != "linemap-stand") return true;
            if (id == "linemap") return true;
            if (id.StartsWith("exit-doorway-", StringComparison.Ordinal)) return true;
            // A 玻璃板 is wall-mounted unless its size stands on the floor (`…x4` and the
            // curtain-wall pieces are full-storey panes, not bands of wall).
            if (id == "glass" || id.StartsWith("glass-", StringComparison.Ordinal)) {
                var variant = id == "glass" ? "1x1" : id.Substring("glass-".Length);
                return variant != "1x4" && variant != "2x4" && variant != "3x4" && variant != "4x4";
            }
            return false;
        }

        /// <summary>
        /// `stairFacing`: the run direction of a stair-family piece. It is **not**
        /// `rotateLocal(rot, 1, 0)` — a stair at rot 0 climbs along +y, and the family's four
        /// turns walk the compass clockwise from there (`sim/stairs.ts`).
        /// </summary>
        public static void StairFacing(int rot, out int dx, out int dy) {
            switch (StationFootprints.NormRot(rot)) {
                case 0: dx = 0; dy = 1; break;
                case 1: dx = 1; dy = 0; break;
                case 2: dx = 0; dy = -1; break;
                default: dx = -1; dy = 0; break;
            }
        }

        /// <summary>Build the fresh candidate at a whole cell (<c>createModule</c>'s migrated branches).</summary>
        public static bool TryCreate(StationPlacementRequest request, out StationEditDraft draft, out string reason) =>
            TryCreate(null, request, null, out draft, out reason);

        public static bool TryCreate(StationPlacementRequest request, StationExitBaySnap? baySnap,
            out StationEditDraft draft, out string reason) =>
            TryCreate(null, request, baySnap, out draft, out reason);

        /// <summary>
        /// Build the fresh candidate, honouring the exit-bay snap an escalated ramp takes
        /// (`exitRunSnap`): <paramref name="baySnap"/> replaces the pointer cell and turn with
        /// the run's upper landing in the bay the pointer is inside.
        /// </summary>
        public static bool TryCreate(StationIndex index, StationPlacementRequest request, StationExitBaySnap? baySnap,
            out StationEditDraft draft, out string reason) {
            reason = "";
            draft = null;
            if (!request.Hit.HasCell) { reason = "no-hit"; return false; }
            if (!TryParse(request.ToolType, request.Variant, request.Width, out var family)) {
                reason = "unsupported-family";
                return false;
            }
            var cell = StationModulePlacement.AimCell(index, request);
            // A slim pillar's R cycles its nine in-cell spots (`IN_CELL_POSITIONS`), not four
            // quarter turns; every other family snaps to a quarter turn. `ToRecord` carries the
            // value unchanged, so the spot the ghost drew is the spot the save keeps.
            bool slimPillar = string.Equals(family.Type, "pillar", StringComparison.Ordinal) &&
                              !string.Equals(family.Variant, "thick", StringComparison.Ordinal);
            int rotation = slimPillar
                ? ((request.Rotation % 9) + 9) % 9
                : StationFootprints.NormRot(request.Rotation);
            if (baySnap.HasValue && IsRamp(family.Type)) {
                cell = baySnap.Value.Base;
                rotation = baySnap.Value.Rotation;
            }
            bool dualWall = IsDualSurfacePalette(request.ToolType) && request.Hit.Solid && StationWallAim.IsSide(request.Hit);
            if (IsWallPalette(request.ToolType) || dualWall)
                rotation = StationWallAim.FaceRotation(request.Hit, rotation);
            var candidate = new StationEditDraft {
                Id = string.IsNullOrEmpty(request.Id) ? family.Type + "-edit" : request.Id,
                Type = family.Type,
                X = (int)Math.Round(cell.X),
                Y = (int)Math.Round(cell.Y),
                Z = (int)Math.Round(cell.Z),
                Rotation = rotation,
            };
            if (family.Type == "exit") {
                var variant = family.Variant;
                bool doorway = variant.StartsWith("exit-doorway-", StringComparison.Ordinal);
                bool virtualExit = variant == "exit-virtual";
                TryParseExit(variant, out var bays, out var covered);
                if (doorway || virtualExit) {
                    bays = virtualExit ? 1 : variant[13] - '0';
                    candidate.Set("style", doorway ? "doorway" : "virtual");
                    if (doorway && StationWallAim.IsSide(request.Hit))
                        candidate.Set(request.Hit.Z, "mountZ");
                }
                // Placeholder name from createModule; the resolver assigns the next free
                // bare letter A ~ Z to all exit types (covered, uncovered, doorway, virtual).
                candidate.Set("name", UnnamedExit);
                candidate.Set(900, "inRate");
                candidate.Set(true, "open");
                candidate.Set(covered, "covered");
                if (!virtualExit && request.ExitWidth >= 3 && request.ExitWidth <= 8) {
                    candidate.Set(request.ExitWidth, "width");
                    bays = request.ExitWidth - 2;
                }
                candidate.Set(bays, "bays");
                if (doorway && index != null) StationWallAim.SnapFixture(index, candidate, request);
                int exitAxis = StationBlockAxis.AxisDegrees(request.Axis);
                if (virtualExit && exitAxis != 0 && StationModulePlacement.CanOrientCandidate(candidate)) {
                    candidate.ApplyOrientedAnchor(candidate.X, candidate.Y, exitAxis);
                }
                int rampAxis = StationBlockAxis.AxisDegrees(request.Axis);
                if (!baySnap.HasValue && rampAxis != 0 && StationModulePlacement.CanOrientCandidate(candidate)) {
                    candidate.ApplyOrientedAnchor(candidate.X, candidate.Y, rampAxis);
                }
                draft = candidate;
                return true;
            }
            if (IsRamp(family.Type)) {
                if (family.Type == "stair") {
                    string style = !string.IsNullOrEmpty(family.Variant) ? family.Variant
                        : (!string.IsNullOrEmpty(request.StairStyle) ? request.StairStyle : "straight");
                    double toolWidth = request.StairWidth > 0 ? request.StairWidth : StationRampRules.Band;
                    double buildWidth = StationRampRules.StairBuildWidth(style, toolWidth);
                    var basePt = new StationPoint(candidate.X, candidate.Y, candidate.Z);
                    List<(StationPoint From, StationPoint To)> flights;
                    if (style == "straight" && (request.RunLength > 0 || request.RunRise > 0)) {
                        RampSpec(request, out var run, out var rise);
                        StationExitSnapping.StairFacing(rotation, out var facingX, out var facingY);
                        flights = new List<(StationPoint, StationPoint)> {
                            (basePt, new StationPoint(candidate.X + facingX * run, candidate.Y + facingY * run, candidate.Z + rise)),
                        };
                    } else {
                        flights = StationRampRules.StairFlightsFor(basePt, rotation, style, toolWidth,
                            request.RampLengthId, request.RampSpan);
                    }
                    candidate.From = flights[0].From;
                    candidate.To = flights[flights.Count - 1].To;
                    candidate.Set("style", style);
                    candidate.Set("width", buildWidth.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture));
                    candidate.SetJson("flights", FlightsJson(flights));
                    if (request.StairLift == "left" || request.StairLift == "right")
                        candidate.Set("stairLift", request.StairLift);
                } else {
                    RampSpec(request, out var run, out var rise);
                    StationExitSnapping.StairFacing(rotation, out var facingX, out var facingY);
                    var lower = new StationPoint(candidate.X, candidate.Y, candidate.Z);
                    var upper = new StationPoint(candidate.X + facingX * run, candidate.Y + facingY * run, candidate.Z + rise);
                    bool up = !request.EscalatorDown;
                    candidate.From = up ? lower : upper;
                    candidate.To = up ? upper : lower;
                    candidate.Set("incline", "30");
                    candidate.Set("dir", up ? "up" : "down");
                    int escWidth = request.EscalatorWidth > 0 ? Math.Max(1, Math.Min(3, request.EscalatorWidth)) : 1;
                    if (escWidth > 1) candidate.Set(escWidth, "width");
                    if (request.BalustradeStyle == "steel" || request.BalustradeStyle == "glass")
                        candidate.Set("style", request.BalustradeStyle);
                }
                int rampAxis = StationBlockAxis.AxisDegrees(request.Axis);
                if (!baySnap.HasValue && rampAxis != 0 && StationModulePlacement.CanOrientCandidate(candidate)) {
                    candidate.ApplyOrientedAnchor(candidate.X, candidate.Y, rampAxis);
                }
                draft = candidate;
                return true;
            }
            int normAxis = StationBlockAxis.AxisDegrees(request.Axis);
            // A run is centred on the hovered cell so an even run grows evenly either
            // side of the pointer (`trackOriginForCentre`).
            if (family.Centred) {
                StationFootprints.RotateLocal(candidate.Rotation, -Math.Floor((family.Width - 1) / 2.0), 0, out var dx, out var dy);
                if (normAxis != 0 && !IsWallPalette(request.ToolType) && !dualWall) {
                    StationBlockAxis.AxisStep(candidate.X, candidate.Y, candidate.Z, normAxis,
                        (int)Math.Round(dx), (int)Math.Round(dy), out candidate.X, out candidate.Y);
                } else {
                    candidate.X += (int)Math.Round(dx);
                    candidate.Y += (int)Math.Round(dy);
                }
            }
            switch (family.Type) {
                case "bench":
                    candidate.Width = family.Width;
                    candidate.Set("variant", family.Variant.Length == 0 ? "steel-1" : family.Variant);
                    break;
                case "monitor":
                    candidate.Width = family.Width;
                    candidate.Set("mount", family.Variant);
                    break;
                case "fence":
                    candidate.Set("variant", family.Variant);
                    break;
                case "glass":
                    // `createModule`: the palette id names the size, and a 玻璃幕墙 keeps its
                    // `curtainHeight` override unless it is the catalogue's own 4 m piece
                    // (whose `…x4` variant already describes it).
                    candidate.Width = family.Width;
                    var glassVariant = family.Variant.Length == 0 ? "1x1" : family.Variant;
                    candidate.Set("variant", glassVariant);
                    if (glassVariant.EndsWith("x4", StringComparison.Ordinal) &&
                        request.CurtainHeight > 0 && request.CurtainHeight != 4)
                        candidate.Set(request.CurtainHeight, "curtainHeight");
                    break;
                case "mirror": {
                    candidate.Width = StationFootprints.MirrorSpan(family.Width);
                    int mirrorHeight = StationFootprints.MirrorSpan(request.MirrorHeight);
                    if (mirrorHeight > 1) candidate.Set(mirrorHeight, "height");
                    break;
                }
                case "door": {
                    candidate.Width = family.Width;
                    candidate.Set("variant", family.Variant.Length == 0 ? "steel-1" : family.Variant);
                    int doorHeight = StationFootprints.DoorHeightCells(request.DoorHeight);
                    if (doorHeight != 2) candidate.Set(doorHeight, "height");
                    break;
                }
                case "tactile":
                case "floor-mark":
                    candidate.Set("variant", family.Variant.Length == 0 ? "guide" : family.Variant);
                    if (family.Type == "tactile" &&
                        (string.Equals(request.TactileColour, "yellow", StringComparison.Ordinal) ||
                         string.Equals(request.TactileColour, "grey", StringComparison.Ordinal))) {
                        candidate.Set("colour", request.TactileColour);
                    }
                    if (family.Type == "floor-mark") {
                        if (family.Variant == "direction") {
                            var line = StationRailPlanner.ResolveLine(index, request.LineId);
                            var preferred = StationRailPlanner.ResolveLine(index, "5");
                            candidate.Set("line", line != null && line.Id == request.LineId ? line.Id : preferred?.Id ?? "5");
                        } else if (index != null) {
                            StationPlatformDoorways.SnapFloorMark(index, candidate);
                        }
                    }
                    break;
                case "clock":
                    if (family.Variant.Length > 0) candidate.Set("variant", family.Variant);
                    break;
                case "cctv":
                    candidate.Set("variant", family.Variant);
                    break;
                case "tunnel-fixture":
                    candidate.Set("variant", family.Variant);
                    break;
                case "exit-light": {
                    var resolved = family.Variant is "wall" or "floor"
                        ? StationFootprints.ExitLightVariantFor(family.Variant, request.ExitLightArrow)
                        : family.Variant;
                    candidate.Set("variant", resolved);
                    break;
                }
                case "light":
                    candidate.Set("variant", family.Variant);
                    if (family.Variant == "rectangular" && request.LightPosition.HasValue)
                        candidate.Set(request.LightPosition.Value, "position");
                    break;
                case "gate": {
                    string gateDir = string.Equals(request.GateDir, "in", StringComparison.Ordinal) ? "in"
                        : string.Equals(request.GateDir, "out", StringComparison.Ordinal) ? "out" : "both";
                    candidate.Set("dir", gateDir);
                    string gateDoor = string.Equals(request.GateDoor, "fence", StringComparison.Ordinal) ? "fence" : "lane";
                    candidate.Set("door", gateDoor);
                    candidate.Set("variant", family.Variant);
                    break;
                }
                case "guidepost": {
                    var exits = index?.ModulesOfType("exit");
                    if (exits == null || exits.Count == 0) break;
                    var exitId = exits[0].Id;
                    foreach (var exit in exits) {
                        if (exit.Id != request.GuideExitId) continue;
                        exitId = exit.Id;
                        break;
                    }
                    candidate.Set("exitId", exitId);
                    break;
                }
                case "ac-unit":
                    if (family.Variant.Length > 0) candidate.Set("variant", family.Variant);
                    if (dualWall) candidate.Set("mount", "wall");
                    break;
                case "extinguisher":
                case "electrical-cabinet":
                case "traffic-light":
                case "cubicle":
                case "tree":
                case "desk":
                case "tvm":
                case "vending":
                    if (family.Variant.Length > 0) candidate.Set("variant", family.Variant);
                    break;
                case "court":
                    candidate.Set("variant", family.Variant.Length == 0 ? "pickleball" : family.Variant);
                    break;
                case "building":
                    candidate.Set("variant", family.Variant.Length == 0 ? "short" : family.Variant);
                    break;
                case "roof": {
                    // `createModule('roof')`: one 1 × 1 slab, and the tool's 贴顶 toggle pins it
                    // to the lower or upper half of the cell it was dropped on. A truss bay is
                    // four cells along the run by the tool's breadth, centred on the aim.
                    if (StationRoofRules.IsVariant(family.Variant)) {
                        candidate.Width = StationRoofRules.Bay;
                        int depth = StationRoofRules.SupportedWidth(request.Width);
                        candidate.Depth = depth;
                        candidate.Set("variant", family.Variant);
                        StationFootprints.RotateLocal(candidate.Rotation, (candidate.Width - 1) / 2.0, (depth - 1) / 2.0,
                            out var dx, out var dy);
                        if (normAxis != 0) {
                            StationBlockAxis.AxisStep(candidate.X, candidate.Y, candidate.Z, normAxis,
                                -(int)Math.Floor(dx), -(int)Math.Floor(dy), out candidate.X, out candidate.Y);
                        } else {
                            candidate.X = (int)Math.Floor(candidate.X - dx);
                            candidate.Y = (int)Math.Floor(candidate.Y - dy);
                        }
                        break;
                    }
                    candidate.Width = 1;
                    candidate.Depth = 1;
                    if (!string.IsNullOrEmpty(request.RoofPlateSnap))
                        candidate.Set("plateSnap", request.RoofPlateSnap);
                    break;
                }
                case "calligraphy": {
                    // The panel is cut from the name the station carries **now**, then frozen:
                    // `w` and `panelH` are stored rather than derived on load.
                    string hand = family.Variant.Length > 0 ? family.Variant : "kai";
                    string style = hand;
                    string axis = string.Equals(request.CalligraphyAxis, "v", StringComparison.Ordinal) ? "v" : "h";
                    int dash = hand.LastIndexOf('-');
                    if (dash > 0) {
                        string suffix = hand.Substring(dash + 1);
                        if (string.Equals(suffix, "h", StringComparison.Ordinal) ||
                            string.Equals(suffix, "v", StringComparison.Ordinal)) {
                            style = hand.Substring(0, dash);
                            axis = suffix;
                        }
                    }
                    var geometry = StationCalligraphy.For(index?.Document?.Name, axis);
                    candidate.Width = geometry.Cells;
                    StationFootprints.RotateLocal(candidate.Rotation, -(geometry.Cells - 1) / 2.0, 0,
                        out var centreX, out var centreY);
                    candidate.X += (int)Math.Round(centreX);
                    candidate.Y += (int)Math.Round(centreY);
                    candidate.PanelHeight = geometry.PanelH;
                    candidate.Set("style", style);
                    candidate.Set("axis", axis);
                    if (request.CalligraphyEnglish && !string.IsNullOrWhiteSpace(index?.Document.NameEn))
                        candidate.Set(true, "showEnglish");
                    string inkColour = StationCalligraphy.NormalizeColour(request.CalligraphyColour);
                    if (inkColour.Length > 0)
                        candidate.Set("colour", inkColour);
                    break;
                }
                case "billboard":
                    // `createModule('billboard-*')': the variant, the run width it fills, centred.
                    // The poster is rolled by the reference at commit from its poster catalogue
                    // (`randomAdSlug`); that catalogue is data this port has not imported, so a
                    // fresh board carries no `poster` and the view draws its placeholder.
                    candidate.Width = StationModuleFamilies.BillboardWidth(family.Variant);
                    candidate.Set("variant", family.Variant.Length == 0 ? "wide" : family.Variant);
                    break;
                case "sign": {
                    // `createModule('sign-*')': the mount, then the composed front. A wall sign has
                    // no back  the wall is behind it  so only the hung board could carry one,
                    // and a fresh board's back is empty either way.
                    string mount = family.Variant.Length == 0 ? "ceiling" : family.Variant;
                    candidate.Set("mount", mount);
                    var firstLine = StationRailPlanner.ResolveLine(index, request.LineId);
                    bool hasFront = !string.IsNullOrEmpty(request.SignFrontJson) &&
                        request.SignFrontJson.TrimStart().StartsWith("[", StringComparison.Ordinal);
                    bool hasBack = !string.IsNullOrEmpty(request.SignBackJson) &&
                        request.SignBackJson.TrimStart().StartsWith("[", StringComparison.Ordinal);
                    candidate.SetJson("front", hasFront ? request.SignFrontJson : StationSignLayouts.Default(firstLine));
                    candidate.SetJson("back", string.Equals(mount, "wall", StringComparison.Ordinal) || !hasBack
                        ? "[]"
                        : request.SignBackJson);
                    var frontBg = StationSignEdits.NormalizeBg(request.SignFrontBg);
                    if (!string.IsNullOrEmpty(frontBg)) candidate.Set("frontBg", frontBg);
                    if (!string.Equals(mount, "wall", StringComparison.Ordinal)) {
                        var backBg = StationSignEdits.NormalizeBg(request.SignBackBg);
                        if (!string.IsNullOrEmpty(backBg)) candidate.Set("backBg", backBg);
                    }
                    break;
                }
                case "hanger":
                    // `createModule('hanger-*')`: the mount names the bar's support, and the run
                    // is the tool's 4/6/8-cell span centred on the aim.
                    candidate.Width = family.Width > 0 ? family.Width : 4;
                    candidate.Depth = 1;
                    candidate.Set("mount", family.Variant.Length == 0 ? "roof" : family.Variant);
                    break;
                case "pillar":
                    // `createModule('pillar-*')` + `mod.cfg.height = st.pillarLength`: the gauge
                    // comes from the palette id, the shaft from the armed 2–6 m section (`长` 5 m
                    // when the tool has none). A slim post's `rot` is its in-cell spot (0–8).
                    candidate.Set("size", family.Variant == "thick" ? "thick" : "slim");
                    int section = request.PillarLength > 0
                        ? StationPillarPlanning.Section(request.PillarLength)
                        : (index != null ? index.StoreyHeight : StationPillarPlanning.DefaultLength);
                    candidate.Set(section, "height");
                    break;
                case "shelf":
                    // `createModule('shelf-<variant>')`: the variant picks the run width.
                    candidate.Width = StationModuleFamilies.ShelfWidth(family.Variant);
                    candidate.Set("variant", family.Variant.Length == 0 ? "dark-tall" : family.Variant);
                    break;
                case "checkout":
                    // `createModule('checkout-<variant>')`: `counterLength(width)`, the tool's
                    // run length clamped to the four catalogue counters.
                    candidate.Width = Math.Max(1, Math.Min(4, request.Width > 0 ? request.Width : 1));
                    if (family.Variant.Length > 0) candidate.Set("variant", family.Variant);
                    break;
                case "linemap":
                    // `linemapSpec`'s mount; the two-cell board is centred on the aim.
                    candidate.Width = 2;
                    candidate.Set("mount", family.Variant.Length == 0 ? "wall" : family.Variant);
                    break;
                case "parked-vehicle":
                case "busstop": {
                    // `createModule`'s bus-shelter branch: 4 or 8 cells along the run, 2 deep,
                    // centred on the aim.
                    int run = family.Width;
                    int bedDepth = ParkedVehicleSpec.TryGet("parked-" + family.Variant, out _, out int parkedDepth, out _) ? parkedDepth : 2;
                    candidate.Width = run;
                    candidate.Depth = bedDepth;
                    candidate.Set("variant", family.Variant.Length == 0 ? "short" : family.Variant);
                    StationFootprints.RotateLocal(candidate.Rotation, 0, -Math.Floor((bedDepth - 1) / 2.0),
                        out var bdx, out var bdy);
                    if (normAxis != 0) {
                        StationBlockAxis.AxisStep(candidate.X, candidate.Y, candidate.Z, normAxis,
                            (int)Math.Round(bdx), (int)Math.Round(bdy), out candidate.X, out candidate.Y);
                    } else {
                        candidate.X += (int)Math.Round(bdx);
                        candidate.Y += (int)Math.Round(bdy);
                    }
                    break;
                }
                case "parking-lot": {
                    var arr = StationParkingLot.ParseArrangement(family.Variant);
                    var def = StationParkingLot.DefaultSize(arr);
                    candidate.Width = request.Width > 0 ? request.Width : def.DefaultW;
                    candidate.Depth = def.DefaultD;
                    candidate.Set("arrangement", StationParkingLot.ArrangementKey(arr));
                    if (!StationParkingLot.LinesEnabled(arr, request.ParkingLines)) candidate.Set(false, "lines");
                    break;
                }
                case "parking-gate": {
                    int gw = StationParkingLot.NormalizeGateWidth(request.ParkingGateWidth > 0 ? request.ParkingGateWidth : StationParkingLot.DefaultParkingGateWidth);
                    candidate.Width = gw;
                    candidate.Depth = StationParkingLot.ParkingGateDepth;
                    if (request.ParkingGateOpen) candidate.Set(true, "open");
                    break;
                }
                case "psd-end":
                    // `createModule`'s psd-end branch: `psd: half` for the end panel (or `full` when
                    // armed via `psdEndHeight`), and `psd: full` + `variant: cover` for the corner cover.
                    if (string.Equals(family.Variant, "cover", StringComparison.Ordinal)) {
                        candidate.Set("psd", "full");
                        candidate.Set("variant", "cover");
                    } else {
                        string psdHeight = string.Equals(request.PsdEndHeight, "full", StringComparison.Ordinal) ? "full" : "half";
                        candidate.Set("psd", psdHeight);
                    }
                    break;
                case "stair-block": {
                    // `createModule`'s stair-block branch: one solid stair box anchored on the
                    // pressed cell, its top one course up, the height read from the tool.
                    candidate.Type = "stair";
                    StationFootprints.RotateLocal(candidate.Rotation, 1, 0, out var sdx, out var sdy);
                    candidate.From = new StationPoint(candidate.X - sdx, candidate.Y - sdy, candidate.Z);
                    candidate.To = new StationPoint(candidate.X + sdx, candidate.Y + sdy, candidate.Z + 1);
                    candidate.Set(1, "width");
                    candidate.Set(true, "block");
                    double blockHeight = request.BlockHeight > 0 ? request.BlockHeight : 1;
                    candidate.Set("blockHeight", blockHeight == 0.5 ? "0.5" : "1");
                    break;
                }
                case "lift": {
                    // `liftModule`: the base is the floor cell at the shaft's lower-left corner
                    // and it serves the floor one interval up.
                    int interval = request.LiftInterval > 0 ? request.LiftInterval : 5;
                    candidate.From = new StationPoint(candidate.X, candidate.Y, candidate.Z);
                    candidate.To = new StationPoint(candidate.X, candidate.Y, candidate.Z + interval);
                    candidate.SetJson("rises", "[" + interval.ToString(System.Globalization.CultureInfo.InvariantCulture) + "]");
                    if (request.LiftSizeLarge) candidate.Set(3, "size");
                    if (string.Equals(request.LiftStyle, "steel", StringComparison.Ordinal) ||
                        string.Equals(request.LiftStyle, "glass", StringComparison.Ordinal)) {
                        candidate.Set("style", request.LiftStyle);
                    }
                    break;
                }
                case "walkway": {
                    // `walkwayModule`: a level run of whole cells along the stair facing, with
                    // its two endpoints authoritative for the length.
                    int run = request.WalkwayRun > 0 ? request.WalkwayRun : 30;
                    StairFacing(candidate.Rotation, out var wdx, out var wdy);
                    var near = new StationPoint(candidate.X, candidate.Y, candidate.Z);
                    var far = new StationPoint(candidate.X + wdx * run, candidate.Y + wdy * run, candidate.Z);
                    candidate.From = request.WalkwayDown ? far : near;
                    candidate.To = request.WalkwayDown ? near : far;
                    candidate.Set("dir", request.WalkwayDown ? "down" : "up");
                    if (request.Width > 1) candidate.Set(request.Width, "width");
                    if (request.BalustradeStyle == "steel" || request.BalustradeStyle == "glass")
                        candidate.Set("style", request.BalustradeStyle);
                    break;
                }
                default:
                    // Every remaining migrated type has an empty authored cfg.
                    break;
            }
            var requestedAlign = Metro.Sim.StationModuleAlign.Normalize(request.ModuleAlign);
            if (requestedAlign != null && Metro.Sim.StationModuleAlign.TrySpec(
                    candidate.Type,
                    candidate.Text("variant"),
                    candidate.Text("mount"),
                    candidate.Text("style"),
                    candidate.Config.ContainsKey("curtainHeight"),
                    out var alignSpec) &&
                !string.Equals(requestedAlign, alignSpec.DefaultAlign, StringComparison.Ordinal)) {
                candidate.Set("align", requestedAlign);
            }
            var requestedSpanAlign = Metro.Sim.StationModuleAlign.NormalizeSpan(request.ModuleSpanAlign);
            if (requestedSpanAlign != null &&
                Metro.Sim.StationModuleAlign.SupportsSpan(candidate.Type, candidate.Text("mount")) &&
                !string.Equals(requestedSpanAlign, Metro.Sim.StationModuleAlign.Cell, StringComparison.Ordinal)) {
                candidate.Set("spanAlign", requestedSpanAlign);
            }
            StationWallAim.AlignDecor(candidate, request.Hit);
            if (index != null) StationWallAim.SnapFixture(index, candidate, request);
            if (normAxis != 0 && StationModulePlacement.CanOrientCandidate(candidate)) {
                candidate.ApplyOrientedAnchor(candidate.X, candidate.Y, normAxis);
            }
            // Use the same snap for clicks and run slots before checking clearance.
            if (string.Equals(candidate.Type, "psd-end", StringComparison.Ordinal)) {
                if (string.Equals(candidate.Text("variant"), "cover", StringComparison.Ordinal))
                    StationPsdEndRules.TrySnapCover(index, candidate, request.TargetModuleId);
                else if (!request.SkipPsdCornerSnap)
                    StationPsdEndRules.TrySnap(index, candidate, request.PreviousPsdEnd);
            }
            if (!string.Equals(candidate.Type, "hanger", StringComparison.Ordinal) &&
                StationFootprints.IsCeilingHung(candidate.Type, new ModuleConfig(candidate.Config))) {
                candidate.CeilingAnchored = false;
                if (index == null) {
                    candidate.CeilingAnchored = true;
                } else if (StationCeilingAim.TryReconcile(index, StationModulePlacement.ToRecord(candidate), out int recZ, out bool recAnchored)) {
                    candidate.Z = recZ;
                    candidate.CeilingAnchored = recAnchored;
                }
            }
            draft = candidate;
            return true;
        }

        /// <summary>`cfg.flights` as the source's `createModule` writes one straight flight.</summary>
        internal static string FlightsJson(IReadOnlyList<(StationPoint From, StationPoint To)> flights) {
            if (flights == null || flights.Count == 0) return "[]";
            var sb = new System.Text.StringBuilder(flights.Count * 64 + 2);
            sb.Append('[');
            for (int i = 0; i < flights.Count; i++) {
                if (i > 0) sb.Append(',');
                var f = flights[i];
                sb.Append("{\"from\":{\"x\":").Append(Format(f.From.X))
                  .Append(",\"y\":").Append(Format(f.From.Y))
                  .Append(",\"z\":").Append(Format(f.From.Z))
                  .Append("},\"to\":{\"x\":").Append(Format(f.To.X))
                  .Append(",\"y\":").Append(Format(f.To.Y))
                  .Append(",\"z\":").Append(Format(f.To.Z)).Append("}}");
            }
            sb.Append(']');
            return sb.ToString();
        }

        static string FlightsJson(StationPoint from, StationPoint to) =>
            FlightsJson(new[] { (from, to) });

        static string Format(double value) =>
            value.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture);
    }

    /// <summary>
    /// The one candidate resolver for placement preview, drop and move (plan 16 §1.4).
    /// Inputs are the committed document, the tool's settings and one pick; the output
    /// is the normalized candidate plus a stable refusal code. Nothing here mutates the
    /// document, the history or the simulation.
    ///
    /// Ported from <c>app/tools/EquipmentTool.ts</c> (candidate construction) and
    /// <c>sim/placement.ts</c> (<c>moduleFloorOk</c>, <c>placementOnTrack</c>,
    /// <c>placementColliders</c>, <c>moveCandidate</c>, <c>movedModule</c>) for the
    /// migrated families. The order is the source's: build the candidate, apply its own
    /// snapping, then validate. A family the port does not cover is refused with
    /// <c>unsupported-family</c> before a commit can see it.
    /// </summary>
    public static class StationModulePlacement {
        /// <summary>
        /// Floor-standing pieces whose reserved volume must not share a block. The floor
        /// stickers are here for the same reason as a bench: a tactile tile or a vinyl mark
        /// is a slab at the floor top, and the source refuses it when its envelope crosses a
        /// block (`equipmentReason`'s flat-body list, which includes `isFloorSticker`).
        /// </summary>
        static readonly HashSet<string> BlockChecked = new HashSet<string>(StringComparer.Ordinal) {
            "gate", "tvm", "vending", "bench", "cubicle", "sink", "urinal",
            "bin", "extinguisher", "exit-light", "guidepost", "clock", "cctv", "tv", "sign", "linemap", "door", "glass",
            "tree", "desk", "parked-vehicle", "busstop",
            "tactile", "floor-mark", "court", "building", "stair", "roof",
            "ac-unit", "electrical-cabinet", "xray-scanner", "metal-detector", "rail-signal", "traffic-light", "street-lamp",
            "shelf", "checkout",
            // A 支柱 is a free-standing shaft: its envelope must not share a block (plan 28 §3).
            "pillar",
        };

        /// <summary>Resolve one request against the committed document.</summary>
        public static StationPlacementPlan Resolve(StationIndex index, StationPlacementRequest request) =>
            ResolveCore(index, request, null);

        /// <summary>Validate an already-constructed <see cref="StationEditDraft"/> against the committed document.</summary>
        public static StationPlacementPlan ValidateDraft(StationIndex index, StationEditDraft candidate) {
            var plan = new StationPlacementPlan();
            if (index == null) { plan.Reason = "no-document"; return plan; }
            if (candidate == null) { plan.Reason = "bad-request"; return plan; }
            plan.Candidate = candidate;
            plan.CellX = candidate.X;
            plan.CellY = candidate.Y;
            plan.CellZ = candidate.Z;
            plan.Reason = Validate(index, candidate, null, plan.ColliderIds, plan.UnverifiedIds, null);
            plan.SupportId = Support(index, candidate);
            return plan;
        }

        /// <summary>
        /// Resolve one batch tile using a collider candidate list prefiltered once for the
        /// whole run's bounding box. Produces the exact same verdict and collider list as
        /// <see cref="Resolve"/> without re-scanning <see cref="StationIndex.ModulesByTypeMap"/>
        /// for every tile.
        /// </summary>
        internal static StationPlacementPlan ResolveWithPrefilteredColliders(
            StationIndex index,
            StationPlacementRequest request,
            IReadOnlyList<StationModuleRecord> prefilteredColliders) =>
            ResolveCore(index, request, prefilteredColliders);

        static StationPlacementPlan ResolveCore(
            StationIndex index,
            StationPlacementRequest request,
            IReadOnlyList<StationModuleRecord> prefilteredColliders) {
            var plan = new StationPlacementPlan();
            if (index == null) { plan.Reason = "no-document"; return plan; }
            if (request == null) { plan.Reason = "bad-request"; return plan; }
            StationEditDraft candidate;
            if (request.Carried != null) {
                plan.IsMove = true;
                plan.AimInput = new StationPlacementAimInput(request.Hit, request.TargetModuleId, request.ModulePoint, request.CurtainHeight, request.MirrorHeight, request.DoorHeight);
                candidate = MoveCandidate(index, request, out var moveReason);
                if (candidate == null) { plan.Reason = moveReason; return plan; }
            } else {
                // §5.2(b): a fresh ramp dropped inside a head-house's plate lands in the bay
                // under the pointer, not on the street cell the pointer hit (`exitRunSnap`).
                // The snap replaces the base and turn **before** the candidate's endpoints are
                // laid, which is the source's order in `buildPlacementModule`.
                StationExitBaySnap? baySnap = null;
                if (StationModuleFamilies.IsStraightRampPalette(request.ToolType, request.StairStyle) && request.Hit.HasCell) {
                    StationModuleFamilies.RampSpec(request, out var run, out var rise);
                    int lanes = request.ToolType == "escalator" ? Math.Max(1, Math.Min(3, request.EscalatorWidth))
                        : StationRampRules.StairLanes(request.StairWidth);
                    if (StationExitSnapping.TrySnapRunToExitBay(index.Document.Modules,
                            request.Hit.X, request.Hit.Y, request.Hit.Z, run, rise, out var snap, out _, lanes)) {
                        baySnap = snap;
                    }
                }
                if (!StationModuleFamilies.TryCreate(index, request, baySnap, out candidate, out var createReason)) {
                    plan.Reason = createReason;
                    return plan;
                }
                // Plan 22 §2: a 门 dropped on a floor-standing 玻璃幕墙 fits into it
                // (`EquipmentTool`'s `snapDoorToCurtain`): the door takes the curtain's axis and
                // edge and centres its run on the curtain cell the pointer landed in. The source
                // runs this **before** validation, so the snapped door's own envelope is what the
                // clearance and collider checks read.
                if (candidate.Type == "door") {
                    if (!index.TryGetModule(request.TargetModuleId, out var host) ||
                        !TrySnapDoorToCurtain(index, candidate, host, request.ModulePoint, request.Hit)) {
                        foreach (var curtain in index.ModulesOfType("glass"))
                            if (TrySnapDoorToCurtain(index, candidate, curtain, null, request.Hit)) break;
                    }
                }
                if (candidate.Type == "glass" && !request.SkipCurtainStackSnap &&
                    StationFootprints.GlassStandsOnFloor(new ModuleConfig(candidate.Config))) {
                    TrySnapCurtainToStack(index, candidate, request.TargetModuleId, request.Hit);
                }
                if (candidate.Type == "lift") StationExitSnapping.TrySnapLift(index, candidate, request.TargetModuleId, request.ModulePoint);
                if (candidate.Type == "exit")
                    candidate.Set("name", StationModuleFamilies.NextExitName(index));
            }
            if (candidate.Type == "exit" && index.TryGetModule(request.TargetModuleId, out var ramp) &&
                StationExitSnapping.TrySnapExitToRamp(ToRecord(candidate), ramp, out var exitSnap, out _, index.Document.Modules)) {
                candidate.X = (int)Math.Round(exitSnap.X);
                candidate.Y = (int)Math.Round(exitSnap.Y);
                candidate.Z = (int)Math.Round(exitSnap.Z);
                candidate.ExactZ = null;
                candidate.Rotation = exitSnap.Rotation;
            }
            if (candidate.Type == "sign" && candidate.Text("mount") == "bracket" && !candidate.ExactZ.HasValue) {
                plan.Reason = "wall";
                return plan;
            }
            plan.Candidate = candidate;
            plan.CellX = candidate.X;
            plan.CellY = candidate.Y;
            plan.CellZ = candidate.Z;
            // A fresh run's corridor (`sim/openings.ts` `rampEnvelope`) and the **carve** that
            // shaves the blocks it passes through are one rule, committed together: the run
            // reserves its corridor and, in the same revision, `StationRampCarve` opens the
            // blocks the corridor sweeps. Only a straight single flight is ported, so a turning
            // run keeps its own stable refusal. A 楼梯块 is not a flight — it is one solid box —
            // so it takes the ordinary clearance path.
            plan.Reason = Validate(index, candidate, request.Carried, plan.ColliderIds, plan.UnverifiedIds, prefilteredColliders);
            if (plan.Ok && request.Carried == null && request.ToolType == "tv-double") {
                var opposite = candidate.Clone();
                opposite.Id += "-opposite";
                opposite.Rotation = (candidate.Rotation + 2) % 4;
                plan.Reason = Validate(index, opposite, null, plan.ColliderIds, plan.UnverifiedIds, prefilteredColliders);
                if (plan.Ok) plan.OppositeTv = opposite;
            }
            plan.SupportId = Support(index, candidate);
            return plan;
        }

        /// <summary>
        /// `snapDoorToCurtain`: fit a 门 dropped on a floor-standing 玻璃幕墙 into it. The door
        /// takes the curtain's axis and edge and centres its run on the run cell the pointer
        /// landed in, clamped so a 双开 leaf stays inside the panel. Returns false — leaving the
        /// door exactly where it was aimed — when the pick is not a curtain, is on another
        /// storey, or the run is too short for the door.
        /// </summary>
        public static bool CanOrientCandidate(StationEditDraft candidate) {
            if (candidate == null) return false;
            if (candidate.Config.ContainsKey("wallFace") || candidate.Config.ContainsKey("bracketFace")) return false;
            var record = ToRecord(candidate);
            if (StationFootprints.IsWallMounted(record)) return false;
            if (candidate.Type == "road" || candidate.Type == "track" || candidate.Type == "platform-edge" ||
                candidate.Type == "shop" || candidate.Type == "retail")
                return false;
            if (candidate.Type == "exit" && StationExitSnapping.IsHeadHouse(record)) return false;
            return true;
        }

        static bool TrySnapDoorToCurtain(StationIndex index, StationEditDraft door, StationModuleRecord host,
            StationPoint? point, StationPlacementHit hit) {
            if (host == null || !string.Equals(host.Type, "glass", StringComparison.Ordinal)) return false;
            if (!StationFootprints.GlassStandsOnFloor(host.Config)) return false;
            if (host.Z != door.Z) return false;
            if (StationFootprints.DoorHeightCells((int)Math.Round(door.Number("height", 2))) > StationFootprints.GlassSpec(host.Config).H) return false;
            int cellX, cellY;
            if (point.HasValue) {
                if (host.Axis != 0) {
                    var tile = StationBlockAxis.AxisTile(host.Axis, point.Value.X, point.Value.Y, host.Z);
                    cellX = tile.X;
                    cellY = tile.Y;
                } else {
                    cellX = (int)Math.Floor(point.Value.X);
                    cellY = (int)Math.Floor(point.Value.Y);
                }
            } else if (hit.HasCell) {
                cellX = hit.Solid ? hit.X : hit.PlaceX;
                cellY = hit.Solid ? hit.Y : hit.PlaceY;
            } else {
                return false;
            }
            var run = RunCells(host);
            int at = run.FindIndex(cell => (int)Math.Round(cell.X) == cellX && (int)Math.Round(cell.Y) == cellY);
            if (at < 0) return false;
            int width = Math.Max(1, door.Width);
            if (width > run.Count) return false;
            int first = Math.Max(0, Math.Min(run.Count - width, at - (width - 1) / 2));
            int nx = (int)Math.Round(run[first].X);
            int ny = (int)Math.Round(run[first].Y);
            door.ApplyOrientedAnchor(nx, ny, host.Axis);
            door.Rotation = StationFootprints.NormRot(host.Rotation);
            return true;
        }

        /// <summary>
        /// Port of <c>sim/placement.ts:snapCurtainToStack</c>: snap a floor-standing 玻璃幕墙 onto
        /// the top of a lower curtain wall so players can build full multi-row curtain-wall grids.
        /// Aligns elevation and facing edge with the lower curtain and clamps multi-cell widths
        /// inward into the contiguous supported row along its run axis.
        /// </summary>
        static bool TrySnapCurtainToStack(StationIndex index, StationEditDraft curtain, string targetModuleId,
            StationPlacementHit hit) {
            if (index == null || curtain == null || !hit.HasCell) return false;
            int nearX = hit.Solid ? hit.X : hit.PlaceX;
            int nearY = hit.Solid ? hit.Y : hit.PlaceY;
            int nearZ = hit.Solid ? hit.Z : hit.PlaceZ;

            StationModuleRecord host = null;
            if (!string.IsNullOrEmpty(targetModuleId) && index.TryGetModule(targetModuleId, out var direct) &&
                StationFootprints.IsCurtainStackHost(direct) &&
                !string.Equals(direct.Id, curtain.Id, StringComparison.Ordinal) &&
                StationFootprints.CurtainStackHostTopZ(direct) == nearZ) {
                host = direct;
            } else if (!StationFootprints.ModuleFloorOk(ToRecord(curtain), index)) {
                int wantRot = StationFootprints.NormRot(curtain.Rotation);
                StationModuleRecord fallback = null;
                void ScanStackHosts(IReadOnlyList<StationModuleRecord> list) {
                    if (host != null) return;
                    for (int i = 0; i < list.Count; i++) {
                        var candidateHost = list[i];
                        if (!StationFootprints.IsCurtainStackHost(candidateHost)) continue;
                        if (!string.IsNullOrEmpty(curtain.Id) &&
                            string.Equals(candidateHost.Id, curtain.Id, StringComparison.Ordinal)) continue;
                        if (StationFootprints.CurtainStackHostTopZ(candidateHost) != nearZ) continue;
                        var run = RunCells(candidateHost);
                        if (!run.Exists(cell => (int)Math.Round(cell.X) == nearX && (int)Math.Round(cell.Y) == nearY)) continue;
                        if (StationFootprints.NormRot(candidateHost.Rotation) % 2 == wantRot % 2) { host = candidateHost; return; }
                        if (fallback == null) fallback = candidateHost;
                    }
                }
                ScanStackHosts(index.ModulesOfType("glass"));
                ScanStackHosts(index.ModulesOfType("door"));
                if (host == null) host = fallback;
            }
            if (host == null) return false;

            int hostW = Math.Max(1, StationFootprints.CurtainStackHostWidth(host));
            int stackZ = StationFootprints.CurtainStackHostTopZ(host);
            int hostRot = StationFootprints.NormRot(host.Rotation);
            string hostAlign = StationFootprints.CurtainStackAlignOf(host);
            int curtainRot = StationFootprints.NormRot(curtain.Rotation);
            bool flipped = curtainRot == (hostRot + 2) % 4;
            int rot = flipped ? curtainRot : hostRot;
            string snappedAlign = StationFootprints.CurtainStackAlignForRot(hostRot, hostAlign, rot);
            if (string.Equals(snappedAlign, Metro.Sim.StationModuleAlign.Edge, StringComparison.Ordinal)) {
                curtain.Config.Remove("align");
                curtain.JsonKeys.Remove("align");
            } else {
                curtain.Set("align", snappedAlign);
            }
            int w = Math.Max(1, curtain.Width > 0 ? curtain.Width : StationFootprints.GlassSpec(new ModuleConfig(curtain.Config)).W);
            int hostAxis = host.Axis;
            // Same-width curtain aimed directly at a lower host aligns column-for-column on its grid bay.
            if (w == hostW) {
                int targetX = host.X, targetY = host.Y;
                if (flipped && hostW > 1) {
                    StationFootprints.RotateLocal(hostRot, 1, 0, out var huxD, out var huyD);
                    StationBlockAxis.AxisStep(host.X, host.Y, stackZ, hostAxis,
                        (hostW - 1) * (int)Math.Round(huxD), (hostW - 1) * (int)Math.Round(huyD), out targetX, out targetY);
                }
                curtain.ApplyOrientedAnchor(targetX, targetY, hostAxis);
                curtain.Z = stackZ;
                curtain.Rotation = rot;
                return true;
            }
            StationFootprints.RotateLocal(rot, 1, 0, out var uxD, out var uyD);
            int ux = (int)Math.Round(uxD), uy = (int)Math.Round(uyD);

            bool Supported(int cx, int cy) =>
                StationFootprints.IsSolidAt(index, cx, cy, stackZ) ||
                StationFootprints.IsExitFloorAt(index, cx, cy, stackZ) ||
                (stackZ == 0 && !StationFootprints.IsGroundHole(index, cx, cy)) ||
                StationFootprints.CurtainStackSupportedCell(index, cx, cy, stackZ, rot, curtain.Id, snappedAlign, hostAxis);

            int minOff = 0, maxOff = 0;
            if (Supported(nearX, nearY)) {
                while (minOff > -w) {
                    StationBlockAxis.AxisStep(nearX, nearY, stackZ, hostAxis, (minOff - 1) * ux, (minOff - 1) * uy, out int cx, out int cy);
                    if (!Supported(cx, cy)) break;
                    minOff--;
                }
                while (maxOff < w) {
                    StationBlockAxis.AxisStep(nearX, nearY, stackZ, hostAxis, (maxOff + 1) * ux, (maxOff + 1) * uy, out int cx, out int cy);
                    if (!Supported(cx, cy)) break;
                    maxOff++;
                }
            }
            int startOff = -((w - 1) / 2);
            if (maxOff - minOff + 1 >= w) {
                startOff = Math.Max(minOff, Math.Min(maxOff - w + 1, startOff));
            }
            StationBlockAxis.AxisStep(nearX, nearY, stackZ, hostAxis, startOff * ux, startOff * uy, out int sx, out int sy);
            curtain.ApplyOrientedAnchor(sx, sy, hostAxis);
            curtain.Z = stackZ;
            curtain.Rotation = rot;
            return true;
        }

        /// <summary>The cells a run covers, marched in its own turn (`track.rotateLocal` + `axisStep`).</summary>
        static List<StationPoint> RunCells(StationModuleRecord record) {
            int width = Math.Max(1, record.Width);
            var cells = new List<StationPoint>(width);
            for (int i = 0; i < width; i++) {
                StationFootprints.RotateLocal(record.Rotation, i, 0, out var dx, out var dy);
                StationBlockAxis.AxisStep(record.X, record.Y, record.Z, record.Axis,
                    (int)Math.Round(dx), (int)Math.Round(dy), out int nx, out int ny);
                cells.Add(new StationPoint(nx, ny, record.Z));
            }
            return cells;
        }

        /// <summary>
        /// The surface anchor a fresh piece or a carried one aims at. Port of
        /// <c>moduleAim</c>'s floor branch: a solid hit (or an exit pad floor) anchors on the
        /// block it hit, while an open-air plane or wall-adjacent hit anchors on the placement
        /// cell in front of the surface.
        /// </summary>
        public static StationPoint AimCell(StationPlacementRequest request) => AimCell(null, request);

        public static StationPoint AimCell(StationIndex index, StationPlacementRequest request) {
            var hit = request.Hit;
            var pieceType = request.Carried != null ? request.Carried.Type : request.ToolType;
            var pieceConfig = request.Carried != null ? request.Carried.Config : null;
            bool dualAc = (request.Carried == null && StationModuleFamilies.IsDualSurfacePalette(request.ToolType)) ||
                (request.Carried != null && string.Equals(request.Carried.Type, "ac-unit", StringComparison.Ordinal) &&
                 StationFootprints.IsCompactAcUnit(request.Carried.Config));
            if (dualAc) {
                if (hit.Solid && StationWallAim.IsSide(hit)) {
                    return new StationPoint(hit.PlaceX, hit.PlaceY, hit.Z - 1);
                }
                bool onDualSurface = hit.Solid ||
                    (index != null && (StationFootprints.IsExitFloorAt(index, hit.X, hit.Y, hit.Z) ||
                                       StationFootprints.IsFlatRoofFloorAt(index, hit.X, hit.Y, hit.Z)));
                return onDualSurface
                    ? new StationPoint(hit.X, hit.Y, hit.Z)
                    : new StationPoint(hit.PlaceX, hit.PlaceY, hit.PlaceZ);
            }
            // A wall piece is hung on a column's face: the hit names the course and the piece
            // stands on the floor at that column's foot (`moduleAim`'s wall branch).
            bool wallPiece = request.Carried != null
                ? StationFootprints.IsWallMounted(request.Carried)
                : StationModuleFamilies.IsWallPalette(request.ToolType);
            if (wallPiece) {
                string kind = pieceType;
                if (request.Carried == null &&
                    StationModuleFamilies.TryParse(request.ToolType, request.Variant, request.Width, out var family))
                    kind = family.Type;
                bool follow = StationWallAim.FollowsCourse(kind, pieceConfig);
                bool snap = request.Carried != null
                    ? string.Equals(request.Carried.Type, "exit", StringComparison.Ordinal)
                    : (request.ToolType ?? "").StartsWith("exit-doorway-", StringComparison.Ordinal);
                return StationWallAim.StandCell(index, hit, snap, follow);
            }
            // A ceiling-hung piece hangs from the underside overhead, not from the floor it is
            // pointed at (`moduleAim`'s ceiling branch).
            if (StationCeilingAim.IsCeilingPiece(pieceType, pieceConfig)) {
                return StationCeilingAim.Aim(index, request, pieceType);
            }
            bool onSurface = hit.Solid ||
                (index != null && (StationFootprints.IsExitFloorAt(index, hit.X, hit.Y, hit.Z) ||
                                   StationFootprints.IsFlatRoofFloorAt(index, hit.X, hit.Y, hit.Z)));
            return onSurface
                ? new StationPoint(hit.X, hit.Y, hit.Z)
                : new StationPoint(hit.PlaceX, hit.PlaceY, hit.PlaceZ);
        }

        // Mirrors Web's MOVABLE_TYPES. Bridge piers are laid out by their owning bridge.
        static readonly HashSet<string> MovableTypes = new HashSet<string>(StringComparer.Ordinal) {
            "tree", "monitor", "traffic-light", "street-lamp", "rail-signal", "hanger", "court", "building", "ac-unit",
            "electrical-cabinet", "xray-scanner", "metal-detector", "tactile", "floor-mark", "gate", "psd-end", "fence", "tvm",
            "vending", "bench", "shelf", "desk", "checkout", "cubicle", "sink", "urinal", "mirror",
            "guidepost", "parked-vehicle", "busstop", "bin", "extinguisher", "exit-light", "vent", "light", "clock", "cctv", "tunnel-fixture",
            "billboard", "glass", "door", "calligraphy", "linemap", "tv", "sign", "exit",
            "pillar", "stair", "escalator", "walkway"
        };

        public static bool IsMovableModule(StationModuleRecord module) =>
            module != null && MovableTypes.Contains(module.Type) &&
            (module.Type != "pillar" || string.IsNullOrEmpty(module.Config.Text("bridgeId")));

        /// <summary>The carried piece at its aimed cell and turn (<c>moveCandidate</c>).</summary>
        static StationEditDraft MoveCandidate(StationIndex index, StationPlacementRequest request, out string reason) {
            reason = "";
            var source = request.Carried;
            if (!IsMovableModule(source)) { reason = "unsupported-family"; return null; }
            if (!request.Hit.HasCell) { reason = "no-hit"; return null; }
            // A wall panel and a hung fitting anchor on their support, not on the floor
            // the pointer is over (`moduleAim`'s wall/ceiling branches). A visible hanger
            // hit supplies its own bar anchor; other wall/ceiling mounts keep their explicit
            // refusal until wall/ceiling plane aim is ported.
            bool hangerProp = StationFootprints.IsCeilingHung(source) &&
                HangerAcceptsPiece(source.Type, source.Config.Text("variant"), source.Config.Text("mount"));
            bool hangerAim = hangerProp &&
                index != null && !string.IsNullOrEmpty(request.TargetModuleId) &&
                index.TryGetModule(request.TargetModuleId, out var host) &&
                string.Equals(host.Type, "hanger", StringComparison.Ordinal);
            // A hung fitting moves with the same ceiling aim a fresh one uses: it hangs from the
            // slab overhead or from a visible hanger's bar; with neither, the move is refused.
            var at = AimCell(index, request);
            int x = (int)Math.Round(at.X), y = (int)Math.Round(at.Y), z = (int)Math.Round(at.Z);
            bool hangerAtStand = hangerProp && StationCeilingAim.HangerCellAt(index, x, y, z);
            int moveAxis = source.Axis != 0 ? source.Axis : StationBlockAxis.AxisDegrees(request.Axis);
            bool topOver = index != null && StationCeilingAim.TopBlockOver(index, x, y, z, moveAxis);
            if (StationFootprints.IsCeilingHung(source) &&
                !string.Equals(source.Type, "hanger", StringComparison.Ordinal) &&
                !hangerAim && !hangerAtStand && !topOver) {
                reason = "unsupported-mount";
                return null;
            }
            bool slimPillar = string.Equals(source.Type, "pillar", StringComparison.Ordinal) &&
                              !string.Equals(source.Config.Text("size"), "thick", StringComparison.Ordinal);
            int rot = slimPillar
                ? ((request.Rotation % 9) + 9) % 9
                : StationFootprints.NormRot(request.Rotation);
            bool moveDualWall = source.Type == "ac-unit" && StationFootprints.IsCompactAcUnit(source.Config) &&
                request.Hit.Solid && StationWallAim.IsSide(request.Hit);
            if (StationFootprints.IsWallMounted(source) || moveDualWall)
                rot = StationWallAim.FaceRotation(request.Hit, rot);
            var draft = DraftOf(source);
            if (source.Type == "ac-unit" && StationFootprints.IsCompactAcUnit(source.Config)) {
                if (moveDualWall) {
                    draft.Set("mount", "wall");
                    draft.Config.Remove("align");
                    draft.JsonKeys.Remove("align");
                } else {
                    draft.Config.Remove("mount");
                    draft.JsonKeys.Remove("mount");
                    draft.Config.Remove("wallFace");
                    draft.JsonKeys.Remove("wallFace");
                }
            }
            if (source.Type == "light" && source.Config.Text("variant") == "rectangular" && request.LightPosition.HasValue)
                draft.Set(request.LightPosition.Value, "position");
            draft.Id = source.Id;
            draft.SourceId = source.Id;
            // A run's own endpoints (and saved multi-flight segments) are world cells: re-lay them
            // about the carried anchor using the exact `movedModule` rotation convention (stair blocks
            // turn CCW; straight/turning stairs, escalators and walkways turn CW).
            if (source.Type == "stair" || source.Type == "escalator" || source.Type == "walkway") {
                bool blocky = source.Type == "stair" && source.Config.Bool("block");
                int steps = ((rot - StationFootprints.NormRot(source.Rotation)) % 4 + 4) % 4;
                StationPoint ShiftPoint(StationPoint p) {
                    double dx = p.X - source.X;
                    double dy = p.Y - source.Y;
                    for (int s = 0; s < steps; s++) {
                        double nx = blocky ? -dy : dy;
                        double ny = blocky ? dx : -dx;
                        dx = nx;
                        dy = ny;
                    }
                    return new StationPoint(x + dx, y + dy, z + (p.Z - source.Z));
                }
                if (source.From.HasValue && source.To.HasValue) {
                    draft.From = ShiftPoint(source.From.Value);
                    draft.To = ShiftPoint(source.To.Value);
                } else if (!blocky) {
                    reason = "unsupported-family";
                    return null;
                }
                if (source.Type == "stair" && !blocky) {
                    var oldFlights = StationRampRules.FlightsOf(source);
                    if (oldFlights.Count > 0) {
                        var movedFlights = new List<(StationPoint From, StationPoint To)>(oldFlights.Count);
                        for (int fi = 0; fi < oldFlights.Count; fi++) {
                            movedFlights.Add((ShiftPoint(oldFlights[fi].From), ShiftPoint(oldFlights[fi].To)));
                        }
                        draft.SetJson("flights", StationModuleFamilies.FlightsJson(movedFlights));
                    }
                }
            }
            // A ground 出入口 keeps the offset of the course it was mounted on.
            if (source.Type == "exit" && source.Config.Text("style") == "doorway" && source.Config.Has("mountZ")) {
                draft.Set("mountZ", FormatNumber(StationWallAim.IsSide(request.Hit) ? request.Hit.Z :
                    z + (source.Config.Number("mountZ", source.Z) - source.Z)));
            }
            draft.X = x;
            draft.Y = y;
            draft.Z = z;
            draft.Rotation = rot;
            if (source.Axis != 0) {
                draft.ApplyOrientedAnchor(x, y, source.Axis);
            } else if (request.Axis != 0 && CanOrientCandidate(draft)) {
                draft.ApplyOrientedAnchor(x, y, StationBlockAxis.AxisDegrees(request.Axis));
            }
            if (StationFootprints.IsCeilingHung(source) &&
                !string.Equals(source.Type, "hanger", StringComparison.Ordinal)) {
                draft.CeilingAnchored = false;
                if (index != null && StationCeilingAim.TryReconcile(index, ToRecord(draft), out int recZ, out bool recAnchored)) {
                    draft.Z = recZ;
                    draft.CeilingAnchored = recAnchored;
                } else {
                    draft.CeilingAnchored = topOver;
                }
            }
            draft.ExactZ = source.ExactZ == source.Z || (source.Type == "sign" && source.Config.Text("mount") == "bracket")
                ? (double?)null : z + source.ExactZ - source.Z;
            StationWallAim.AlignDecor(draft, request.Hit);
            if (index != null) StationWallAim.SnapFixture(index, draft, request);
            if (draft.Type == "floor-mark" && index != null && index.Document.Lines.Count > 0)
                StationPlatformDoorways.SnapFloorMark(index, draft);
            if (draft.Type == "psd-end") {
                if (draft.Text("variant") == "cover") {
                    if (!StationPsdEndRules.TrySnapCover(index, draft, request.TargetModuleId) &&
                        !string.IsNullOrEmpty(request.TargetModuleId))
                        StationPsdEndRules.TrySnapCover(index, draft, null);
                } else {
                    StationPsdEndRules.TrySnap(index, draft);
                }
            }
            if (draft.Type == "glass" && StationFootprints.GlassStandsOnFloor(new ModuleConfig(draft.Config))) {
                TrySnapCurtainToStack(index, draft, request.TargetModuleId, request.Hit);
            }
            return draft;
        }

        /// <summary>A draft that carries one placed record's authored facts unchanged.</summary>
        public static StationEditDraft DraftOf(StationModuleRecord record) {
            var draft = new StationEditDraft {
                Id = record.Id, Type = record.Type, X = record.X, Y = record.Y, Z = record.Z,
                Rotation = record.Rotation,
                ExactRotation = Metro.Sim.StationBlockAxis.IsInteger(record.ExactRotation) ? (double?)null : record.ExactRotation,
                Axis = record.Axis,
                HasRailOffset = record.HasRailOffset,
                RailOffsetX = record.RailOffsetX,
                RailOffsetY = record.RailOffsetY,
                Diversion = record.Diversion,
                JunctionSide = record.JunctionSide,
                Width = record.Width, Depth = record.Depth, Height = record.Height,
                CeilingAnchored = record.CeilingAnchored, From = record.From, To = record.To,
                PanelHeight = record.PanelHeight, OffsetX = record.OffsetX, OffsetY = record.OffsetY,
                SourceId = record.Id, ExactZ = record.ExactZ == record.Z ? (double?)null : record.ExactZ,
            };
            var config = record.Config;
            foreach (var key in config.Keys) {
                var text = config.Text(key);
                if (text.Length == 0) continue;
                if (text[0] == '{' || text[0] == '[') draft.SetJson(key, text);
                else draft.Set(key, text);
            }
            return draft;
        }

        /// <summary>The candidate as the typed record the footprint and clearance ports read.</summary>
        public static StationModuleRecord ToRecord(StationEditDraft draft) {
            var facts = new ModuleFacts {
                Id = draft.Id, Type = draft.Type, X = draft.X, Y = draft.Y, Z = draft.Z,
                Rotation = draft.Rotation,
                ExactRotation = draft.ExactRotation ?? draft.Rotation,
                Axis = draft.Axis,
                HasRailOffset = draft.HasRailOffset,
                RailOffsetX = draft.RailOffsetX,
                RailOffsetY = draft.RailOffsetY,
                Diversion = draft.Diversion,
                JunctionSide = draft.JunctionSide,
                Width = draft.Width, Depth = draft.Depth,
                CeilingAnchored = draft.CeilingAnchored,
                Config = new ModuleConfig(draft.Config),
                ExactZ = draft.ExactZ ?? draft.Z,
            };
            if (draft.From.HasValue) facts.From = new ModuleFacts.Point {
                X = (int)Math.Round(draft.From.Value.X), Y = (int)Math.Round(draft.From.Value.Y),
                Z = (int)Math.Round(draft.From.Value.Z), HasValue = true,
            };
            if (draft.To.HasValue) facts.To = new ModuleFacts.Point {
                X = (int)Math.Round(draft.To.Value.X), Y = (int)Math.Round(draft.To.Value.Y),
                Z = (int)Math.Round(draft.To.Value.Z), HasValue = true,
            };
            return new StationModuleRecord(draft.Id, draft.Type, draft.X, draft.Y, draft.Z, draft.Rotation,
                draft.Width, draft.Depth, draft.Height, draft.CeilingAnchored, draft.From, draft.To,
                Array.Empty<string>(), "", facts, draft.PanelHeight, draft.OffsetX, draft.OffsetY);
        }

        /// <summary>
        /// The source's validation order for one candidate: opening/layer rules, the
        /// flat body's block overlap, the ground under its footprint, the rail bed, other
        /// pieces, then the wall/ceiling support its mount needs.
        /// </summary>
        static string Validate(StationIndex index, StationEditDraft draft, StationModuleRecord carried,
            List<string> colliders, List<string> unverified,
            IReadOnlyList<StationModuleRecord> prefilteredColliders = null) {
            var record = ToRecord(draft);
            if (draft.Type == "lift" && index.TryGetModule(draft.Text("exitId"), out var parent) &&
                StationExitSnapping.TryLiftBay(parent, record, out _)) {
                var existing = StationExitSnapping.AttachedLift(parent, index.ModulesOfType("lift"), draft.Id);
                if (existing != null) { colliders.Add(existing.Id); return "occupied"; }
            }
            if (!StationFootprints.TryClearance(record, index, out var box, out _)) return "unsupported-family";
            // A doorway exit is a shallow sign on a block face: it may sit at any height
            // at or above the ground, while a real head-house belongs to the street.
            if (draft.Type == "exit") {
                var style = draft.Text("style");
                bool placed = carried == null;
                if (style == "doorway") {
                    if (placed && draft.Z < 0) return "exit-below-ground";
                } else if (style == "virtual") {
                    if (draft.Z < 0) return "outdoor-below-ground";
                } else if (placed && (draft.Z < 0 || draft.Z > 3)) {
                    return "exit-on-slab";
                }
            }
            // A street tree is surface decor: it never grows below the street plane. A shelter,
            // post camera and a traffic light are the same (`equipmentReason`'s outdoor-below-ground group).
            if (draft.Z < 0 && (draft.Type == "tree" || draft.Type == "busstop" || draft.Type == "traffic-light" ||
                                draft.Type == "street-lamp" || draft.Type == "guidepost" || draft.Type == "building" ||
                                (draft.Type == "cctv" && string.Equals(draft.Text("variant"), "post", StringComparison.Ordinal))))
                return "outdoor-below-ground";
            if (draft.Z < 0 && string.Equals(draft.Type, "roof", StringComparison.Ordinal) &&
                StationRoofRules.IsVariant(draft.Text("variant")))
                return "exit-on-slab";
            // A flat body must not intersect a block. Wall and ceiling mounts reserve a
            // panel band or a hung column instead and are answered by their own rule.
            bool hung = StationFootprints.IsCeilingHung(record);
            bool wall = StationFootprints.IsWallMounted(record);
            // A run's own corridor cuts the blocks it passes through (StationRampCarve), and
            // the cut keeps the floor its base stands on, so the run is not refused for the
            // ground it is about to open. A 楼梯块 is a solid box and keeps the block test.
            bool run = StationModuleFamilies.IsRamp(draft.Type) && !draft.Bool("block");
            bool ceilingBlockCheck = hung && !string.Equals(draft.Type, "hanger", StringComparison.Ordinal);
            if (((!hung && !wall && !run && BlockChecked.Contains(draft.Type)) || ceilingBlockCheck) && !box.IsEmpty) {
                const double eps = 1e-9;
                int pad = box.HasObb || (index.PlanIndex != null && index.PlanIndex.HasPlans) ? 3 : 0;
                int minX = (int)Math.Floor(box.X0 + eps) - pad, maxX = (int)Math.Ceiling(box.X1 - eps) - 1 + pad;
                int minY = (int)Math.Floor(box.Y0 + eps) - pad, maxY = (int)Math.Ceiling(box.Y1 - eps) - 1 + pad;
                int minZ = (int)Math.Floor(box.Z0 + eps), maxZ = (int)Math.Ceiling(box.Z1 - eps) - 1;
                for (int cx = minX; cx <= maxX; cx++) {
                    for (int cy = minY; cy <= maxY; cy++) {
                        for (int cz = minZ; cz <= maxZ; cz++) {
                            var cell = index.GetCell(cx, cy, cz);
                            if (cell == null || !cell.IsSolid) continue;
                            var unit = StationFootprints.CellCollisionBox(cell);
                            if (box.Overlaps(unit, eps)) return "occupied";
                        }
                    }
                }
            }
            if (draft.Type == "hanger") {
                int pad = record.Axis != 0 || (index.PlanIndex != null && index.PlanIndex.HasPlans) ? 3 : 0;
                foreach (var body in StationHangerRules.ConflictBoxes(record)) {
                    for (int x = (int)Math.Floor(body.X0) - pad; x < body.X1 + pad; x++)
                        for (int y = (int)Math.Floor(body.Y0) - pad; y < body.Y1 + pad; y++)
                            for (int z = (int)Math.Floor(body.Z0); z < body.Z1; z++)
                                if (index.GetCell(x, y, z) is StationCellRecord cell && cell.IsSolid &&
                                    body.Overlaps(StationFootprints.CellCollisionBox(cell))) return "occupied";
                }
            }
            CollectColliders(index, record, box, colliders, unverified, prefilteredColliders);
            if (wall) {
                string backingId = draft.Type == "sign" && draft.Text("mount") != "bracket"
                    ? draft.Text("boothId") : draft.Text("pillarId");
                if (draft.Type == "sign" && draft.Text("mount") == "bracket") {
                    if (!string.IsNullOrEmpty(backingId) && !index.TryGetModule(backingId, out _)) return "wall";
                    var plan = StationBracketFaces.TryPose(record.Config, out var face)
                        ? StationBracketFaces.Plan(record.X, record.Y, face, StationFootprints.SignBoardWidth(record.Config) + 0.12)
                        : null;
                    if (string.IsNullOrEmpty(backingId) && plan != null &&
                        !StationBracketFaces.Supported(index.GetCell(record.X, record.Y, record.Z + 1), face) &&
                        !StationBracketFaces.SupportedOnCover(index, record.X, record.Y, record.Z + 1, face))
                        return "wall";
                    int pad = index.PlanIndex != null && index.PlanIndex.HasPlans ? 2 : 0;
                    for (int x = (int)Math.Floor(box.X0 + 1e-8) - pad; x < box.X1 - 1e-8 + pad; x++)
                        for (int y = (int)Math.Floor(box.Y0 + 1e-8) - pad; y < box.Y1 - 1e-8 + pad; y++)
                            for (int z = (int)Math.Floor(box.Z0 + 1e-8); z < box.Z1 - 1e-8; z++)
                                if (index.GetCell(x, y, z) is StationCellRecord cell && cell.IsSolid &&
                                    (plan == null || StationBracketFaces.IntersectsCell(plan, box, cell))) return "occupied";
                } else if (StationBracketFaces.TryWallFace(record.Config, out var wallFace)) {
                    if (!StationFootprints.TryWallFaceSpec(record, out var wallSpec)) return "wall";
                    if (!string.IsNullOrEmpty(backingId)) {
                        if (!index.TryGetModule(backingId, out _)) return "wall";
                    } else if (!StationBracketFaces.WallFaceSupported(index, record.X, record.Y, wallFace, wallSpec)) {
                        return "wall";
                    }
                    var plan = StationBracketFaces.WallFacePlan(record.X, record.Y, wallFace, wallSpec.HalfW, wallSpec.Depth);
                    int pad = index.PlanIndex != null && index.PlanIndex.HasPlans ? 2 : 0;
                    for (int x = (int)Math.Floor(box.X0 + 1e-8) - pad; x < box.X1 - 1e-8 + pad; x++)
                        for (int y = (int)Math.Floor(box.Y0 + 1e-8) - pad; y < box.Y1 - 1e-8 + pad; y++)
                            for (int z = (int)Math.Floor(box.Z0 + 1e-8); z < box.Z1 - 1e-8; z++)
                                if (index.GetCell(x, y, z) is StationCellRecord cell && cell.IsSolid &&
                                    StationBracketFaces.IntersectsCell(plan, box, cell)) return "occupied";
                }
                if (index.TryGetModule(backingId, out var backing)) {
                    if (!StationWallAim.SupportsFixture(backing, record))
                        return backing.Type == "booth" ? "booth-width" : "wall";
                } else if (!StationBracketFaces.TryPose(record.Config, out _) &&
                    !StationBracketFaces.TryWallFace(record.Config, out _) &&
                    !WallSupport(index, record, draft.ExactZ.HasValue ? box : (StationBox?)null)) return "wall";
                return colliders.Count > 0 ? "occupied" : "";
            }
            bool cover = draft.Type == "psd-end" && draft.Text("variant") == "cover";
            if (cover) {
                if (!StationPsdEndRules.HasCoverSupport(index, record)) return "floor";
                const double eps = 1e-8;
                int minX = (int)Math.Floor(box.X0 + eps), maxX = (int)Math.Ceiling(box.X1 - eps) - 1;
                int minY = (int)Math.Floor(box.Y0 + eps), maxY = (int)Math.Ceiling(box.Y1 - eps) - 1;
                int minZ = (int)Math.Floor(box.Z0 + eps), maxZ = (int)Math.Ceiling(box.Z1 - eps) - 1;
                var plan = new (double, double)[] { (box.X0, box.Y0), (box.X1, box.Y0), (box.X1, box.Y1), (box.X0, box.Y1) };
                for (int cx = minX; cx <= maxX; cx++) {
                    for (int cy = minY; cy <= maxY; cy++) {
                        for (int cz = minZ; cz <= maxZ; cz++) {
                            var cell = index.GetCell(cx, cy, cz);
                            if (cell != null) {
                                if (cell.IsSolid && StationBracketFaces.IntersectsCell(plan, box, cell)) return "occupied";
                            } else if (cz == 0 && StationFootprints.IsSolidAt(index, cx, cy, 0)) {
                                return "occupied";
                            }
                        }
                    }
                }
            }
            if (!cover && !hung && draft.Type != "escalator" && draft.Type != "roof") {
                bool floorOk;
                try { floorOk = StationFootprints.ModuleFloorOk(record, index); }
                catch (NotSupportedException) { return "unsupported-family"; }
                if (!floorOk) return draft.Type == "lift" ? "lift-footprint" : "floor";
                // A 自动步道 lies on the floor for its whole run: the belt is a surface over
                // solid ground, not a hole (`walkways.ts`: "the floor it lies on must be there").
                if (draft.Type == "walkway" && !StationFootprints.WalkwayFloorOk(record, index)) return "floor";
            }
            if (PlacementOnTrack(index, draft, record, hung)) return "track";
            // A canopy stands on its posts, so those cells need floor even though the roof
            // itself skips the floor rule (`moduleFloorOk`'s canopy footprint).
            if (string.Equals(draft.Type, "roof", StringComparison.Ordinal) &&
                string.Equals(draft.Text("variant"), "canopy", StringComparison.Ordinal)) {
                var planIdx = index.PlanIndex;
                foreach (var post in StationRoofRules.PostCells(record)) {
                    if (planIdx != null && planIdx.HasPlans) {
                        StationBlockAxis.OrientedCellCenter(post.X, post.Y, record.Axis, out double wx, out double wy);
                        if (planIdx.EntryAt(wx, wy, post.Z, 1e-4) != null) continue;
                    }
                    if (StationFootprints.IsSolidAt(index, post.X, post.Y, post.Z) ||
                        StationFootprints.IsFlatRoofFloorAt(index, post.X, post.Y, post.Z)) continue;
                    return "floor";
                }
            }
            if (colliders.Count > 0) return "occupied";
            if (draft.Type == "escalator" && record.From.HasValue && record.To.HasValue) {
                double lower = Math.Min(record.From.Value.Z, record.To.Value.Z);
                var planIdx = index.PlanIndex;
                foreach (var landing in StationRampRules.EscalatorLandings(record)) {
                    if (landing.Z != lower) continue;
                    int lx = landing.X, ly = landing.Y;
                    if (record.Axis != 0) {
                        StationBlockAxis.OrientedModuleCell(record.X, record.Y, record.Axis, lx, ly, landing.Z, out lx, out ly);
                    }
                    bool supported = StationFootprints.IsSolidAt(index, lx, ly, landing.Z) ||
                        StationFootprints.IsExitFloorAt(index, lx, ly, landing.Z) ||
                        StationFootprints.IsFlatRoofFloorAt(index, lx, ly, landing.Z);
                    if (!supported && (record.Axis != 0 || (planIdx != null && planIdx.HasPlans))) {
                        double wx, wy;
                        if (record.Axis != 0) {
                            StationBlockAxis.OrientedCellCenter(lx, ly, record.Axis, out wx, out wy);
                        } else {
                            wx = lx + 0.5 + record.RailOffsetX;
                            wy = ly + 0.5 + record.RailOffsetY;
                        }
                        if (planIdx != null && planIdx.HasPlans && planIdx.EntryAt(wx, wy, landing.Z, 1e-4) != null) {
                            supported = true;
                        } else {
                            int fx = (int)Math.Floor(wx), fy = (int)Math.Floor(wy);
                            if (planIdx == null || !planIdx.HasPlanAt(fx, fy, landing.Z)) {
                                supported = StationFootprints.IsSolidAt(index, fx, fy, landing.Z) ||
                                    StationFootprints.IsExitFloorAt(index, fx, fy, landing.Z) ||
                                    StationFootprints.IsFlatRoofFloorAt(index, fx, fy, landing.Z);
                            }
                        }
                    }
                    if (!supported) return "escalator-bases";
                }
            }
            if (hung && !CeilingSupport(index, record, draft)) return "ceiling";
            return "";
        }

        /// <summary>
        /// The validation half of <see cref="Resolve"/> for a **rewritten** piece (plan 28 §3: a
        /// 支柱 grown by one armed section). The candidate keeps the placed record's id, so the
        /// collider walk skips the old shaft itself and judges only the span the growth adds.
        /// </summary>
        public static string ValidateExtension(StationIndex index, StationModuleRecord carried,
            StationEditDraft draft, List<string> colliders, List<string> unverified) {
            if (index == null || draft == null) return "no-document";
            var record = ToRecord(draft);
            if (!StationFootprints.TryClearance(record, index, out _, out _)) return "unsupported-family";
            return Validate(index, draft, carried, colliders, unverified);
        }

        /// <summary>
        /// Port of <c>placementOnTrack</c>: the cells a piece is anchored by, the visible
        /// <c>floor.track</c> finish, a dug bed (a track module's cells) and — for a
        /// floor-standing piece — the trench one course above.
        /// </summary>
        static bool PlacementOnTrack(StationIndex index, StationEditDraft draft, StationModuleRecord record, bool hung) {
            StationPoint[] baseCells;
            try { baseCells = BaseCells(record); }
            catch (NotSupportedException) { baseCells = new[] { record.Point }; }
            foreach (var cell in baseCells) {
                int x = (int)Math.Round(cell.X), y = (int)Math.Round(cell.Y);
                var authored = index.GetCell(x, y, draft.Z);
                if (authored != null && authored.IsSolid &&
                    string.Equals(authored.FinishTop, "floor.track", StringComparison.Ordinal)) return true;
                if (TrackCellAt(index, x, y, draft.Z)) return true;
                if (!hung && TrackCellAt(index, x, y, draft.Z + 1)) return true;
            }
            return false;
        }

        /// <summary>The cells a piece is anchored by (<c>baseCells</c>): a run/room its footprint, everything else its own cell.</summary>
        static StationPoint[] BaseCells(StationModuleRecord record) {            switch (record.Type) {
                case "exit":
                    return new[] { record.Point };
                case "retail":
                case "shop":
                case "booth":
                case "platform-edge":
                case "billboard":
                case "glass":
                case "mirror":
                case "calligraphy":
                case "linemap":
                case "monitor":
                case "parked-vehicle":
                case "busstop":
                case "shelf":
                case "vending":
                case "desk":
                case "xray-scanner":
                case "checkout":
                case "bench":
                case "extinguisher":
                case "door":
                case "court":
                case "building":
                case "track":
                case "lift":
                    return StationFootprints.Footprint(record);
                case "hanger":
                    return string.Equals(record.Config.Text("mount"), "post", StringComparison.Ordinal)
                        ? new[] { StationHangerRules.PostCell(record) }
                        : StationFootprints.Footprint(record);
                default:
                    return new[] { record.Point };
            }
        }

        static bool TrackCellAt(StationIndex index, int x, int y, int z) {
            foreach (var track in index.ModulesOfType("track")) {
                if (track.Z != z) continue;
                foreach (var cell in StationFootprints.TrackCells(track))
                    if (cell.X == x && cell.Y == y) return true;
            }
            return false;
        }

        /// <summary>
        /// Port of <c>placementColliders</c> for the migrated families. The source's
        /// documented exceptions that concern these families are kept — a piece never
        /// collides with itself, an exit shares space with a stair/escalator, and a floor
        /// sticker lies under a screen-door strip or a gate leaf — while a neighbour
        /// whose envelope this packet cannot derive is reported, not guessed.
        /// </summary>
        /// <summary>
        /// Scan <see cref="StationIndex.ModulesByTypeMap"/> once for a multi-tile run's bounding
        /// box (used by <see cref="StationPsdEndRules.ResolveCoverPlacement"/>) so per-tile
        /// validation skips unrelated outdoor surfaces, other PSD covers, and distant
        /// coarse-bounded modules in O(M + W) instead of O(W × M).
        /// </summary>
        /// <summary>
        /// Fast batch planner for homogeneous 1×1 thin-roof drags: pre-filters candidate colliders
        /// and track cells once for the drag's bounding box so per-tile validation is O(1) on open
        /// cells while falling back to <see cref="ResolveWithPrefilteredColliders"/> whenever a
        /// cell overlaps a Z-matching placed module.
        /// </summary>
        public static void PlanThinRoofBatch(
            StationIndex index,
            IReadOnlyList<StationCellKey> cells,
            int rotation,
            string plateSnap,
            Func<StationCellKey, bool> isExistingRoof,
            List<StationPlacementPlan> accepted,
            List<StationPlacementPlan> refused) {
            if (index == null || cells == null || cells.Count == 0) return;
            string snap = plateSnap ?? "";
            int z = cells[0].Z;
            int minX = cells[0].X, maxX = cells[0].X, minY = cells[0].Y, maxY = cells[0].Y;
            for (int i = 1; i < cells.Count; i++) {
                var c = cells[i];
                if (c.X < minX) minX = c.X;
                if (c.X > maxX) maxX = c.X;
                if (c.Y < minY) minY = c.Y;
                if (c.Y > maxY) maxY = c.Y;
            }
            double boxZ0, boxZ1;
            if (string.Equals(snap, "lower", StringComparison.Ordinal)) {
                boxZ0 = z;
                boxZ1 = z + 0.25;
            } else if (string.Equals(snap, "upper", StringComparison.Ordinal)) {
                boxZ0 = z + 0.75;
                boxZ1 = z + 1.0;
            } else {
                boxZ0 = z + 6.0;
                boxZ1 = z + 6.25;
            }
            const double eps = 1e-9;
            int cellZ0 = (int)Math.Floor(boxZ0 + eps);
            int cellZ1 = (int)Math.Ceiling(boxZ1 - eps) - 1;
            var runBounds = new StationBox(minX, minY, boxZ0, maxX + 1, maxY + 1, boxZ1);
            var candidates = CollectCandidateCollidersForBounds(index, "roof", false, runBounds);
            Dictionary<StationCellKey, List<StationModuleRecord>> collidersByCell = null;
            for (int i = 0; i < candidates.Count; i++) {
                var placed = candidates[i];
                if (!StationFootprints.TryClearance(placed, index, out var other, out _)) {
                    // Preserve unverified/unsupported fallback for tiles near this module.
                    collidersByCell ??= new Dictionary<StationCellKey, List<StationModuleRecord>>();
                    var key = new StationCellKey(placed.X, placed.Y, 0);
                    if (!collidersByCell.TryGetValue(key, out var list)) {
                        list = new List<StationModuleRecord>();
                        collidersByCell[key] = list;
                    }
                    list.Add(placed);
                    continue;
                }
                if (other.IsEmpty || !runBounds.Overlaps(other, eps)) continue;
                int cx0 = Math.Max(minX, (int)Math.Floor(other.X0));
                int cx1 = Math.Min(maxX, (int)Math.Ceiling(other.X1) - 1);
                int cy0 = Math.Max(minY, (int)Math.Floor(other.Y0));
                int cy1 = Math.Min(maxY, (int)Math.Ceiling(other.Y1) - 1);
                collidersByCell ??= new Dictionary<StationCellKey, List<StationModuleRecord>>();
                for (int cx = cx0; cx <= cx1; cx++) {
                    for (int cy = cy0; cy <= cy1; cy++) {
                        var key = new StationCellKey(cx, cy, 0);
                        if (!collidersByCell.TryGetValue(key, out var list)) {
                            list = new List<StationModuleRecord>();
                            collidersByCell[key] = list;
                        }
                        list.Add(placed);
                    }
                }
            }
            HashSet<StationCellKey> trackCells = null;
            var tracks = index.ModulesOfType("track");
            if (tracks.Count > 0) {
                for (int i = 0; i < tracks.Count; i++) {
                    var t = tracks[i];
                    if (t == null || (t.Z != z && t.Z != z + 1)) continue;
                    foreach (var pt in StationFootprints.TrackCells(t)) {
                        int tx = (int)Math.Round(pt.X), ty = (int)Math.Round(pt.Y);
                        if (tx < minX || tx > maxX || ty < minY || ty > maxY) continue;
                        trackCells ??= new HashSet<StationCellKey>();
                        trackCells.Add(new StationCellKey(tx, ty, 0));
                    }
                }
            }
            int nextSuffix = index.Document.ModuleCount + 1;
            var seen = new HashSet<StationCellKey>();
            for (int i = 0; i < cells.Count; i++) {
                var cell = cells[i];
                if (!seen.Add(cell)) continue;
                if (isExistingRoof != null && isExistingRoof(cell)) continue;
                while (index.GetModule("roof-" + nextSuffix) != null) nextSuffix++;
                string id = "roof-" + nextSuffix++;
                var cellKey2d = new StationCellKey(cell.X, cell.Y, 0);
                if (collidersByCell != null && collidersByCell.TryGetValue(cellKey2d, out var localColliders)) {
                    var req = new StationPlacementRequest {
                        ToolType = "roof",
                        Rotation = rotation,
                        Width = 1,
                        RoofPlateSnap = snap,
                        Hit = new StationPlacementHit(cell.X, cell.Y, cell.Z, cell.X, cell.Y, cell.Z, false,
                            new StationPoint(cell.X + 0.5, cell.Y + 0.5, cell.Z + 1), cell.Z + 1, new StationPoint(0, 0, 1)),
                    };
                    var resolved = ResolveWithPrefilteredColliders(index, req, localColliders);
                    if (resolved.Candidate != null) resolved.Candidate.Id = id;
                    if (resolved.Ok) accepted.Add(resolved); else refused.Add(resolved);
                    continue;
                }
                string reason = "";
                for (int cz = cellZ0; cz <= cellZ1; cz++) {
                    var solid = index.GetCell(cell.X, cell.Y, cz);
                    if (solid != null && solid.IsSolid) { reason = "occupied"; break; }
                }
                if (reason.Length == 0) {
                    var authored = index.GetCell(cell.X, cell.Y, z);
                    if ((authored != null && authored.IsSolid && string.Equals(authored.FinishTop, "floor.track", StringComparison.Ordinal)) ||
                        (trackCells != null && trackCells.Contains(cellKey2d))) {
                        reason = "track";
                    }
                }
                var draft = new StationEditDraft {
                    Id = id,
                    Type = "roof",
                    X = cell.X,
                    Y = cell.Y,
                    Z = cell.Z,
                    Width = 1,
                    Depth = 1,
                    Rotation = StationFootprints.NormRot(rotation),
                };
                if (snap.Length > 0) draft.Set("plateSnap", snap);
                var plan = new StationPlacementPlan {
                    Reason = reason,
                    Candidate = draft,
                    CellX = cell.X,
                    CellY = cell.Y,
                    CellZ = cell.Z,
                };
                if (plan.Ok) accepted.Add(plan); else refused.Add(plan);
            }
        }

        internal static List<StationModuleRecord> CollectCandidateCollidersForBounds(
            StationIndex index,
            string candidateType,
            bool candidateCover,
            StationBox runBounds,
            string excludeId = null) {
            var result = new List<StationModuleRecord>();
            if (index == null) return result;
            bool candidateOutdoor = IsOutdoorSurface(candidateType);
            int zSpanMin = Math.Max(8, index.StoreyHeight + 4);
            foreach (var pair in index.ModulesByTypeMap) {
                string placedType = pair.Key;
                bool placedOutdoor = IsOutdoorSurface(placedType);
                if (placedOutdoor && !candidateOutdoor && candidateType != "road" && candidateType != "parking-lot") continue;
                if (candidateOutdoor && !placedOutdoor && placedType != "road" && placedType != "parking-lot") continue;
                if (placedType == "parking-lot" && !BlocksParkingLot(candidateType)) continue;
                if (candidateType == "parking-lot" && !BlocksParkingLot(placedType)) continue;
                if ((candidateType == "street-lamp" && placedType == "fence") ||
                    (candidateType == "fence" && placedType == "street-lamp")) continue;
                bool coarseBounded = IsCoarseBoundedType(placedType);
                var bucket = pair.Value;
                for (int pi = 0; pi < bucket.Length; pi++) {
                    var placed = bucket[pi];
                    if (placed == null) continue;
                    if (!string.IsNullOrEmpty(excludeId) && string.Equals(placed.Id, excludeId, StringComparison.Ordinal)) continue;
                    if (candidateType == "parked-vehicle" && placedType == "road" &&
                        VehicleOnRoadsideParkingBounds(runBounds, placed)) continue;
                    if (candidateCover && placedType == "psd-end" && placed.Config.Text("variant") == "cover") continue;
                    if (coarseBounded) {
                        int span = Math.Max(Math.Max(placed.Width, placed.Depth), 1) + 4;
                        if (placed.X + span < runBounds.X0 || placed.X - span > runBounds.X1 ||
                            placed.Y + span < runBounds.Y0 || placed.Y - span > runBounds.Y1) continue;
                        int zMax = placed.Z + Math.Max(placed.Height, zSpanMin);
                        if (zMax < runBounds.Z0 || placed.Z - 2 > runBounds.Z1) continue;
                    }
                    if (candidateCover) {
                        if (StationFootprints.TryClearance(placed, index, out var other, out _)) {
                            if (other.IsEmpty || !runBounds.Overlaps(other)) continue;
                        }
                    }
                    result.Add(placed);
                }
            }
            return result;
        }

        static void CollectColliders(StationIndex index, StationModuleRecord candidate, StationBox box,
            List<string> colliders, List<string> unverified,
            IReadOnlyList<StationModuleRecord> prefilteredColliders = null) {
            bool candidateSticker = IsFloorSticker(candidate.Type);
            bool candidateOutdoor = IsOutdoorSurface(candidate.Type);
            bool candidateCover = candidate.Type == "psd-end" && candidate.Config.Text("variant") == "cover";
            bool candidateMulti = StationFootprints.HasMultiBoxCollision(candidate);
            List<StationBox> candidateBoxes = candidateMulti ? StationFootprints.CollisionBoxes(candidate, box) : null;
            var candidateBounds = candidateBoxes != null && candidateBoxes.Count > 0
                ? StationFootprints.CollisionBounds(candidateBoxes)
                : box;
            int zSpanMin = Math.Max(8, index.StoreyHeight + 4);

            void CheckPlaced(StationModuleRecord placed, bool coarseBounded) {
                if (placed == null || string.Equals(placed.Id, candidate.Id, StringComparison.Ordinal)) return;
                if (candidateCover && placed.Type == "psd-end" && placed.Config.Text("variant") == "cover") return;
                if (coarseBounded) {
                    int span = Math.Max(Math.Max(placed.Width, placed.Depth), 1) + 4;
                    if (placed.X + span < candidateBounds.X0 || placed.X - span > candidateBounds.X1 ||
                        placed.Y + span < candidateBounds.Y0 || placed.Y - span > candidateBounds.Y1) return;
                    int zMax = placed.Z + Math.Max(placed.Height, zSpanMin);
                    if (zMax < candidateBounds.Z0 || placed.Z - 2 > candidateBounds.Z1) return;
                }
                if (IsExitRampPair(candidate, placed)) return;
                if (StationExitSnapping.TryLiftBay(candidate, placed, out _) ||
                    StationExitSnapping.TryLiftBay(placed, candidate, out _)) return;
                if (HangerSupports(placed, candidate) || HangerSupports(candidate, placed)) return;
                if (StationWallAim.SupportsFixture(placed, candidate) || StationWallAim.SupportsFixture(candidate, placed) ||
                    (candidate.Type == "calligraphy" && placed.Type == "calligraphy" &&
                     candidate.Config.Has("pillarId") && candidate.Config.Text("pillarId") == placed.Config.Text("pillarId") &&
                     candidate.Rotation != placed.Rotation)) return;
                if (OppositeTvPair(candidate, placed) || SharesHangingSpace(candidate, placed) ||
                    SharesHangingSpace(placed, candidate) || FenceSharesCurtain(candidate, placed) ||
                    FenceSharesCurtain(placed, candidate)) return;
                // Plan 22 §2: the glass exceptions the source documents (`placementColliders`).
                // A 门 fitted into a curtain shares its tile and plane by design, an edge-decor
                // piece backed against a curtain steps clear of it, and two floor-standing
                // curtains that cross on one tile are one joined corner rather than a collision.
                if (StationPsdEndRules.IsCornerPair(index, candidate, placed) ||
                    StationPsdEndRules.IsCornerPair(index, placed, candidate) ||
                    StationPsdEndRules.IsEndJoin(candidate, placed) ||
                    StationPsdEndRules.CoverSharesSupport(candidate, placed) ||
                    StationPsdEndRules.CoverSharesSupport(placed, candidate) ||
                    (candidateCover && placed.Type == "psd-end" && placed.Config.Text("variant") == "cover")) return;
                if (IsPerpendicularTunnelWiringPair(candidate, placed)) return;
                if (GlassDoorShare(candidate, placed)) return;
                if (EdgeDecorGlassShare(candidate, placed)) return;
                if (string.Equals(candidate.Type, "glass", StringComparison.Ordinal) &&
                    string.Equals(placed.Type, "glass", StringComparison.Ordinal) &&
                    GlassCrossTile(candidate, placed)) return;
                if (CrossAngleAutoConnectAllowed(candidate, placed)) return;
                if (candidateSticker && (placed.Type == "platform-edge" ||
                    (placed.Type == "fence" && string.Equals(placed.Config.Text("variant"), "gate", StringComparison.Ordinal)))) return;
                if (IsFloorSticker(placed.Type) && (candidate.Type == "platform-edge" ||
                    (candidate.Type == "fence" && string.Equals(candidate.Config.Text("variant"), "gate", StringComparison.Ordinal)))) return;
                if (!StationFootprints.TryClearance(placed, index, out var other, out _)) {
                    unverified.Add(placed.Id);
                    return;
                }
                if (other.IsEmpty) return;
                if (candidate.Type == "fence" && placed.Type == "glass") {
                    if (FenceArmsHitGlass(index, candidate, placed, other, candidate))
                        colliders.Add(placed.Id);
                    return;
                }
                if (candidate.Type == "glass" && placed.Type == "fence") {
                    if (FenceArmsHitGlass(index, placed, candidate, box, candidate))
                        colliders.Add(placed.Id);
                    return;
                }
                if (CourtDividerClearsNet(candidate, box, placed, other)) return;
                bool placedMulti = StationFootprints.HasMultiBoxCollision(placed);
                bool coverWallPair = (candidateCover && StationFootprints.IsWallMounted(placed)) ||
                    (placed.Type == "psd-end" && placed.Config.Text("variant") == "cover" && StationFootprints.IsWallMounted(candidate));
                double touchEps = coverWallPair ? 1e-7 : 0.0;
                if (!candidateMulti && !placedMulti) {
                    if (!candidateBounds.Overlaps(other, touchEps)) return;
                } else if (candidateMulti && !placedMulti) {
                    if (!candidateBounds.Overlaps(other)) return;
                    double eps = StationRampRules.IsRun(candidate) ? 1e-9 : 0.0;
                    bool hit = false;
                    for (int bi = 0; bi < candidateBoxes.Count; bi++) {
                        if (candidateBoxes[bi].Overlaps(other, eps)) { hit = true; break; }
                    }
                    if (!hit) return;
                } else if (!candidateMulti) {
                    if (!StationFootprints.OverlapsModuleBody(placed, other, box)) return;
                } else {
                    var placedBoxes = StationFootprints.CollisionBoxes(placed, other);
                    var placedBounds = StationFootprints.CollisionBounds(placedBoxes);
                    if (!candidateBounds.Overlaps(placedBounds)) return;
                    if (!StationFootprints.CollisionBoxesOverlap(candidate, candidateBoxes, placed, placedBoxes)) return;
                }
                colliders.Add(placed.Id);
            }

            if (prefilteredColliders != null) {
                for (int pi = 0; pi < prefilteredColliders.Count; pi++) {
                    var placed = prefilteredColliders[pi];
                    if (placed == null) continue;
                    CheckPlaced(placed, IsCoarseBoundedType(placed.Type));
                }
            } else {
                foreach (var pair in index.ModulesByTypeMap) {
                    string placedType = pair.Key;
                    bool placedOutdoor = IsOutdoorSurface(placedType);
                    if (placedOutdoor && !candidateOutdoor && candidate.Type != "road" && candidate.Type != "parking-lot") continue;
                    if (candidateOutdoor && !placedOutdoor && placedType != "road" && placedType != "parking-lot") continue;
                    if (placedType == "parking-lot" && !BlocksParkingLot(candidate.Type)) continue;
                    if (candidate.Type == "parking-lot" && !BlocksParkingLot(placedType)) continue;
                    if ((candidate.Type == "street-lamp" && placedType == "fence") ||
                        (candidate.Type == "fence" && placedType == "street-lamp")) continue;
                    bool coarseBounded = IsCoarseBoundedType(placedType);
                    var bucket = pair.Value;
                    for (int pi = 0; pi < bucket.Length; pi++) {
                        var placed = bucket[pi];
                        if (placed != null && ((candidate.Type == "parked-vehicle" && placedType == "road" &&
                            VehicleOnRoadsideParkingBounds(box, placed)) ||
                            (candidate.Type == "road" && placedType == "parked-vehicle" &&
                            StationFootprints.TryClearance(placed, index, out var pBox, out _) &&
                            VehicleOnRoadsideParkingBounds(pBox, candidate)) ||
                            (candidate.Type == "road" && placedType == "parking-lot" &&
                            StationParkingLot.RoadConnectsToParkingLot(StationRoadRecord.FromFacts(candidate.Facts), placed)) ||
                            (candidate.Type == "parking-lot" && placedType == "road" &&
                            StationParkingLot.RoadConnectsToParkingLot(StationRoadRecord.FromFacts(placed.Facts), candidate)))) {
                            continue;
                        }
                        CheckPlaced(placed, coarseBounded);
                    }
                }
            }

            if (candidate.Type == "fence" && !IsNoiseBarrierRecord(candidate)) {
                string candidateVariant = FenceSubVariantOf(candidate);
                foreach (var fence in index.ModulesOfType("fence")) {
                    if (fence.Id == candidate.Id || fence.Z != candidate.Z ||
                        IsNoiseBarrierRecord(fence) ||
                        !string.Equals(FenceSubVariantOf(fence), candidateVariant, StringComparison.Ordinal) ||
                        Math.Abs(fence.X - candidate.X) + Math.Abs(fence.Y - candidate.Y) != 1 ||
                        colliders.Contains(fence.Id)) continue;
                    foreach (var glass in index.ModulesOfType("glass")) {
                        if (FenceSharesCurtain(fence, glass) || !StationFootprints.TryClearance(glass, index, out var panel, out _) ||
                            FenceArmsHitGlass(index, fence, glass, panel, null, candidate.Id) ||
                            !FenceArmsHitGlass(index, fence, glass, panel, candidate)) continue;
                        colliders.Add(fence.Id);
                        break;
                    }
                }
            }
        }

        /// <summary>
        /// Port of <c>placementColliders</c>'s court rule: portable dividers can stand on the
        /// painted court surface while its centre net and posts remain solid.
        /// </summary>
        static bool CourtDividerClearsNet(StationModuleRecord candidate, StationBox candidateBox,
            StationModuleRecord placed, StationBox placedBox) {
            if (!string.Equals(candidate.Type, "court", StringComparison.Ordinal) ||
                !string.Equals(placed.Type, "court", StringComparison.Ordinal)) return false;
            bool candidateDivider = string.Equals(candidate.Config.Text("variant"), "divider", StringComparison.Ordinal);
            bool placedDivider = string.Equals(placed.Config.Text("variant"), "divider", StringComparison.Ordinal);
            if (candidateDivider == placedDivider) return false;
            var field = candidateDivider ? placed : candidate;
            var fieldBox = candidateDivider ? placedBox : candidateBox;
            var dividerBox = candidateDivider ? candidateBox : placedBox;
            double cx = (fieldBox.X0 + fieldBox.X1) * 0.5;
            double cy = (fieldBox.Y0 + fieldBox.Y1) * 0.5;
            bool acrossX = (StationFootprints.NormRot(field.Rotation) % 2) == 1;
            var net = new StationBox(
                acrossX ? fieldBox.X0 : cx - 0.2,
                acrossX ? cy - 0.2 : fieldBox.Y0,
                fieldBox.Z0,
                acrossX ? fieldBox.X1 : cx + 0.2,
                acrossX ? cy + 0.2 : fieldBox.Y1,
                fieldBox.Z1);
            return !net.Overlaps(dividerBox);
        }

        static bool FenceArmsHitGlass(StationIndex index, StationModuleRecord fence, StationModuleRecord glass,
            StationBox panel, StationModuleRecord proposed, string ignoreId = null) {
            double x = fence.X + .5, y = fence.Y + .5, z = fence.Z + 1;
            if (!panel.Overlaps(new StationBox(fence.X, fence.Y, z, fence.X + 1, fence.Y + 1, z + 1)))
                return false;
            if (FenceSharesCurtain(fence, glass)) return false;
            string excluded = proposed?.Id ?? ignoreId;
            string fenceVariant = FenceSubVariantOf(fence);
            bool Connects(int dx, int dy) {
                int nx = fence.X + dx, ny = fence.Y + dy;
                if (proposed?.Type == "fence" && !IsNoiseBarrierRecord(proposed) &&
                    string.Equals(FenceSubVariantOf(proposed), fenceVariant, StringComparison.Ordinal) &&
                    proposed.X == nx && proposed.Y == ny && proposed.Z == fence.Z)
                    return true;
                foreach (var other in index.ModulesOfType("fence"))
                    if (other.Id != excluded && !IsNoiseBarrierRecord(other) &&
                        string.Equals(FenceSubVariantOf(other), fenceVariant, StringComparison.Ordinal) &&
                        other.X == nx && other.Y == ny && other.Z == fence.Z) return true;
                foreach (var gate in index.ModulesOfType("gate")) {
                    if (gate.X != nx || gate.Y != ny || gate.Z != fence.Z) continue;
                    if (gate.Config.Text("door") == "fence") return true;
                    StationFootprints.RotateLocal(gate.Rotation, -1, 0, out var mx, out var my);
                    if (mx == -dx && my == -dy) return true;
                }
                var key = new StationCellKey(nx, ny, fence.Z);
                foreach (var stair in index.ModulesOfType("stair"))
                    if (StationRampRules.StairLandingBandContains(stair, key)) return true;
                foreach (var type in new[] { "escalator", "walkway" })
                    foreach (var run in index.ModulesOfType(type))
                        if (StationRampRules.EscalatorLandings(run).Contains(key)) return true;
                return false;
            }
            bool east = Connects(1, 0), west = Connects(-1, 0), north = Connects(0, 1), south = Connects(0, -1);
            int count = (east ? 1 : 0) + (west ? 1 : 0) + (north ? 1 : 0) + (south ? 1 : 0);
            if (count == 0) {
                east = west = fence.Rotation % 2 == 0;
                north = south = !east;
            } else if (count == 1) {
                east = west = east || west;
                north = south = north || south;
            }
            return ((east || west) && panel.Overlaps(new StationBox(x - (west ? .5 : 0), y - .05, z,
                x + (east ? .5 : 0), y + .05, z + 1))) ||
                ((north || south) && panel.Overlaps(new StationBox(x - .05, y - (south ? .5 : 0), z,
                    x + .05, y + (north ? .5 : 0), z + 1)));
        }

        static bool OppositeTvPair(StationModuleRecord a, StationModuleRecord b) =>
            a.Type == "tv" && b.Type == "tv" && a.Point == b.Point &&
            StationFootprints.NormRot(a.Rotation - b.Rotation) == 2;

        static bool SharesHangingSpace(StationModuleRecord hung, StationModuleRecord other) =>
            StationFootprints.IsCeilingHung(hung) && !StationFootprints.IsCeilingHung(other) &&
            hung.Type != "light" && hung.Type != "vent" && hung.Type != "hanger" &&
            other.Type != "light" && other.Type != "vent" && other.Type != "hanger" &&
            other.Type != "stair" && other.Type != "escalator" && other.Type != "walkway" && other.Type != "lift";

        static bool FenceSharesCurtain(StationModuleRecord fence, StationModuleRecord glass) {
            if (fence.Type != "fence" || glass.Type != "glass" || fence.Z != glass.Z ||
                fence.Axis != glass.Axis || !StationFootprints.GlassStandsOnFloor(glass.Config)) return false;
            if (glass.Axis != 0) {
                var fUv = StationBlockAxis.AxisAddress(glass.Axis, fence.X, fence.Y, fence.Z, inverse: true);
                var gUv = StationBlockAxis.AxisAddress(glass.Axis, glass.X, glass.Y, glass.Z, inverse: true);
                StationFootprints.RotateLocal(-glass.Rotation, fUv.X - gUv.X, fUv.Y - gUv.Y, out var lx, out var ly);
                return Math.Abs(ly) < 1e-6 && lx >= -1e-6 && lx < glass.Width - 1e-6;
            }
            StationFootprints.RotateLocal(-glass.Rotation, fence.X - glass.X, fence.Y - glass.Y, out var x, out var y);
            return y == 0 && x >= 0 && x < glass.Width;
        }

        static bool IsCoarseBoundedType(string type) =>
            type == "psd-end" || type == "tactile" || type == "fence" || type == "light" ||
            type == "cctv" || type == "floor-mark" || type == "shelf" || type == "tunnel-fixture" ||
            type == "tv" || type == "bench" || type == "cubicle" || type == "gate" ||
            type == "desk" || type == "bin" || type == "door" || type == "calligraphy" ||
            type == "sink" || type == "urinal" || type == "mirror" || type == "tvm" ||
            type == "vending" || type == "extinguisher" || type == "exit-light" || type == "vent" || type == "clock" ||
            type == "monitor" || type == "linemap" || type == "guidepost" || type == "traffic-light" || type == "street-lamp" ||
            type == "rail-signal" || type == "ac-unit" || type == "tree" ||
            type == "metal-detector" || type == "xray-scanner" || type == "checkout" ||
            type == "pillar" || type == "sign" || type == "billboard" || type == "glass" ||
            type == "electrical-cabinet" || type == "parked-vehicle" || type == "parking-lot" || type == "parking-gate" || type == "busstop" || type == "hanger" ||
            type == "noise-barrier" || type == "booth" || type == "sidewalk" || type == "lawn";

        static bool BlocksParkingLot(string type) =>
            type == "parking-lot" || type == "road" || type == "sidewalk" || type == "lawn" ||
            type == "track" || type == "exit" || type == "stair" || type == "escalator" ||
            type == "walkway" || type == "lift" || type == "platform-edge";

        static bool VehicleOnRoadsideParkingBounds(StationBox vehBox, StationModuleRecord road) {
            if (road == null || !string.Equals(road.Type, "road", StringComparison.Ordinal)) return false;
            if (!string.Equals(road.Config.Text("roadside"), "parking", StringComparison.Ordinal)) return false;
            var rec = StationRoadRecord.FromFacts(road.Facts);
            var layout = StationRoadLayout.Layout(rec);
            if (layout.Shoulder <= 0) return false;
            double vCx = (vehBox.X0 + vehBox.X1) * 0.5;
            double vCy = (vehBox.Y0 + vehBox.Y1) * 0.5;
            double cross = layout.AcrossX ? vCx - rec.X : vCy - rec.Y;
            double along = layout.AcrossX ? vCy - rec.Y : vCx - rec.X;
            if (along < -0.25 || along > layout.Length + 0.25) return false;
            return (cross >= -0.15 && cross <= layout.CarriageStart + 0.25) ||
                   (cross >= layout.CarriageEnd - 0.25 && cross <= layout.Width + 0.15);
        }

        static bool IsFloorSticker(string type) => type == "tactile" || type == "floor-mark";

        /// <summary>`isEdgeDecor`: floor decor drawn against its tile's wall edge.</summary>
        public static bool IsEdgeDecor(string type) =>
            type == "bin" || type == "extinguisher" || type == "shelf" || type == "sink" || type == "tvm" || type == "vending";

        /// <summary>
        /// `edgeDecorClearanceDir`: unit step from an edge-decor piece's wall edge toward its tile centre.
        /// Most edge decor faces local -y (`WallSide`), whereas `sink` faces local +y (back on local -y).
        /// </summary>
        public static void EdgeDecorClearanceDir(string type, int rotation, out int dx, out int dy) {
            StationFootprints.WallSide(rotation, out dx, out dy);
            if (string.Equals(type, "sink", StringComparison.Ordinal)) {
                dx = -dx;
                dy = -dy;
            }
        }

        public static void EdgeDecorClearanceDir(string type, double effectiveRotation, out double dx, out double dy) {
            StationBlockAxis.RotateLocal(effectiveRotation, 0, -1, out double sx, out double sy);
            dx = Math.Abs(sx) < 1e-12 ? 0 : sx;
            dy = Math.Abs(sy) < 1e-12 ? 0 : sy;
            if (string.Equals(type, "sink", StringComparison.Ordinal)) {
                dx = dx == 0 ? 0 : -dx;
                dy = dy == 0 ? 0 : -dy;
            }
        }

        /// <summary>Two wiring fixtures of the same kind (`cable-rack` or `floor-conduit`) may meet at a 90° corner.</summary>
        static bool IsPerpendicularTunnelWiringPair(StationModuleRecord a, StationModuleRecord b) {
            if (!string.Equals(a.Type, "tunnel-fixture", StringComparison.Ordinal) ||
                !string.Equals(b.Type, "tunnel-fixture", StringComparison.Ordinal)) return false;
            string v = a.Config.Text("variant");
            if ((v != "cable-rack" && v != "floor-conduit") ||
                !string.Equals(b.Config.Text("variant"), v, StringComparison.Ordinal)) return false;
            double turnA = StationBracketFaces.TryWallFace(a.Config, out var faceA) ? faceA.Turn : StationFootprints.NormRot(a.Rotation);
            double turnB = StationBracketFaces.TryWallFace(b.Config, out var faceB) ? faceB.Turn : StationFootprints.NormRot(b.Rotation);
            return Math.Abs(Math.Cos((turnA - turnB) * Math.PI / 2.0)) < 1e-3;
        }

        /// <summary>`curtainDoorShare`: a 门 fitted into a floor-standing 玻璃幕墙.</summary>
        static bool GlassDoorShare(StationModuleRecord a, StationModuleRecord b) {
            var glass = string.Equals(a.Type, "glass", StringComparison.Ordinal) ? a
                : string.Equals(b.Type, "glass", StringComparison.Ordinal) ? b : null;
            var door = string.Equals(a.Type, "door", StringComparison.Ordinal) ? a
                : string.Equals(b.Type, "door", StringComparison.Ordinal) ? b : null;
            if (glass == null || door == null) return false;
            if (glass.Z != door.Z || glass.Axis != door.Axis) return false;
            if (StationFootprints.NormRot(glass.Rotation) != StationFootprints.NormRot(door.Rotation)) return false;
            if (!StationFootprints.GlassStandsOnFloor(glass.Config)) return false;
            if (StationFootprints.DoorHeightCells(door.Config) > StationFootprints.GlassSpec(glass.Config).H) return false;
            var wall = new HashSet<string>(StringComparer.Ordinal);
            foreach (var cell in RunCells(glass)) wall.Add(cell.X + "," + cell.Y);
            foreach (var cell in RunCells(door))
                if (!wall.Contains(cell.X + "," + cell.Y)) return false;
            return true;
        }

        /// <summary>
        /// `edgeDecorCurtainShare`: a floor decor piece backed against a floor-standing curtain in
        /// the same tile  same storey, opposite wall sides, overlapping the curtain's run.
        /// </summary>
        public static bool EdgeDecorGlassShare(StationModuleRecord a, StationModuleRecord b) {
            var glass = string.Equals(a.Type, "glass", StringComparison.Ordinal) ? a
                : string.Equals(b.Type, "glass", StringComparison.Ordinal) ? b : null;
            var decor = !string.Equals(a.Type, "glass", StringComparison.Ordinal) && IsEdgeDecor(a.Type) ? a
                : !string.Equals(b.Type, "glass", StringComparison.Ordinal) && IsEdgeDecor(b.Type) ? b : null;
            if (glass == null || decor == null || StationFootprints.IsWallMounted(decor)) return false;
            if (glass.Z != decor.Z) return false;
            if (!StationFootprints.GlassStandsOnFloor(glass.Config)) return false;
            StationBlockAxis.RotateLocal(glass.EffectiveRotation, 0, -1, out double gx, out double gy);
            EdgeDecorClearanceDir(decor.Type, decor.EffectiveRotation, out double dx, out double dy);
            if (Math.Sqrt((dx + gx) * (dx + gx) + (dy + gy) * (dy + gy)) > 1e-3) return false;
            var curtain = new HashSet<string>(StringComparer.Ordinal);
            foreach (var cell in RunCells(glass)) curtain.Add(cell.X + "," + cell.Y);
            foreach (var cell in CurtainFootprint(decor))
                if (curtain.Contains(cell.X + "," + cell.Y)) return true;
            return false;
        }

        /// <summary>`moduleFootprint` for the edge-decor families (a run or the anchor cell).</summary>
        static IReadOnlyList<StationPoint> CurtainFootprint(StationModuleRecord record) {
            try { return StationFootprints.Footprint(record); } catch (NotSupportedException) {
                return new[] { record.Point };
            }
        }

        /// <summary>`curtainShareCrossTile`: two floor-standing curtains on opposite sides of one tile,
        /// or crossing across a construction-axis transition.</summary>
        static bool GlassCrossTile(StationModuleRecord a, StationModuleRecord b) {
            if (a == null || b == null) return false;
            if (a.Z != b.Z) return false;
            if (!StationFootprints.GlassStandsOnFloor(a.Config) || !StationFootprints.GlassStandsOnFloor(b.Config)) return false;
            if (a.Axis != b.Axis) return true;
            if (StationFootprints.NormRot(a.Rotation) == StationFootprints.NormRot(b.Rotation)) return false;
            var cellsA = RunCells(a);
            var cellsB = RunCells(b);
            foreach (var cell in cellsA)
                foreach (var other in cellsB)
                    if (cell.X == other.X && cell.Y == other.Y) return true;
            return false;
        }

        static bool IsNoiseBarrierRecord(StationModuleRecord m) {
            if (m == null || !string.Equals(m.Type, "fence", StringComparison.Ordinal)) return false;
            switch (m.Config.Text("variant") ?? "") {
                case "bridge-railing":
                case "sound-barrier":
                case "sound-barrier-half":
                case "noise-barrier":
                case "noise-barrier-half":
                case "noise-barrier-railing":
                    return true;
                default:
                    return false;
            }
        }

        static void CrossAngleModuleCentre(StationModuleRecord m, out double cx, out double cy) {
            cx = m.OriginX + 0.5;
            cy = m.OriginY + 0.5;
            double deltaX = Metro.Sim.StationModuleAlign.DeltaX(
                m.Type, m.Config.Text("mount"), !string.IsNullOrEmpty(m.Config.Text("boothId")),
                StationBracketFaces.TryWallFace(m.Config, out _), m.Config.Text("spanAlign"));
            double deltaY = Metro.Sim.StationModuleAlign.DeltaY(
                m.Type, m.Config.Text("variant"), m.Config.Text("mount"), m.Config.Text("style"),
                m.Config.Has("curtainHeight"), m.Config.Text("align"));
            if (deltaX != 0.0 || deltaY != 0.0) {
                Metro.Sim.StationModuleAlign.WorldOffset(m.EffectiveRotation, deltaX, deltaY, out var ax, out var ay);
                cx += ax;
                cy += ay;
            }
        }

        /// <summary>
        /// Auto-connected parts (tactile, fence, gate, noise barrier) meeting across a construction-axis
        /// transition may slightly overlap at the seam as long as their centres are distinct, so they
        /// connect seamlessly as one continuous object without red placement refusals.
        /// </summary>
        static string FenceSubVariantOf(StationModuleRecord m) {
            switch (m?.Config.Text("variant") ?? "") {
                case "gate":
                case "iron":
                case "steel-blue":
                case "road-hoop":
                case "street-picket":
                    return m.Config.Text("variant");
                default:
                    return "glass";
            }
        }

        static bool CrossAngleAutoConnectAllowed(StationModuleRecord a, StationModuleRecord b) {
            if (a == null || b == null || a.Z != b.Z || a.EffectiveAxisDegrees == b.EffectiveAxisDegrees) return false;
            if (string.Equals(a.Type, "tactile", StringComparison.Ordinal) &&
                string.Equals(b.Type, "tactile", StringComparison.Ordinal)) {
                CrossAngleModuleCentre(a, out var ax, out var ay);
                CrossAngleModuleCentre(b, out var bx, out var by);
                double dx = ax - bx, dy = ay - by;
                return dx * dx + dy * dy >= 0.25 * 0.25;
            }
            if (string.Equals(a.Type, "fence", StringComparison.Ordinal) &&
                string.Equals(b.Type, "fence", StringComparison.Ordinal) &&
                IsNoiseBarrierRecord(a) == IsNoiseBarrierRecord(b) &&
                (IsNoiseBarrierRecord(a) || string.Equals(FenceSubVariantOf(a), FenceSubVariantOf(b), StringComparison.Ordinal))) {
                CrossAngleModuleCentre(a, out var ax, out var ay);
                CrossAngleModuleCentre(b, out var bx, out var by);
                double dx = ax - bx, dy = ay - by;
                return dx * dx + dy * dy >= 0.45 * 0.45;
            }
            bool fenceGate =
                (string.Equals(a.Type, "fence", StringComparison.Ordinal) && !IsNoiseBarrierRecord(a) &&
                 string.Equals(b.Type, "gate", StringComparison.Ordinal)) ||
                (string.Equals(b.Type, "fence", StringComparison.Ordinal) && !IsNoiseBarrierRecord(b) &&
                 string.Equals(a.Type, "gate", StringComparison.Ordinal));
            if (fenceGate) {
                CrossAngleModuleCentre(a, out var ax, out var ay);
                CrossAngleModuleCentre(b, out var bx, out var by);
                double dx = ax - bx, dy = ay - by;
                return dx * dx + dy * dy >= 0.55 * 0.55;
            }
            return false;
        }

        /// <summary>Port of <c>isOutdoorSurface</c>: the paving modules a piece stands on.</summary>
        static bool IsOutdoorSurface(string type) => type == "sidewalk" || type == "lawn";

        static bool IsExitRampPair(StationModuleRecord a, StationModuleRecord b) {
            bool exit = a.Type == "exit" && (b.Type == "escalator" || (b.Type == "stair" && !b.Config.Bool("block")));
            bool reverse = b.Type == "exit" && (a.Type == "escalator" || (a.Type == "stair" && !a.Config.Bool("block")));
            return exit || reverse;
        }

        static StationWallSide StepSide(int dx, int dy) {
            if (dx > 0) return StationWallSide.E;
            if (dx < 0) return StationWallSide.W;
            return dy > 0 ? StationWallSide.N : StationWallSide.S;
        }

        static bool HasHalfWallTag(IReadOnlyList<string> tags) {
            if (tags == null) return false;
            for (int i = 0; i < tags.Count; i++) {
                if (tags[i] != null && tags[i].StartsWith("half-wall:", StringComparison.Ordinal)) return true;
            }
            return false;
        }

        /// <summary>
        /// Port of <c>sim/placement.ts:wallMountMissing</c>: every cell along the panel's run and
        /// every local course in <see cref="StationFootprints.WallCourses"/> (<c>record.Z + 1 + course</c>)
        /// must have solid backing on the wall side, with half-walls and compound cuts required to
        /// keep the full half facing the panel.
        /// </summary>
        static bool WallSupport(StationIndex index, StationModuleRecord record, StationBox? alignedBox) {
            if (!StationFootprints.IsWallMounted(record)) return true;
            StationFootprints.WallSide(record.Rotation, out var dx, out var dy);
            var needed = StepSide(-dx, -dy);
            int neededHalf = StationCellRules.HalfMask(needed);
            var courses = StationFootprints.WallCourses(record);
            if (courses.Length == 0) return true;
            StationPoint[] baseCells;
            try { baseCells = BaseCells(record); }
            catch (NotSupportedException) { baseCells = new[] { record.Point }; }
            bool doorway = string.Equals(record.Type, "exit", StringComparison.Ordinal) &&
                string.Equals(record.Config.Text("style"), "doorway", StringComparison.Ordinal);
            int groundZ = (int)Math.Round(StationFootprints.GroundZ);
            if (alignedBox.HasValue)
                courses = StationFootprints.Courses(alignedBox.Value.Z0 - record.Z - 1,
                    alignedBox.Value.Z1 - alignedBox.Value.Z0);
            foreach (var course in courses) {
                int nz = doorway && record.Config.Has("mountZ")
                    ? (int)Math.Round(record.Config.Number("mountZ", record.Z + 1 + course))
                    : record.Z + 1 + course;
                foreach (var cell in baseCells) {
                    int bx = (int)Math.Round(cell.X) + dx;
                    int by = (int)Math.Round(cell.Y) + dy;
                    var back = index.GetCell(bx, by, nz);
                    if (back != null && !back.IsSolid) back = null;
                    if (doorway) {
                        if (back == null) return false;
                        continue;
                    }
                    if (back == null) {
                        if (nz != groundZ || StationFootprints.IsGroundHole(index, bx, by)) return false;
                        continue;
                    }
                    if (!StationCellRules.CenterWallOf(back.Tags).IsFull) return false;
                    int cut = StationCellRules.WallCutMask(back.Tags);
                    if (cut != 0) {
                        if ((cut & neededHalf) != neededHalf && HasHalfWallTag(back.Tags)) return false;
                    }
                }
            }
            return true;
        }

        /// <summary>
        /// Port of <c>ceilingMountMissing</c> for the migrated hung families: the slab the
        /// piece hangs from is the block or non-tunnel track deck directly above its stand cell
        /// (<see cref="StationCeilingAim.TopBlockOver"/>), the nominal storey ceiling, or a hanger bar.
        /// </summary>
        static bool CeilingSupport(StationIndex index, StationModuleRecord record, StationEditDraft draft) {
            if (StationHangerRules.IsHanger(record.Type))
                return !StationHangerRules.RoofMissing(index, record, draft.SourceId);
            if (StationCeilingAim.TopBlockOver(index, draft.X, draft.Y, draft.Z, record.Axis)) return true;
            if (StationCeilingAim.TryTopBlockZ(index, draft.X, draft.Y, draft.Z + 1 + 1e-6, record.Axis, out _)) return true;
            foreach (var module in index.ModulesOfType("hanger")) {
                if (string.Equals(module.Id, draft.SourceId, StringComparison.Ordinal)) continue;
                if (HangerSupports(module, record)) return true;
            }
            return false;
        }

        /// <summary>True when a piece family/variant can hang from a steel <c>hanger</c> beam (<c>placementSurface.ts</c>).</summary>
        public static bool HangerAcceptsPiece(string type, string variant, string mount) {
            if (string.Equals(type, "tv", StringComparison.Ordinal) ||
                string.Equals(type, "clock", StringComparison.Ordinal) ||
                string.Equals(type, "light", StringComparison.Ordinal) ||
                string.Equals(type, "vent", StringComparison.Ordinal)) return true;
            if (string.Equals(type, "cctv", StringComparison.Ordinal))
                return !string.Equals(variant, "post", StringComparison.Ordinal);
            if (string.Equals(type, "sign", StringComparison.Ordinal))
                return !string.Equals(mount, "wall", StringComparison.Ordinal) &&
                    !string.Equals(mount, "bracket", StringComparison.Ordinal);
            if (string.Equals(type, "monitor", StringComparison.Ordinal))
                return !string.Equals(mount, "wall", StringComparison.Ordinal);
            return false;
        }

        /// <summary>Port of <c>sim/hangers.ts:hangerSupports</c>: hanging rods must land on the bar centreline.</summary>
        public static bool HangerSupports(StationModuleRecord hanger, StationModuleRecord item) {
            if (hanger == null || item == null) return false;
            if (!string.Equals(hanger.Type, "hanger", StringComparison.Ordinal) || hanger.Z != item.Z) return false;
            if (hanger.Axis != item.Axis) return false;
            if (!HangerAcceptsPiece(item.Type, item.Config.Text("variant"), item.Config.Text("mount"))) return false;
            bool onCell = false;
            int width = Math.Max(1, hanger.Width);
            for (int i = 0; i < width; i++) {
                StationFootprints.RotateLocal(hanger.Rotation, i, 0, out var dx, out var dy);
                StationBlockAxis.AxisStep(hanger.X, hanger.Y, hanger.Z, hanger.Axis, (int)Math.Round(dx), (int)Math.Round(dy), out int nx, out int ny);
                if (nx == item.X && ny == item.Y) {
                    onCell = true;
                    break;
                }
            }
            if (!onCell) return false;
            bool isLight = string.Equals(item.Type, "light", StringComparison.Ordinal) && !StationFootprints.IsWallLight(item.Type, item.Config);
            bool isVent = string.Equals(item.Type, "vent", StringComparison.Ordinal);
            bool isMonitor = string.Equals(item.Type, "monitor", StringComparison.Ordinal);
            bool centredClock = string.Equals(item.Type, "clock", StringComparison.Ordinal) &&
                StationFootprints.ClockPaletteId(item.Config) == "clock";
            bool circularLight = isLight && !string.Equals(item.Config.Text("variant"), "rectangular", StringComparison.Ordinal);
            bool rotationFree = centredClock || circularLight || isVent;
            if (!rotationFree && ((item.Rotation - hanger.Rotation) % 2) != 0) return false;
            double along;
            if (hanger.Axis != 0) {
                var iUv = StationBlockAxis.AxisAddress(hanger.Axis, item.X, item.Y, item.Z, inverse: true);
                var hUv = StationBlockAxis.AxisAddress(hanger.Axis, hanger.X, hanger.Y, hanger.Z, inverse: true);
                StationFootprints.RotateLocal(-hanger.Rotation, iUv.X - hUv.X, iUv.Y - hUv.Y, out along, out _);
            } else {
                StationFootprints.RotateLocal(-hanger.Rotation, item.X - hanger.X, item.Y - hanger.Y, out along, out _);
            }
            double alongOff = 0.0;
            if (isLight && !circularLight) {
                var light = StationFootprints.LightPlan(item.Rotation, item.Config);
                StationFootprints.RotateLocal(-hanger.Rotation, light.OffsetX, light.OffsetY, out double dx, out double dy);
                if (Math.Abs(dy) > 0.1 + 1e-9) return false;
                alongOff = dx;
            }
            double rodHalf = string.Equals(item.Type, "sign", StringComparison.Ordinal)
                ? Math.Max(0.22, StationFootprints.SignBoardWidth(item.Config) * 0.5 - 0.35) + 0.08
                : string.Equals(item.Type, "tv", StringComparison.Ordinal) ? 0.5
                : string.Equals(item.Type, "cctv", StringComparison.Ordinal) ? 0.18
                : centredClock ? 0.075
                : isLight ? (circularLight ? 0.25 : 0.4)
                : isVent ? 0.35
                : isMonitor ? 0.36
                : 0.32 + 0.09 * 0.5;
            return along + 0.5 + alongOff - rodHalf >= -1e-9 && along + 0.5 + alongOff + rodHalf <= width + 1e-9;
        }

        /// <summary>The module a piece stands on / hangs from, for the plan's support id.</summary>
        static string Support(StationIndex index, StationEditDraft draft) {
            var candidate = ToRecord(draft);
            var hangers = index.ModulesOfType("hanger");
            for (int i = 0; i < hangers.Count; i++) {
                var module = hangers[i];
                if (string.Equals(module.Id, draft.SourceId, StringComparison.Ordinal)) continue;
                if (HangerSupports(module, candidate)) return module.Id;
            }
            var exits = index.ModulesOfType("exit");
            for (int i = 0; i < exits.Count; i++) {
                var module = exits[i];
                if (string.Equals(module.Id, draft.SourceId, StringComparison.Ordinal)) continue;
                if (module.Z != draft.Z) continue;
                var style = module.Config.Text("style");
                if (style == "doorway" || style == "virtual") continue;
                foreach (var cell in StationFootprints.ExitFootprint(module))
                    if ((int)Math.Round(cell.X) == draft.X && (int)Math.Round(cell.Y) == draft.Y) return module.Id;
            }
            return "";
        }

        /// <summary>The first module id of the form <c>&lt;type&gt;-N</c> free in the document.</summary>
        public static string NextId(StationIndex index, string type, string reservedId = null) {
            int n = index.Document.ModuleCount + 1;
            while (index.GetModule(type + "-" + n) != null || type + "-" + n == reservedId) n++;
            return type + "-" + n;
        }

        static string FormatNumber(double value) =>
            value.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture);
    }
}

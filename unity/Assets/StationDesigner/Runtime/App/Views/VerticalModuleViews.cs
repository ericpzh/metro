using System;
using System.Collections.Generic;
using System.Globalization;
using Metro.Build;
using Metro.View;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace Metro.App.Views {
    /// <summary>The saved vertical-circulation family a view draws.</summary>
    public enum VerticalModuleKind { Stair, Escalator, Walkway, Lift }

    /// <summary>
    /// One saved stair / escalator / walkway / lift, reduced to the plain inputs the
    /// vertical builders read. The integration layer fills this from
    /// <see cref="ModuleFacts"/> (or a raw record); the builders never touch a
    /// document, an index or an editor-only type.
    ///
    /// The fields are document-axis facts: <c>X/Y/Z</c> is the saved base cell
    /// (plan x, plan y, elevation z) and <c>From/To</c> are the authored run
    /// endpoints in the same axes. <see cref="Prefab"/> is the promoted wrapper the
    /// caller resolved (<c>RuntimeCatalogue</c>/<c>ModuleViews.Resolve</c>); a
    /// builder instances it only when it is an exact match for the authored
    /// dimensions and leaves <see cref="VerticalModuleView.UsedPrefab"/> false
    /// otherwise, so no reference prefab is ever scaled to fit.
    /// </summary>
    public struct VerticalModuleRequest {
        public string ModuleId;
        public string Type;
        /// <summary>The module's <c>cfg</c> object as JSON. Empty is a legal empty config.</summary>
        public string ConfigJson;
        public int X, Y, Z;
        public int Rotation;
        public int Width, Depth;
        public int LevelBase;
        public bool HasEndpoints;
        public bool HasExitLiftBay;
        internal bool Preview;
        public int FromX, FromY, FromZ, ToX, ToY, ToZ;
        public GameObject Prefab;
        public string PrefabKey;
        /// <summary>Optional authored-solid lookup for wall / landing-floor rules; null = no walls, portal assumed on floor.</summary>
        public Func<int, int, int, bool> Solid;
        /// <summary>Optional authored top-finish lookup for a piece that wears its floor's finish.</summary>
        public Func<int, int, int, string> CellFinish;
        /// <summary>Optional palette material source; null builds default URP materials.</summary>
        public Func<int, Material> MaterialFor;
        /// <summary>
        /// Optional station-finish material source. A 楼梯块 wears its saved `cfg.finish`, then
        /// the top finish of the block it stands on, then the documented default  the same
        /// order `StairBlockModel.build` reads. Null falls back to the palette.
        /// </summary>
        public Func<string, Material> FinishFor;
        /// <summary>Optional source facts for the module itself (used for shared run/lane helpers).</summary>
        public ModuleFacts Facts;
        /// <summary>Optional station module list for exit-landing lifts, stair lane mates and ramp joins.</summary>
        public IReadOnlyList<ModuleFacts> Neighbours;

        public static VerticalModuleRequest FromFacts(ModuleFacts facts, GameObject prefab = null, string prefabKey = null,
            Func<int, int, int, bool> solid = null, Func<int, Material> materialFor = null,
            Func<string, Material> finishFor = null, Func<int, int, int, string> cellFinish = null,
            IReadOnlyList<ModuleFacts> neighbours = null) {
            if (facts == null) throw new ArgumentNullException(nameof(facts));
            var request = new VerticalModuleRequest {
                ModuleId = facts.Id,
                Type = facts.Type,
                ConfigJson = ConfigJsonOf(facts.Config),
                X = facts.X, Y = facts.Y, Z = facts.Z,
                Rotation = facts.Rotation,
                Width = facts.Width, Depth = facts.Depth,
                Prefab = prefab, PrefabKey = prefabKey, Solid = solid, MaterialFor = materialFor,
                FinishFor = finishFor, CellFinish = cellFinish,
                Facts = facts, Neighbours = neighbours,
            };
            if (facts.From.HasValue) {
                request.HasEndpoints = true;
                request.FromX = facts.From.X; request.FromY = facts.From.Y; request.FromZ = facts.From.Z;
                request.ToX = facts.To.X; request.ToY = facts.To.Y; request.ToZ = facts.To.Z;
            } else if (facts.To.HasValue) {
                request.HasEndpoints = true;
                request.FromX = facts.X; request.FromY = facts.Y; request.FromZ = facts.Z;
                request.ToX = facts.To.X; request.ToY = facts.To.Y; request.ToZ = facts.To.Z;
            }
            return request;
        }

        /// <summary>Rebuild the cfg object from the flattened facts (arrays/objects keep their JSON).</summary>
        static string ConfigJsonOf(ModuleConfig config) {
            var configObject = new JObject();
            if (config == null) return configObject.ToString(Newtonsoft.Json.Formatting.None);
            foreach (var key in config.Keys) {
                var text = config.Text(key);
                if (string.IsNullOrEmpty(text)) continue;
                if (text[0] == '{' || text[0] == '[') {
                    try { configObject[key] = JToken.Parse(text); continue; } catch { /* a plain string that starts with a bracket */ }
                }
                if (bool.TryParse(text, out var boolean)) { configObject[key] = boolean; continue; }
                if (double.TryParse(text, NumberStyles.Float, CultureInfo.InvariantCulture, out var number)) { configObject[key] = number; continue; }
                configObject[key] = text;
            }
            return configObject.ToString(Newtonsoft.Json.Formatting.None);
        }
    }

    /// <summary>
    /// Per-module state published to one vertical view. The host keys it by the saved
    /// module id; a state for another module never moves this view. The plain fields
    /// follow the packet brief: <c>seconds</c>, <c>running</c>, <c>directionSign</c>,
    /// <c>cabinFraction</c> and <c>doorFraction</c>. <see cref="PhaseMeters"/> and
    /// <see cref="CabinHeight"/> are optional extensions for packet C: when its
    /// <c>StationEscalatorFrame.PhaseMeters</c> is known it is authoritative;
    /// otherwise the phase derives from <see cref="Seconds"/>.
    /// </summary>
    public struct ModuleMotionState {
        public string ModuleId;
        /// <summary>Simulation seconds. Pausing the station must freeze this number.</summary>
        public double Seconds;
        /// <summary>False while paused: the current pose is held, not advanced.</summary>
        public bool Running;
        /// <summary>+1 the authored travel, -1 reversed, 0 stopped.</summary>
        public int DirectionSign;
        /// <summary>0 bottom stop … 1 top stop. NaN samples the endpoint/dwell cycle from <see cref="Seconds"/>.</summary>
        public float CabinFraction;
        /// <summary>0 shut … 1 open. NaN samples the endpoint/dwell cycle from <see cref="Seconds"/>.</summary>
        public float DoorFraction;
        /// <summary>Optional escalator phase in metres; NaN derives it from Seconds × 0.5 m/s.</summary>
        public double PhaseMeters;
        /// <summary>Optional lift cabin floor elevation in document z; NaN uses <see cref="CabinFraction"/> or the cycle.</summary>
        public double CabinHeight;

        public static ModuleMotionState Escalator(string moduleId, double seconds, bool running, int directionSign) =>
            new ModuleMotionState {
                ModuleId = moduleId, Seconds = seconds, Running = running, DirectionSign = directionSign,
                CabinFraction = float.NaN, DoorFraction = float.NaN, PhaseMeters = double.NaN, CabinHeight = double.NaN,
            };

        public static ModuleMotionState Lift(string moduleId, float cabinFraction, float doorFraction) =>
            new ModuleMotionState {
                ModuleId = moduleId, Seconds = 0, Running = false, DirectionSign = 1,
                CabinFraction = cabinFraction, DoorFraction = doorFraction, PhaseMeters = double.NaN, CabinHeight = double.NaN,
            };

        /// <summary>A state that leaves the current pose untouched.</summary>
        public static ModuleMotionState Hold(string moduleId) =>
            new ModuleMotionState {
                ModuleId = moduleId, Seconds = 0, Running = false, DirectionSign = 0,
                CabinFraction = float.NaN, DoorFraction = float.NaN, PhaseMeters = double.NaN, CabinHeight = double.NaN,
            };
    }

    /// <summary>One named part or traversal anchor of a vertical view.</summary>
    public sealed class VerticalPartRef {
        public string Name;
        public Transform Transform;
        public bool Moving;
        public VerticalPartRef(string name, Transform transform, bool moving) {
            Name = name ?? ""; Transform = transform; Moving = moving;
        }
    }

    /// <summary>
    /// The dimensioned segment chain of one escalator/walkway (source:
    /// <c>buildRampBand</c>). All values are derived from the authored run.
    /// </summary>
    internal sealed class BandRig {
        public Vector3 A, B, Lower, Upper, Climb;
        public float Length, InclineLength, RunPerMetre, FlatLength, Flat, ChainLength, Pitch, StepRise, StepRun;
        public float InclineDegrees, WidthBlocks, BodyWidth, BandWidth, RailWidth;
        public float AuthoredHorizontal, AuthoredRise, ExitLift, YawDegrees, PrefabYawDegrees, TravelSign;
        public int Count;
        public bool PrefabFrame;
        public bool WideShell;
    }

    /// <summary>One driven step: its tread+nosing mesh and its separate riser mesh.</summary>
    internal sealed class BandStep {
        public int Index;
        public Transform Tread;
        public Transform Riser;
    }

    /// <summary>One telescoping lift leaf: closed position, opening sign and travel.</summary>
    internal sealed class LiftLeaf {
        public Transform Transform;
        public float ClosedX, Sign, Travel;
    }

    /// <summary>The landing doors of one served level, front and back bank.</summary>
    internal sealed class LiftLevelRig {
        public int LevelZ;
        public Transform FrontGroup;
        public Transform BackGroup;
        public List<LiftLeaf> Front;
        public List<LiftLeaf> Back;
    }

    /// <summary>The moving parts of one lift: cabin and its two door banks.</summary>
    internal sealed class LiftRig {
        public Transform Frame;
        public Transform Cabin;
        public double PivotZ;
        public double Height;
        public double BottomStopZ, TopStopZ;
        public List<double> Stops;
        public List<int> Levels;
        public List<LiftLevelRig> LevelRigs;
        public List<LiftLeaf> CabinFront;
        public List<LiftLeaf> CabinBack;
        /// <summary>Counterweight, ropes, sheave, lanterns and displays, posed from the car's height.</summary>
        public LiftAnimRig Anim;
    }

    /// <summary>
    /// One built vertical-circulation view: the promoted prefab (exact match) or a
    /// dimensioned assembly, its named parts/anchors, its document-axis bounds and
    /// the per-module motion hook. The root sits at the source group pivot with a
    /// document-axis local frame (Unity <c>(x, elevation, plan y)</c>).
    /// </summary>
    public sealed class VerticalModuleView : IDisposable {
        public string ModuleId = "";
        public string Type = "";
        public VerticalModuleKind Kind;
        public Transform Root;
        /// <summary>True only when the promoted prefab reproduces the authored piece exactly.</summary>
        public bool UsedPrefab;
        public string PrefabKey = "";
        /// <summary>Why a supplied prefab was rejected; empty when it was used or none was supplied.</summary>
        public string PrefabRejectReason = "";
        /// <summary>Authored document-axis pivot of the source group.</summary>
        public Vector3 PivotDocument;
        public Bounds WorldBounds;
        public StationBox DocumentBounds;
        public int LevelMin, LevelMax;

        public IReadOnlyList<VerticalPartRef> Parts => parts;
        public double PhaseMeters { get; internal set; }
        public double RunLength { get; internal set; }
        public double StepPitch { get; internal set; }
        public double LoopSeconds { get; internal set; }
        public double EscalatorSpeed { get; internal set; } = VerticalModuleViews.EscalatorSpeed;
        public int StepCount { get; internal set; }
        public IReadOnlyList<double> Stops { get; internal set; } = Array.Empty<double>();
        public IReadOnlyList<int> Levels { get; internal set; } = Array.Empty<int>();
        public int PortalCount { get; internal set; }
        /// <summary>
        /// Full-height opaque side walls the style branch emitted: 2 for a steel housing,
        /// 0 for a glazed one (whose sides are the panel bays). A glazed lift must report
        /// 0  an opaque box at the same plane is what enclosed the glass.
        /// </summary>
        public int OpaqueShaftSidePanels { get; internal set; }
        public double CabinFloorZ { get; internal set; }
        public float DoorFraction { get; internal set; }
        public int AlignedStop { get; internal set; } = -1;

        internal BandRig Band;
        internal LiftRig Lift;
        internal List<BandStep> Steps;
        internal Transform BandGroup;
        public MeshRenderer BandProxyRenderer { get; internal set; }
        public Mesh BandTreadMesh { get; internal set; }
        internal Material[] BandTreadMaterials;
        public Mesh BandRiserMesh { get; internal set; }
        internal Material BandRiserMaterial;
        internal Quaternion BandStepLocalRotation = Quaternion.identity;
        internal Matrix4x4 BandStepLocalRotationMatrix = Matrix4x4.identity;
        internal Bounds BandLocalBounds;
        internal Vector3[] StepLocalPositions;
        internal float[] StepRiserScales;
        internal bool[] StepVisible;
        internal int LocalPoseVersion;
        internal Matrix4x4[] WorldTreadMatrices;
        internal int WorldTreadCount;
        internal Matrix4x4[] WorldRiserMatrices;
        internal int WorldRiserCount;
        internal int BuiltWorldPoseVersion = -1;
        internal Matrix4x4 BuiltGroupToWorld;
        internal Matrix4x4 BuiltWorldStepRot;
        internal bool HasCachedWorldTransform;
        internal Bounds CachedWorldBounds;
        internal EscalatorStepInstancedDrawer RegisteredDrawer;
        internal bool BandDirty = true;
        internal double LastAppliedBandPhase = double.NaN;
        internal readonly List<VerticalPartRef> parts = new List<VerticalPartRef>();
        internal readonly List<Mesh> Meshes = new List<Mesh>();
        internal Func<int, Material> MaterialFor;

        /// <summary>
        /// Apply one module state. A state naming another module returns false and
        /// changes nothing; the station must never drive every vertical piece with one
        /// global state.
        /// </summary>
        public bool Apply(ModuleMotionState state) {
            if (!string.IsNullOrEmpty(state.ModuleId) && !string.Equals(state.ModuleId, ModuleId, StringComparison.Ordinal))
                return false;
            switch (Kind) {
                case VerticalModuleKind.Escalator:
                case VerticalModuleKind.Walkway:
                    return VerticalModuleViews.ApplyBand(this, state);
                case VerticalModuleKind.Lift:
                    return VerticalModuleViews.ApplyLift(this, state);
                default:
                    return true; // a stair is static; the state was accepted and nothing needed to move
            }
        }

        public bool TryGetPart(string name, out Transform transform) {
            for (int i = 0; i < parts.Count; i++) {
                if (string.Equals(parts[i].Name, name, StringComparison.Ordinal)) { transform = parts[i].Transform; return true; }
            }
            transform = null;
            return false;
        }

        public bool TryGetPartBounds(string name, out Bounds bounds) {
            bounds = default;
            if (!TryGetPart(name, out var transform) || !transform) return false;
            return VerticalModuleViews.TryMeasureBounds(transform, out bounds);
        }

        /// <summary>Live world bounds over every renderer under the root.</summary>
        public Bounds MeasureWorldBounds() {
            Bounds bounds = default;
            bool any = false;
            if (Root) {
                var renderers = Root.GetComponentsInChildren<Renderer>(true);
                for (int i = 0; i < renderers.Length; i++) {
                    var renderer = renderers[i];
                    if (!renderer) continue;
                    if (!any) { bounds = renderer.bounds; any = true; } else bounds.Encapsulate(renderer.bounds);
                }
            }
            if (any) WorldBounds = bounds;
            return bounds;
        }

        /// <summary>Live document-axis AABB (min = plan x / plan y / elevation).</summary>
        public StationBox MeasureDocumentBounds() {
            var bounds = MeasureWorldBounds();
            Vector3 min = bounds.min, max = bounds.max;
            Vector3 docMin = new Vector3(float.MaxValue, float.MaxValue, float.MaxValue);
            Vector3 docMax = new Vector3(float.MinValue, float.MinValue, float.MinValue);
            for (int corner = 0; corner < 8; corner++) {
                var world = new Vector3((corner & 1) == 0 ? min.x : max.x, (corner & 2) == 0 ? min.y : max.y, (corner & 4) == 0 ? min.z : max.z);
                var doc = StationCoordinates.WorldToDocument(world);
                docMin = Vector3.Min(docMin, doc);
                docMax = Vector3.Max(docMax, doc);
            }
            DocumentBounds = new StationBox(docMin.x, docMin.y, docMin.z, docMax.x, docMax.y, docMax.z);
            return DocumentBounds;
        }

        internal void Register(string name, Transform transform, bool moving) {
            if (transform == null) return;
            parts.Add(new VerticalPartRef(name, transform, moving));
        }

        /// <summary>
        /// Sample one step's current world-space pose directly from the cached band arrays
        /// without requiring a per-step <see cref="Transform"/> GameObject.
        /// </summary>
        public bool TryGetStepWorldPose(int index, out bool visible, out Vector3 worldPosition,
            out Quaternion worldRotation, out Vector3 worldScale, out float riserScaleY) {
            visible = false;
            worldPosition = Vector3.zero;
            worldRotation = Quaternion.identity;
            worldScale = Vector3.one;
            riserScaleY = 0f;
            if (Band == null || BandGroup == null || StepLocalPositions == null ||
                index < 0 || index >= StepLocalPositions.Length) {
                return false;
            }
            visible = StepVisible[index];
            riserScaleY = StepRiserScales[index];
            worldPosition = BandGroup.TransformPoint(StepLocalPositions[index]);
            worldRotation = BandGroup.rotation * BandStepLocalRotation;
            worldScale = BandGroup.lossyScale;
            return true;
        }

        internal bool EnsureBandWorldBounds(out Bounds worldBounds) {
            if (Band == null || BandGroup == null) {
                worldBounds = default;
                return false;
            }
            var groupToWorld = BandGroup.localToWorldMatrix;
            if (!HasCachedWorldTransform || BuiltGroupToWorld != groupToWorld) {
                BuiltGroupToWorld = groupToWorld;
                BuiltWorldStepRot = groupToWorld * BandStepLocalRotationMatrix;
                CachedWorldBounds = VerticalModuleViews.TransformBounds(BandLocalBounds, groupToWorld);
                HasCachedWorldTransform = true;
                BuiltWorldPoseVersion = -1;
            }
            worldBounds = CachedWorldBounds;
            return true;
        }

        internal void EnsureBandWorldMatrices() {
            if (Band == null || BandGroup == null || StepLocalPositions == null) {
                WorldTreadCount = 0;
                WorldRiserCount = 0;
                return;
            }
            var groupToWorld = BandGroup.localToWorldMatrix;
            if (!HasCachedWorldTransform || BuiltGroupToWorld != groupToWorld) {
                BuiltGroupToWorld = groupToWorld;
                BuiltWorldStepRot = groupToWorld * BandStepLocalRotationMatrix;
                CachedWorldBounds = VerticalModuleViews.TransformBounds(BandLocalBounds, groupToWorld);
                HasCachedWorldTransform = true;
                BuiltWorldPoseVersion = -1;
            }
            if (BuiltWorldPoseVersion == LocalPoseVersion) return;

            int count = StepLocalPositions.Length;
            if (WorldTreadMatrices == null || WorldTreadMatrices.Length < count) WorldTreadMatrices = new Matrix4x4[count];
            if (WorldRiserMatrices == null || WorldRiserMatrices.Length < count) WorldRiserMatrices = new Matrix4x4[count];

            var wr = BuiltWorldStepRot;
            float c0x = wr.m00, c0y = wr.m10, c0z = wr.m20;
            float c1x = wr.m01, c1y = wr.m11, c1z = wr.m21;
            float c2x = wr.m02, c2y = wr.m12, c2z = wr.m22;

            int treadCount = 0;
            int riserCount = 0;
            for (int i = 0; i < count; i++) {
                if (!StepVisible[i]) continue;
                var wp = groupToWorld.MultiplyPoint3x4(StepLocalPositions[i]);
                Matrix4x4 m;
                m.m00 = c0x; m.m10 = c0y; m.m20 = c0z; m.m30 = 0f;
                m.m01 = c1x; m.m11 = c1y; m.m21 = c1z; m.m31 = 0f;
                m.m02 = c2x; m.m12 = c2y; m.m22 = c2z; m.m32 = 0f;
                m.m03 = wp.x; m.m13 = wp.y; m.m23 = wp.z; m.m33 = 1f;
                WorldTreadMatrices[treadCount++] = m;

                float sy = StepRiserScales[i];
                if (sy > 1e-5f) {
                    m.m01 = c1x * sy;
                    m.m11 = c1y * sy;
                    m.m21 = c1z * sy;
                    WorldRiserMatrices[riserCount++] = m;
                }
            }
            WorldTreadCount = treadCount;
            WorldRiserCount = riserCount;
            BuiltWorldPoseVersion = LocalPoseVersion;
        }

        public void Dispose() {
            if (RegisteredDrawer != null) {
                RegisteredDrawer.Unregister(this);
                RegisteredDrawer = null;
            }
            for (int i = 0; i < Meshes.Count; i++) VerticalModuleViews.DestroyObject(Meshes[i]);
            Meshes.Clear();
            Steps = null;
            Band = null;
            Lift = null;
            BandGroup = null;
            BandProxyRenderer = null;
            BandTreadMesh = null;
            BandTreadMaterials = null;
            BandRiserMesh = null;
            BandRiserMaterial = null;
            StepLocalPositions = null;
            StepRiserScales = null;
            StepVisible = null;
            WorldTreadMatrices = null;
            WorldRiserMatrices = null;
            WorldTreadCount = 0;
            WorldRiserCount = 0;
        }
    }

    /// <summary>
    /// The runtime recipes for stairs, escalators, walkways and lifts. Each recipe is
    /// dimensioned from the authored record and traces the TypeScript owners
    /// (`render/models/pieces/StairModel.ts`, `EscalatorModel.ts`, `LiftModel.ts`,
    /// `sim/stairs.ts`, `sim/escalators.ts`, `sim/lifts.ts`).
    ///
    /// The escalator recipe instances the promoted <c>Escalator</c> prefab when the
    /// authored run is the family's canonical 9-cell / 5 m / 30° / narrow one — all
    /// fourteen Zoo runs are. Its baked step band is hidden and replaced by named,
    /// per-module driven steps, so the fixed truss, balustrades, handrails, comb
    /// plates and landing decks keep the promoted artwork while the moving band is
    /// driven from state. Nothing is scaled to fit: a prefab whose authored run does
    /// not match is rejected and the piece is assembled from primitives instead.
    ///
    /// Lifts are always assembled at their authored shaft length and gap list (both
    /// Zoo lifts are longer than the promoted five-metre reference), with one landing
    /// portal per served level, a cabin whose floor is the driven channel, and
    /// telescoping landing/cabin leaves.
    /// </summary>
    public static partial class VerticalModuleViews {
        public const float EscalatorSpeed = .5f;
        public const float LiftDoorSeconds = 2f;
        public const float LiftDwellSeconds = 6f;
        public const float LiftSpeed = 1.5f;

        // Palette ids shared with StationMaterials so a generated part reads as the
        // same station kit (index order is the palette's own), plus two glazed-lift
        // overrides matching `LiftModel.ts` (`steel` metalness 0.18 / roughness 0.32,
        // `glass` opacity 0.20).
        public const int PaletteGlass = 10, PaletteSteel = 6, PaletteDark = 5, PaletteLight = 13, PaletteLine = 7, PaletteWarm = 8, PalettePlatform = 2, PaletteRed = 9, PaletteGreen = 12;
        public const int PaletteLiftSteel = 14, PaletteLiftGlass = 15;
        public const int PaletteRampSteel = 16, PaletteRampTread = 17, PaletteRampRubber = 18, PaletteRampCladding = 19;
        public const float LiftGlassOpacity = .20f;

        /// <summary>The escalator family's authored reference run (Escalator.prefab).</summary>
        public const int CanonicalEscalatorRunCells = 9;
        public const float CanonicalEscalatorRise = 5f;
        public const float CanonicalEscalatorIncline = 30f;
        /// <summary>The straight-stair family's authored reference run (StairStraight.prefab).</summary>
        public const int CanonicalStairRunCells = 8;
        public const float CanonicalStairRise = 5f;
        public const float CanonicalStairTreadWidth = .79f;
        /// <summary>The promoted Lift.prefab is one 2 × 2 shaft with a single five-metre interval.</summary>
        public const float CanonicalLiftShaftHeight = 5f;

        // TypeScript constants (game/src/sim/constants.ts, rampSurface.ts).
        const float StairRailProud = .105f;
        const float StairTreadThickness = .09f;
        const float StairRiseTarget = 1f / 6f;
        const float StairStringerThickness = .32f;
        const float StairSoffitThickness = .06f;
        const float StairLandingThickness = .5f;
        const float StairRailHeight = .95f;
        const float StairRailRadius = .035f;
        const float StairFencePostRadius = .026f;
        const float StairFenceTopRailHeight = .97f;
        const float StairFenceTopRailRadius = .029f;
        const float StairLead = .34f;
        const float StairReturnRadius = .25f;
        const float StairTransitionLength = .3f;
        const float StairBodyDrop = .36f;
        const float EscalatorBandBase = .68f;
        const float EscalatorBalustradeSpacing = .82f;
        const float EscalatorSkirtInset = .08f;
        const float EscalatorWideBodyInset = .08f;
        const float EscalatorWideBalustradeInset = .62f;
        const float EscalatorWideBandInset = .84f;
        const float EscalatorTripleBalustradeInset = .96f;
        const float EscalatorTripleBandInset = 1.26f;
        const float EscalatorFlatLength = .5f;
        const float EscalatorTrussDepth = .34f;
        const float EscalatorSurfaceClearance = .005f;
        const float EscalatorBaseBury = .02f;
        const float EscalatorStepPitch = .4f;
        const float LiftOuter = .94f;
        const float LiftCap = .14f;
        const float LiftCapPlan = 1.98f;
        const float LiftInner = .72f;
        const float LiftDoorwayHeight = 2.58f;
        const int LiftStep = 5;
        const float LiftFloorSink = .01f;
        const float LiftPanelWidth = .378f;

        static readonly Dictionary<int, Material> DefaultMaterials = new Dictionary<int, Material>();
        static Shader defaultShader;
        internal static readonly Color32[] Palette = {
            new Color32(184, 185, 178, 255), new Color32(141, 151, 153, 255), new Color32(219, 212, 195, 255),
            new Color32(79, 113, 67, 255), new Color32(93, 106, 110, 255), new Color32(61, 69, 76, 255),
            new Color32(181, 192, 195, 255), new Color32(42, 107, 118, 255), new Color32(217, 169, 61, 255),
            new Color32(139, 77, 59, 255), new Color32(79, 140, 148, 255), new Color32(83, 60, 49, 255),
            new Color32(75, 120, 58, 255), new Color32(215, 227, 225, 255),
            new Color32(183, 189, 196, 255), StationGlass.DefaultTint,
            new Color32(182, 190, 195, 255), new Color32(81, 88, 95, 255), new Color32(23, 27, 32, 255),
            new Color32(75, 83, 92, 255),
        };

        internal static void ConfigurePaletteMaterial(Material material, int palette) {
            if (!material) return;
            if (palette == PaletteGlass || palette == PaletteLiftGlass) {
                if (material.HasProperty("_BaseColor")) material.SetColor("_BaseColor", StationGlass.DefaultTint);
                if (material.HasProperty("_Color")) material.SetColor("_Color", StationGlass.DefaultTint);
                StationGlass.MakeTransparent(material, palette == PaletteLiftGlass ? LiftGlassOpacity : .26f);
                return;
            }
            if (palette == PaletteSteel) {
                material.enableInstancing = true;
                if (material.HasProperty("_Metallic")) material.SetFloat("_Metallic", .72f);
                if (material.HasProperty("_Smoothness")) material.SetFloat("_Smoothness", .66f);
            } else if (palette == PaletteLiftSteel) {
                // `LiftModel.buildGlassLift`: keep stainless readable under the station's
                // lights without an environment map (`metalness = 0.18, roughness = 0.32`).
                material.enableInstancing = true;
                if (material.HasProperty("_Metallic")) material.SetFloat("_Metallic", .18f);
                if (material.HasProperty("_Smoothness")) material.SetFloat("_Smoothness", .68f);
            } else if (palette >= PaletteRampSteel && palette <= PaletteRampRubber) {
                material.enableInstancing = true;
                float metallic = palette == PaletteRampSteel ? .36f : palette == PaletteRampTread ? .27f : 0f;
                float smoothness = palette == PaletteRampSteel ? .72f : palette == PaletteRampTread ? .51f : .65f;
                if (material.HasProperty("_Metallic")) material.SetFloat("_Metallic", metallic);
                if (material.HasProperty("_Smoothness")) material.SetFloat("_Smoothness", smoothness);
            } else if (palette == PaletteDark) {
                if (material.HasProperty("_Metallic")) material.SetFloat("_Metallic", .35f);
                if (material.HasProperty("_Smoothness")) material.SetFloat("_Smoothness", .45f);
            } else if (palette == PaletteWarm) {
                material.enableInstancing = true;
                if (material.HasProperty("_Metallic")) material.SetFloat("_Metallic", .1f);
                if (material.HasProperty("_Smoothness")) material.SetFloat("_Smoothness", .6f);
            }
        }

        internal static Material CreatePaletteMaterial(Shader shader, int palette, string name) {
            palette = Mathf.Clamp(palette, 0, Palette.Length - 1);
            if (palette == PaletteGlass || palette == PaletteLiftGlass)
                return StationGlazing.Pane(shader, name, palette == PaletteLiftGlass ? LiftGlassOpacity : .26f);
            if (palette == PaletteSteel) {
                var brushed = StationCommonMaterials.CreateStainless(shader, name, StationStainlessPreset.Brushed304);
                if (brushed) return brushed;
            } else if (palette == PaletteLiftSteel || palette == PaletteRampSteel) {
                var satin = StationCommonMaterials.CreateStainless(shader, name, StationStainlessPreset.SatinSheet);
                if (satin) return satin;
            } else if (palette == PaletteRampCladding) {
                var cladding = StationCommonMaterials.CreateRampCladding(shader, name);
                if (cladding) return cladding;
            }
            var material = new Material(shader) { color = Palette[palette], name = name };
            ConfigurePaletteMaterial(material, palette);
            return material;
        }

        /// <summary>Fallback material for tests and a host with no palette (the shader is found once).</summary>
        public static Material DefaultMaterial(int palette) {
            palette = Mathf.Clamp(palette, 0, Palette.Length - 1);
            if (DefaultMaterials.TryGetValue(palette, out var existing) && existing) return existing;
            if (!defaultShader) defaultShader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Unlit/Color") ?? Shader.Find("Sprites/Default");
            var material = CreatePaletteMaterial(defaultShader, palette, "Vertical " + palette);
            DefaultMaterials[palette] = material;
            return material;
        }

        /* --------------------------------------------------------------- entry */

        /// <summary>
        /// Per-world pool sharing identical escalator tread, riser, and zero-triangle proxy
        /// meshes across escalators of the same step dimensions so GPU-instanced draws batch
        /// across every escalator in the station.
        /// </summary>
        internal sealed class BandStepMeshPool : IDisposable {
            readonly Dictionary<(int RunKey, int WidthKey), Mesh> treadMeshes =
                new Dictionary<(int RunKey, int WidthKey), Mesh>();
            readonly Dictionary<(int RunKey, int WidthKey, int RiseKey), Mesh> riserMeshes =
                new Dictionary<(int RunKey, int WidthKey, int RiseKey), Mesh>();
            Mesh proxyMesh;

            public Mesh GetOrCreateTread(BandRig band) {
                var key = (Mathf.RoundToInt(band.StepRun * 10000f), Mathf.RoundToInt(band.BandWidth * 10000f));
                if (treadMeshes.TryGetValue(key, out var existing) && existing != null) return existing;
                var created = BuildTreadMesh(band);
                treadMeshes[key] = created;
                return created;
            }

            public Mesh GetOrCreateRiser(BandRig band) {
                var key = (
                    Mathf.RoundToInt(band.StepRun * 10000f),
                    Mathf.RoundToInt(band.BandWidth * 10000f),
                    Mathf.RoundToInt(band.StepRise * 10000f));
                if (riserMeshes.TryGetValue(key, out var existing) && existing != null) return existing;
                var created = BuildRiserMesh(band);
                riserMeshes[key] = created;
                return created;
            }

            public Mesh GetOrCreateProxy() {
                if (proxyMesh != null) return proxyMesh;
                proxyMesh = BuildBandProxyMesh();
                return proxyMesh;
            }

            public void Dispose() {
                foreach (var mesh in treadMeshes.Values) DestroyObject(mesh);
                foreach (var mesh in riserMeshes.Values) DestroyObject(mesh);
                treadMeshes.Clear();
                riserMeshes.Clear();
                if (proxyMesh != null) {
                    DestroyObject(proxyMesh);
                    proxyMesh = null;
                }
            }
        }

        /// <summary>
        /// Build one vertical module view under <paramref name="parent"/>. The parent
        /// must be an identity world root (the station renderer contract); the view
        /// places its own pivot. Returns false for an unknown type or a record without
        /// the endpoints the recipe needs, leaving no partial object behind.
        /// </summary>
        public static bool TryBuild(VerticalModuleRequest request, Transform parent, out VerticalModuleView view) =>
            TryBuild(request, parent, out view, null);

        internal static bool TryBuild(VerticalModuleRequest request, Transform parent, out VerticalModuleView view,
            BandStepMeshPool stepMeshPool) {
            view = null;
            if (parent == null || string.IsNullOrEmpty(request.Type)) return false;
            VerticalModuleKind kind;
            switch (request.Type) {
                case "stair": kind = VerticalModuleKind.Stair; break;
                case "escalator": kind = VerticalModuleKind.Escalator; break;
                case "walkway": kind = VerticalModuleKind.Walkway; break;
                case "lift": kind = VerticalModuleKind.Lift; break;
                default: return false;
            }
            var root = new GameObject(string.IsNullOrEmpty(request.ModuleId) ? "vertical-module" : request.ModuleId);
            root.transform.SetParent(parent, false);
            if (request.Facts != null && request.Facts.Axis != 0) {
                int anchorX = request.X, anchorY = request.Y, axis = request.Facts.Axis;
                if (request.Solid != null) {
                    var origSolid = request.Solid;
                    request.Solid = (lx, ly, lz) => {
                        Metro.Sim.StationBlockAxis.OrientedModuleCell(anchorX, anchorY, axis, lx, ly, lz, out int ox, out int oy);
                        return origSolid(ox, oy, lz);
                    };
                }
                if (request.CellFinish != null) {
                    var origFinish = request.CellFinish;
                    request.CellFinish = (lx, ly, lz) => {
                        Metro.Sim.StationBlockAxis.OrientedModuleCell(anchorX, anchorY, axis, lx, ly, lz, out int ox, out int oy);
                        return origFinish(ox, oy, lz);
                    };
                }
            }
            var context = new BuildContext { Request = request, Root = root.transform, Kind = kind, StepMeshPool = stepMeshPool };
            var candidate = new VerticalModuleView { ModuleId = request.ModuleId ?? "", Type = request.Type, Kind = kind, Root = root.transform, MaterialFor = request.MaterialFor };
            try {
                bool built;
                switch (kind) {
                    case VerticalModuleKind.Stair: built = BuildStair(context, candidate); break;
                    case VerticalModuleKind.Lift: built = BuildLift(context, candidate); break;
                    default: built = BuildBand(context, candidate); break;
                }
                if (!built) {
                    DestroyObject(root);
                    return false;
                }
                if (request.Facts != null && (request.Facts.Axis != 0 || request.Facts.HasRailOffset)) {
                    var pos = root.transform.localPosition;
                    var rot = root.transform.localRotation;
                    if (request.Facts.Axis != 0) {
                        double a = request.Facts.Axis * Math.PI / 180.0;
                        double c = Math.Cos(a), s = Math.Sin(a);
                        double dx = pos.x - (request.X + 0.5);
                        double dy = pos.z - (request.Y + 0.5);
                        pos.x = (float)(request.X + 0.5 + dx * c - dy * s);
                        pos.z = (float)(request.Y + 0.5 + dx * s + dy * c);
                        rot = Quaternion.Euler(0f, -request.Facts.Axis, 0f) * rot;
                    }
                    if (request.Facts.HasRailOffset) {
                        pos.x += (float)request.Facts.RailOffsetX;
                        pos.z += (float)request.Facts.RailOffsetY;
                    }
                    root.transform.localPosition = pos;
                    root.transform.localRotation = rot;
                    candidate.PivotDocument = new Vector3(pos.x, pos.z, pos.y);
                }
                candidate.LevelMin = context.LevelMin;
                candidate.LevelMax = context.LevelMax;
                candidate.WorldBounds = candidate.MeasureWorldBounds();
                candidate.MeasureDocumentBounds();
                view = candidate;
                return true;
            } catch (Exception error) {
                DestroyObject(root);
                candidate.Dispose();
                Debug.LogWarning("Vertical module " + request.Type + " " + request.ModuleId + " failed: " + error.Message);
                return false;
            }
        }

        /// <summary>
        /// Build a placement/move ghost for `stair` (flights and `stair-block`), `escalator`,
        /// `walkway`, or `lift` through the exact same geometry builder the live station renderer
        /// commits — materializing phase-0 escalator/walkway steps into one mesh so the preview
        /// never needs the live instanced step drawer and never falls back to a plain box.
        /// </summary>
        public static bool TryBuildPreview(
            StationModuleRecord record, StationIndex index, RuntimeCatalogue catalogue,
            Transform parent, Material ghostMaterial, out GameObject root, out List<Mesh> meshes,
            Material arrowMaterial = null) {
            root = null;
            meshes = null;
            if (record?.Facts == null || parent == null || ghostMaterial == null) return false;
            var type = record.Type;
            if (type != "stair" && type != "escalator" && type != "walkway" && type != "lift") return false;
            Func<int, int, int, bool> solid = (x, y, z) =>
                index != null && StationFootprints.IsSolidAt(index, x, y, z);
            Func<int, int, int, string> cellFinish = (x, y, z) => {
                var cell = index?.GetCell(x, y, z);
                return cell != null && cell.FinishTop.Length > 0 ? cell.FinishTop : null;
            };
            List<ModuleFacts> neighbours = null;
            if (index != null && type != "lift") {
                neighbours = new List<ModuleFacts>(32);
                string[] neighbourTypes = { "stair", "escalator", "walkway", "lift", "exit", "fence" };
                for (int t = 0; t < neighbourTypes.Length; t++) {
                    var bucket = index.ModulesOfType(neighbourTypes[t]);
                    for (int i = 0; i < bucket.Count; i++) {
                        var m = bucket[i];
                        if (m == null || string.Equals(m.Id, record.Id, StringComparison.Ordinal)) continue;
                        neighbours.Add(m.Facts);
                    }
                }
            }
            GameObject prefab = null;
            string prefabKey = null;
            if (catalogue != null) {
                var visual = ModuleViews.Resolve(record.Facts, Array.Empty<ModuleFacts>(), catalogue);
                if (visual.HasModel && catalogue.TryGet(visual.Key, out var entry) && entry != null) {
                    prefab = entry.prefab;
                    prefabKey = visual.Key;
                }
            }
            var request = VerticalModuleRequest.FromFacts(
                record.Facts, prefab, prefabKey, solid,
                _ => ghostMaterial, _ => ghostMaterial, cellFinish, neighbours);
            var attachedExit = StationExitSnapping.ExitForLift(index, record, preview: true);
            int bayHeight = attachedExit == null ? 0 : StationExitSnapping.LiftBayHeight(record);
            request.HasExitLiftBay = bayHeight > 0;
            request.Preview = true;
            if (!TryBuild(request, parent, out var view, null) || view?.Root == null) return false;
            MaterializeBandStepsForPreview(view, ghostMaterial);
            root = view.Root.gameObject;
            root.name = "ghost " + (string.IsNullOrEmpty(record.Id) ? type : record.Id) + " " + type;
            bool glazedBand = (type == "escalator" || type == "walkway") && record.Config.Text("style") != "steel";
            if (TryFlattenPreviewMesh(root, type, ghostMaterial, glazedBand, out var combined)) {
                for (int i = 0; i < view.Meshes.Count; i++) DestroyObject(view.Meshes[i]);
                view.Meshes.Clear();
                meshes = new List<Mesh>(2) { combined };
            } else {
                foreach (var r in root.GetComponentsInChildren<Renderer>(true)) {
                    if (r == null) continue;
                    int count = Mathf.Max(1, r.sharedMaterials.Length);
                    var mats = new Material[count];
                    for (int i = 0; i < count; i++) mats[i] = ghostMaterial;
                    r.sharedMaterials = mats;
                    r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                    r.receiveShadows = false;
                }
                meshes = new List<Mesh>(view.Meshes.Count + 1);
                meshes.AddRange(view.Meshes);
                view.Meshes.Clear();
            }
            if ((type == "escalator" || type == "walkway") && view.Band != null) {
                var arrowMesh = BuildBandPreviewArrow(view.Band, root.transform, arrowMaterial ?? ghostMaterial);
                if (arrowMesh != null) meshes.Add(arrowMesh);
            }
            if (type == "lift" && arrowMaterial != null) {
                var arrowMesh = BuildLiftDoorDirectionArrowMesh(record, index, preview: true, out _);
                if (arrowMesh != null) {
                    var arrowGo = NewMeshObject("preview-direction-arrow", root.transform, arrowMesh, arrowMaterial);
                    arrowGo.transform.localPosition = Vector3.zero;
                    arrowGo.transform.localRotation = Quaternion.Euler(0f, -90f * record.Rotation, 0f);
                    if (arrowGo.TryGetComponent<MeshRenderer>(out var arrowRenderer)) {
                        arrowRenderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                        arrowRenderer.receiveShadows = false;
                    }
                    meshes.Add(arrowMesh);
                }
            }
            if (bayHeight > 0 && StationExitSnapping.TryLiftBay(attachedExit, record, out var bay)) {
                var hall = new GameObject("exit-elevator-preview").transform;
                hall.SetParent(root.transform, false);
                hall.SetPositionAndRotation(
                    parent.TransformPoint(StationCoordinates.FloorTop(attachedExit.X, attachedExit.Y, attachedExit.Z) + ModulePlacement.AnchorOffset(attachedExit.Facts)),
                    parent.rotation * ModulePlacement.Rotation(attachedExit.Facts));
                StationStreetModuleRenderer.BuildExitLiftShell(bay, bayHeight,
                    StationExitSnapping.LiftDoorFaces(attachedExit, record, bay), hall,
                    ghostMaterial, ghostMaterial, ghostMaterial, ghostMaterial, null, meshes,
                    StationFootprints.ExitLengthMetrics(attachedExit).BackY);
            }
            return true;
        }

        /// <summary>
        /// Build a standalone floating travel/door-direction arrow for a placed <c>escalator</c>,
        /// <c>walkway</c>, <c>metal-detector</c>, <c>cubicle</c>, or <c>lift</c> (hover/selection overlay), using
        /// the exact same geometry and outdoor-surface / exit-landing lift as placement previews.
        /// </summary>
        public static bool TryBuildDirectionArrow(
            StationModuleRecord record, StationIndex index, Transform parent, Material material,
            out GameObject arrowGo, out Mesh arrowMesh) {
            arrowGo = null;
            arrowMesh = null;
            if (record?.Facts == null || parent == null || material == null) return false;
            var type = record.Type;
            if (type == "lift") {
                arrowMesh = BuildLiftDoorDirectionArrowMesh(record, index, preview: false, out var pivotDoc);
                if (arrowMesh == null) return false;
                if (record.Axis != 0) {
                    double a = record.Axis * Math.PI / 180.0;
                    double c = Math.Cos(a), s = Math.Sin(a);
                    double dx = pivotDoc.x - (record.X + 0.5);
                    double dy = pivotDoc.y - (record.Y + 0.5);
                    pivotDoc.x = (float)(record.X + 0.5 + dx * c - dy * s);
                    pivotDoc.y = (float)(record.Y + 0.5 + dx * s + dy * c);
                }
                if (record.HasRailOffset) {
                    pivotDoc.x += (float)record.RailOffsetX;
                    pivotDoc.y += (float)record.RailOffsetY;
                }
                arrowGo = new GameObject("preview-direction-arrow");
                arrowGo.transform.SetParent(parent, false);
                arrowGo.transform.localPosition = StationCoordinates.Point(pivotDoc);
                arrowGo.transform.localRotation = ModulePlacement.Rotation(record.Facts);
                arrowGo.AddComponent<MeshFilter>().sharedMesh = arrowMesh;
                var liftRenderer = arrowGo.AddComponent<MeshRenderer>();
                liftRenderer.sharedMaterial = material;
                liftRenderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                liftRenderer.receiveShadows = false;
                return true;
            }
            if (type == "metal-detector" || type == "cubicle" || type == "gate") {
                if (type == "gate") {
                    string door = record.Config.Text("door");
                    if (string.Equals(door, "fence", StringComparison.Ordinal) ||
                        string.Equals(door, "none", StringComparison.Ordinal)) return false;
                    string dir = record.Config.Text("dir");
                    if (!string.Equals(dir, "in", StringComparison.Ordinal) &&
                        !string.Equals(dir, "out", StringComparison.Ordinal)) return false;
                    arrowMesh = BuildGateDirectionArrowMesh(string.Equals(dir, "out", StringComparison.Ordinal) ? -1 : 1);
                } else {
                    arrowMesh = type == "cubicle"
                        ? BuildCubicleDoorDirectionArrowMesh()
                        : BuildMetalDetectorDirectionArrowMesh();
                }
                if (arrowMesh == null) return false;
                arrowGo = new GameObject("preview-direction-arrow");
                arrowGo.transform.SetParent(parent, false);
                var pos = StationCoordinates.FloorTop(record.X, record.Y, record.Z) + ModulePlacement.AnchorOffset(record.Facts);
                if (index != null) pos.y += StationOutdoorSurfaceLift.ForIndex(index).LiftOf(record);
                arrowGo.transform.SetPositionAndRotation(pos, ModulePlacement.Rotation(record.Facts));
                arrowGo.AddComponent<MeshFilter>().sharedMesh = arrowMesh;
                var detRenderer = arrowGo.AddComponent<MeshRenderer>();
                detRenderer.sharedMaterial = material;
                detRenderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                detRenderer.receiveShadows = false;
                return true;
            }
            if (type != "escalator" && type != "walkway") return false;
            var facts = record.Facts;
            if (!facts.From.HasValue && !facts.To.HasValue) return false;
            var from = facts.From.HasValue
                ? new Vector3Int(facts.From.X, facts.From.Y, facts.From.Z)
                : new Vector3Int(facts.X, facts.Y, facts.Z);
            var to = new Vector3Int(facts.To.X, facts.To.Y, facts.To.Z);
            bool escalator = type == "escalator";
            float inclineDegrees = escalator ? (float)facts.Config.Number("incline", 30) : 0f;
            float widthBlocks = (float)facts.Config.Number("width", 1);
            List<ModuleFacts> neighbours = null;
            if (index?.Document?.Modules != null) {
                var mods = index.Document.Modules;
                for (int i = 0; i < mods.Count; i++) {
                    var m = mods[i];
                    if (m != null && m.Type == "exit") {
                        neighbours ??= new List<ModuleFacts>(8);
                        neighbours.Add(m.Facts);
                    }
                }
            }
            var band = BandGeometry(from, to, inclineDegrees, widthBlocks, escalator, neighbours);
            if (band == null) return false;
            arrowMesh = BuildBandPreviewArrowMesh(band);
            if (arrowMesh == null) return false;
            arrowGo = new GameObject("preview-direction-arrow");
            arrowGo.transform.SetParent(parent, false);
            arrowGo.transform.localPosition = StationCoordinates.Point(band.Lower);
            arrowGo.transform.localRotation = Quaternion.identity;
            arrowGo.AddComponent<MeshFilter>().sharedMesh = arrowMesh;
            var renderer = arrowGo.AddComponent<MeshRenderer>();
            renderer.sharedMaterial = material;
            renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            renderer.receiveShadows = false;
            return true;
        }

        /// <summary>
        /// Placement ghost only (<c>EscalatorModel.ts</c> lines 408-418): a bright arrow floating
        /// 0.5 m above the handrail along <c>band.A → band.B</c> showing the travel direction
        /// (up an ascending escalator, down a descending escalator, and along a moving walkway).
        /// </summary>
        static Mesh BuildBandPreviewArrow(BandRig band, Transform parent, Material material) {
            if (band == null || parent == null || material == null) return null;
            var mesh = BuildBandPreviewArrowMesh(band);
            if (mesh == null) return null;
            var go = NewMeshObject("preview-direction-arrow", parent, mesh, material);
            go.transform.localPosition = Vector3.zero;
            go.transform.localRotation = Quaternion.identity;
            if (go.TryGetComponent<MeshRenderer>(out var renderer)) {
                renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                renderer.receiveShadows = false;
            }
            return mesh;
        }

        /// <summary>
        /// Target spacing along an escalator or moving walkway run between direction arrows (metres),
        /// matching <c>RAMP_DIRECTION_ARROW_SPACING</c> in <c>EscalatorModel.ts</c>.
        /// </summary>
        public const float RampDirectionArrowSpacing = 7.5f;

        /// <summary>
        /// Number of evenly spaced travel-direction arrows along a band of length <paramref name="len"/>
        /// metres (1 for standard single-storey runs ≤ 11.25 m; multiple spaced ~7.5 m apart on
        /// multi-storey escalators and moving walkways).
        /// </summary>
        public static int BandDirectionArrowCount(float len) {
            if (len <= 1e-4f) return 0;
            return Mathf.Max(1, Mathf.FloorToInt(len / RampDirectionArrowSpacing + 0.5f));
        }

        static Mesh BuildBandPreviewArrowMesh(BandRig band) {
            if (band == null || band.Length < 1e-4f) return null;
            var delta = band.B - band.A;
            float len = delta.magnitude;
            int count = BandDirectionArrowCount(len);
            if (count <= 0) return null;
            var t = delta / len;
            var docUp = new Vector3(0f, 0f, 1f);
            var side = Vector3.Cross(docUp, t);
            if (side.sqrMagnitude < 1e-8f) return null;
            side.Normalize();
            var normal = Vector3.Cross(t, side).normalized;
            var arrowRot = RotationFromBasis(t, side, normal);

            // Unified with the elevator & metal-detector preview arrow style (`EscalatorModel.ts`
            // `buildRampBandDirectionArrow`): compact, gap-free shaft + 4-sided pyramid head(s)
            // evenly spaced along the run at 0.5 m above the 1.0 m handrail (`arrowZ = 1.5 m`).
            const float arrowZ = 1.5f;
            const float headRadius = 0.28f;
            const float headLength = 0.54f;
            float shaftLen = Mathf.Min(0.86f, Mathf.Max(0.25f, len * 0.45f));
            float totalLen = shaftLen + headLength;
            float step = len / count;

            var part = new PartMesh(band.Lower);
            var origin = band.A + normal * arrowZ;
            for (int ai = 0; ai < count; ai++) {
                float center = (ai + 0.5f) * step;
                float shaftStart = center - totalLen * 0.5f;
                float shaftEnd = shaftStart + shaftLen;
                float shaftCenter = (shaftStart + shaftEnd) * 0.5f;
                float headBase = shaftEnd;
                float headTip = headBase + headLength;

                part.Box(origin + t * shaftCenter, new Vector3(shaftLen, 0.22f, 0.10f), arrowRot);

                var baseCenter = origin + t * headBase;
                var tip = origin + t * headTip;
                var c0 = baseCenter + normal * headRadius;
                var c1 = baseCenter - side * headRadius;
                var c2 = baseCenter - normal * headRadius;
                var c3 = baseCenter + side * headRadius;
                Vector3[] ring = { c0, c1, c2, c3 };
                for (int i = 0; i < 4; i++) {
                    var a = ring[i];
                    var b = ring[(i + 1) & 3];
                    var mid = (a + b) * 0.5f;
                    var outward = (mid - baseCenter).normalized * headLength + t * headRadius;
                    part.TriDoc(a, b, tip, outward);
                }
                part.QuadDoc(c0, c3, c2, c1, -t);
            }

            return part.BuildMesh("preview-direction-arrow");
        }

        /// <summary>
        /// Local-space walk-through direction arrow for a <c>metal-detector</c>
        /// (<c>SecurityScreeningModel.ts</c>): shaft + 4-sided pyramid head pointing along
        /// local <c>+y</c> (Unity <c>+z</c>) through the centre of the arch.
        /// </summary>
        public static Mesh BuildMetalDetectorDirectionArrowMesh() {
            var t = new Vector3(0f, 1f, 0f);
            var side = new Vector3(-1f, 0f, 0f);
            var normal = new Vector3(0f, 0f, 1f);
            var arrowRot = RotationFromBasis(t, side, normal);

            const float arrowZ = 0.22f;
            const float headRadius = 0.20f;
            const float headLength = 0.40f;
            const float shaftStart = -0.46f;
            const float shaftEnd = 0.06f;
            const float shaftLen = shaftEnd - shaftStart;
            const float shaftCenter = (shaftStart + shaftEnd) * 0.5f;
            const float headBase = shaftEnd;
            const float headTip = headBase + headLength;

            var part = new PartMesh(Vector3.zero);
            var origin = normal * arrowZ;
            part.Box(origin + t * shaftCenter, new Vector3(shaftLen, 0.16f, 0.08f), arrowRot);

            var baseCenter = origin + t * headBase;
            var tip = origin + t * headTip;
            var c0 = baseCenter + normal * headRadius;
            var c1 = baseCenter - side * headRadius;
            var c2 = baseCenter - normal * headRadius;
            var c3 = baseCenter + side * headRadius;
            Vector3[] ring = { c0, c1, c2, c3 };
            for (int i = 0; i < 4; i++) {
                var a = ring[i];
                var b = ring[(i + 1) & 3];
                var mid = (a + b) * 0.5f;
                var outward = (mid - baseCenter).normalized * headLength + t * headRadius;
                part.TriDoc(a, b, tip, outward);
            }
            part.QuadDoc(c0, c3, c2, c1, -t);

            return part.BuildMesh("preview-direction-arrow");
        }

        /// <summary>
        /// Local-space walk-through direction arrow for a directional one-way <c>gate</c>
        /// (<c>GateModel.ts</c> <c>buildGateDirectionArrow</c>): shaft + 4-sided pyramid head
        /// centred in the passage lane (<c>x = 0.15, z = 0.92</c>), pointing along local
        /// <c>+y</c> for <c>forwardSign &gt; 0</c> (<c>in</c>) or <c>-y</c> for <c>out</c>.
        /// </summary>
        public static Mesh BuildGateDirectionArrowMesh(int forwardSign) {
            float sign = forwardSign < 0 ? -1f : 1f;
            var t = new Vector3(0f, sign, 0f);
            var normal = new Vector3(0f, 0f, 1f);
            var side = Vector3.Cross(normal, t);
            var arrowRot = RotationFromBasis(t, side, normal);

            const float laneX = 0.15f;
            const float arrowZ = 0.92f;
            const float headRadius = 0.19f;
            const float headLength = 0.38f;
            const float shaftStart = -0.45f;
            const float shaftEnd = 0.09f;
            const float shaftLen = shaftEnd - shaftStart;
            const float shaftCenter = (shaftStart + shaftEnd) * 0.5f;
            const float headBase = shaftEnd;
            const float headTip = headBase + headLength;

            var part = new PartMesh(Vector3.zero);
            var origin = new Vector3(laneX, 0f, arrowZ);
            part.Box(origin + t * shaftCenter, new Vector3(shaftLen, 0.15f, 0.07f), arrowRot);

            var baseCenter = origin + t * headBase;
            var tip = origin + t * headTip;
            var c0 = baseCenter + normal * headRadius;
            var c1 = baseCenter - side * headRadius;
            var c2 = baseCenter - normal * headRadius;
            var c3 = baseCenter + side * headRadius;
            Vector3[] ring = { c0, c1, c2, c3 };
            for (int i = 0; i < 4; i++) {
                var a = ring[i];
                var b = ring[(i + 1) & 3];
                var mid = (a + b) * 0.5f;
                var outward = (mid - baseCenter).normalized * headLength + t * headRadius;
                part.TriDoc(a, b, tip, outward);
            }
            part.QuadDoc(c0, c3, c2, c1, -t);

            return part.BuildMesh("preview-direction-arrow");
        }

        /// <summary>
        /// Local-space door-direction arrow for a <c>cubicle</c> (stall or standalone toilet,
        /// <c>CubicleModel.ts</c> <c>buildCubicleDoorDirectionArrow</c>): shaft + 4-sided pyramid
        /// head just outside the doorway (<c>local -y</c>, Unity <c>-z</c>), pointing outward.
        /// </summary>
        public static Mesh BuildCubicleDoorDirectionArrowMesh() {
            var t = new Vector3(0f, -1f, 0f);
            var normal = new Vector3(0f, 0f, 1f);
            var side = Vector3.Cross(normal, t);
            var arrowRot = RotationFromBasis(t, side, normal);

            const float arrowZ = 0.32f;
            const float headRadius = 0.17f;
            const float headLength = 0.32f;
            const float shaftStart = 0.62f;
            const float shaftLen = 0.36f;
            const float shaftEnd = shaftStart + shaftLen;
            const float shaftCenter = (shaftStart + shaftEnd) * 0.5f;
            const float headBase = shaftEnd;
            const float headTip = headBase + headLength;

            var part = new PartMesh(Vector3.zero);
            var origin = normal * arrowZ;
            part.Box(origin + t * shaftCenter, new Vector3(shaftLen, 0.14f, 0.07f), arrowRot);

            var baseCenter = origin + t * headBase;
            var tip = origin + t * headTip;
            var c0 = baseCenter + normal * headRadius;
            var c1 = baseCenter - side * headRadius;
            var c2 = baseCenter - normal * headRadius;
            var c3 = baseCenter + side * headRadius;
            Vector3[] ring = { c0, c1, c2, c3 };
            for (int i = 0; i < 4; i++) {
                var a = ring[i];
                var b = ring[(i + 1) & 3];
                var mid = (a + b) * 0.5f;
                var outward = (mid - baseCenter).normalized * headLength + t * headRadius;
                part.TriDoc(a, b, tip, outward);
            }
            part.QuadDoc(c0, c3, c2, c1, -t);

            return part.BuildMesh("preview-direction-arrow");
        }

        /// <summary>
        /// Local-space viewing-face direction arrow(s) for display previews (<c>clock</c>,
        /// <c>monitor</c>, <c>tv</c>): compact shaft + 4-sided pyramid head(s) standing proud of
        /// each viewing face (Unity <c>-z</c> and/or <c>+z</c>) and pointing outward along the
        /// viewing normal, matching the escalator/lift/metal-detector preview arrow style.
        /// </summary>
        public static Mesh BuildDisplayFaceDirectionArrowMesh(
            float centerX, float centerY, float minFaceZ, float maxFaceZ,
            bool frontNegZ, bool backPosZ, float scale = 1f) {
            if (!frontNegZ && !backPosZ) return null;
            float s = Mathf.Max(0.25f, scale);
            float gap = 0.06f * s;
            float shaftLen = 0.28f * s;
            float shaftWidth = 0.10f * s;
            float shaftDepth = 0.06f * s;
            float headLength = 0.26f * s;
            float headRadius = 0.14f * s;
            float shaftCenter = gap + shaftLen * 0.5f;
            float headBase = gap + shaftLen;
            float headTip = headBase + headLength;

            var normal = new Vector3(0f, 0f, 1f);
            var part = new PartMesh(Vector3.zero);
            for (int f = 0; f < 2; f++) {
                bool emit = f == 0 ? frontNegZ : backPosZ;
                if (!emit) continue;
                float dir = f == 0 ? -1f : 1f;
                var t = new Vector3(0f, dir, 0f);
                var side = Vector3.Cross(normal, t);
                var arrowRot = RotationFromBasis(t, side, normal);
                float faceDocY = f == 0 ? minFaceZ : maxFaceZ;
                var origin = new Vector3(centerX, faceDocY, centerY);

                part.Box(origin + t * shaftCenter, new Vector3(shaftLen, shaftWidth, shaftDepth), arrowRot);

                var baseCenter = origin + t * headBase;
                var tip = origin + t * headTip;
                var c0 = baseCenter + normal * headRadius;
                var c1 = baseCenter - side * headRadius;
                var c2 = baseCenter - normal * headRadius;
                var c3 = baseCenter + side * headRadius;
                Vector3[] ring = { c0, c1, c2, c3 };
                for (int i = 0; i < 4; i++) {
                    var a = ring[i];
                    var b = ring[(i + 1) & 3];
                    var mid = (a + b) * 0.5f;
                    var outward = (mid - baseCenter).normalized * headLength + t * headRadius;
                    part.TriDoc(a, b, tip, outward);
                }
                part.QuadDoc(c0, c3, c2, c1, -t);
            }

            return part.BuildMesh("preview-direction-arrow");
        }

        /// <summary>
        /// Lift-frame local-space door-direction arrow(s) (<c>LiftModel.ts</c>
        /// <c>buildLiftDoorDirectionArrows</c>): one shaft + 4-sided pyramid head just outside
        /// each open doorway (front <c>local -y</c>, back <c>local +y</c>), pointing outward.
        /// </summary>
        public static Mesh BuildLiftDoorDirectionArrowMesh(
            StationModuleRecord record, StationIndex index, bool preview, out Vector3 pivotDoc) {
            pivotDoc = Vector3.zero;
            if (record?.Facts == null || !string.Equals(record.Type, "lift", StringComparison.Ordinal)) return null;
            var request = VerticalModuleRequest.FromFacts(record.Facts);
            var config = ParseConfig(request.ConfigJson);
            var rises = ReadNumbers(config, "rises");
            int baseZ = request.FromZ;
            int topZ = request.ToZ;
            if (!request.HasEndpoints && topZ <= baseZ) {
                float span = 0f;
                for (int i = 0; i < rises.Count; i++) span += (float)rises[i];
                if (span <= 0f) span = LiftStep;
                baseZ = request.Z;
                topZ = request.Z + Mathf.RoundToInt(span);
            }
            if (topZ <= baseZ) return null;
            int fromZ = Mathf.Min(baseZ, topZ);
            int toZ = Mathf.Max(baseZ, topZ);
            float height = toZ - fromZ;
            int size = Math.Abs(config.Number("size", 2) - 3) < 1e-6 ||
                string.Equals(config.Text("size"), "large", StringComparison.Ordinal) ? 3 : 2;
            float k = size * 0.5f;
            pivotDoc = new Vector3(request.X + k, request.Y + k, fromZ + 1f - LiftFloorSink);

            var stops = LiftStops(fromZ, toZ, rises);
            var levels = LiftLevels(fromZ, rises);
            var doors = config.Object("doors");
            var attachedExit = StationExitSnapping.ExitForLift(index, record, preview: preview);
            int bayHeight = attachedExit == null ? 0 : StationExitSnapping.LiftBayHeight(record);
            StationExitLiftBay bay = default;
            bool hasExitBay = bayHeight > 0 && StationExitSnapping.TryLiftBay(attachedExit, record, out bay);

            var configured = new List<(int Level, bool Back)>(levels.Count * 2);
            for (int i = 0; i < levels.Count; i++) {
                int level = levels[i];
                float localZ = level - fromZ;
                int stopIndex = stops.IndexOf(level);
                float storyTop = stopIndex >= 0 && stopIndex + 1 < stops.Count ? (float)(stops[stopIndex + 1] - fromZ) : height;
                if (localZ + LiftDoorwayHeight > storyTop + 1e-6f) continue;
                for (int s = 0; s < 2; s++) {
                    bool back = s == 1;
                    if (!ServesSide(doors, level, back)) continue;
                    if (level == 0 && hasExitBay &&
                        StationExitSnapping.LiftDoorFaces(attachedExit, record, bay, back ? "back" : "front") == 0) {
                        continue;
                    }
                    configured.Add((level, back));
                }
            }
            if (configured.Count == 0) return null;

            var targets = configured;
            if (!(preview && levels.Count == 1) && index != null) {
                Func<int, int, int, bool> solid = (x, y, z) => StationFootprints.IsSolidAt(index, x, y, z);
                var served = new List<(int Level, bool Back)>(configured.Count);
                for (int i = 0; i < configured.Count; i++) {
                    var item = configured[i];
                    if (LandingFloor(solid, request.X, request.Y, size, request.Rotation, item.Level, item.Back)) {
                        served.Add(item);
                    }
                }
                if (served.Count > 0) targets = served;
            }

            const float headRadius = 0.22f;
            const float headLength = 0.42f;
            const float shaftLen = 0.52f;
            float shaftStart = k + 0.22f;
            float shaftEnd = shaftStart + shaftLen;
            float shaftCenter = (shaftStart + shaftEnd) * 0.5f;
            float headBase = shaftEnd;
            float headTip = headBase + headLength;
            var normal = new Vector3(0f, 0f, 1f);

            var part = new PartMesh(Vector3.zero);
            for (int ti = 0; ti < targets.Count; ti++) {
                var item = targets[ti];
                float dir = item.Back ? 1f : -1f;
                var t = new Vector3(0f, dir, 0f);
                var side = Vector3.Cross(normal, t);
                var arrowRot = RotationFromBasis(t, side, normal);
                float arrowZ = (item.Level - fromZ) + LiftFloorSink + 0.32f;
                var origin = normal * arrowZ;

                part.Box(origin + t * shaftCenter, new Vector3(shaftLen, 0.18f, 0.08f), arrowRot);

                var baseCenter = origin + t * headBase;
                var tip = origin + t * headTip;
                var c0 = baseCenter + normal * headRadius;
                var c1 = baseCenter - side * headRadius;
                var c2 = baseCenter - normal * headRadius;
                var c3 = baseCenter + side * headRadius;
                Vector3[] ring = { c0, c1, c2, c3 };
                for (int i = 0; i < 4; i++) {
                    var a = ring[i];
                    var b = ring[(i + 1) & 3];
                    var mid = (a + b) * 0.5f;
                    var outward = (mid - baseCenter).normalized * headLength + t * headRadius;
                    part.TriDoc(a, b, tip, outward);
                }
                part.QuadDoc(c0, c3, c2, c1, -t);
            }

            return part.BuildMesh("preview-direction-arrow");
        }

        static int PreviewPartOrder(Transform node) {
            // Deterministic interior-to-exterior draw order when flattening multi-part vertical
            // ghosts (especially lifts) into one transparent mesh, eliminating URP equal-bounds
            // transparent renderer sort ties and draw-order flips.
            string name = node != null ? (node.name ?? "") : "";
            string parentName = node != null && node.parent != null ? (node.parent.name ?? "") : "";
            if (name == "cabin-body") return 10;
            if (name == "cabin-glass") return 15;
            if (parentName.StartsWith("cabin-door", StringComparison.Ordinal)) return 20;
            if (name == "guides") return 30;
            if (name == "caps") return 40;
            if (name == "shaft") return 50;
            if (name == "portals") return 60;
            if (parentName.StartsWith("landing-doors", StringComparison.Ordinal)) return 70;
            if (name == "shaft-glass") return 80;
            if (name == "portal-glass") return 90;
            if (name.IndexOf("glass", StringComparison.OrdinalIgnoreCase) >= 0) return 85;
            return 50;
        }

        static bool TryFlattenPreviewMesh(GameObject root, string type, Material ghostMaterial, bool glazedBand, out Mesh combined) {
            combined = null;
            if (root == null || ghostMaterial == null) return false;
            var filters = root.GetComponentsInChildren<MeshFilter>(false);
            var entries = new List<(MeshFilter Filter, Mesh Mesh, int Rank, int Order)>(filters.Length);
            int totalVerts = 0;
            int totalIndices = 0;
            for (int i = 0; i < filters.Length; i++) {
                var filter = filters[i];
                if (filter == null || filter.sharedMesh == null || !filter.gameObject.activeInHierarchy) continue;
                var renderer = filter.GetComponent<MeshRenderer>();
                if (renderer == null || !renderer.enabled) continue;
                var mesh = filter.sharedMesh;
                if (!mesh.isReadable) return false;
                int triCount = 0;
                for (int s = 0; s < mesh.subMeshCount; s++) {
                    if (mesh.GetTopology(s) == MeshTopology.Triangles) triCount += (int)mesh.GetIndexCount(s);
                }
                if (triCount == 0) continue;
                entries.Add((filter, mesh, PreviewPartOrder(filter.transform), i));
                totalVerts += mesh.vertexCount;
                totalIndices += triCount;
            }
            if (entries.Count == 0 || totalVerts == 0 || totalIndices == 0) return false;

            entries.Sort((a, b) => {
                int c = a.Rank.CompareTo(b.Rank);
                return c != 0 ? c : a.Order.CompareTo(b.Order);
            });

            var rootWorldToLocal = root.transform.worldToLocalMatrix;
            var vertices = new List<Vector3>(totalVerts);
            var normals = new List<Vector3>(totalVerts);
            var triangles = new List<int>(totalIndices);
            var glassTriangles = glazedBand ? new List<int>() : null;
            bool allNormalsValid = true;

            for (int e = 0; e < entries.Count; e++) {
                var entry = entries[e];
                var mesh = entry.Mesh;
                var mtx = rootWorldToLocal * entry.Filter.transform.localToWorldMatrix;
                var normalMtx = mtx.inverse.transpose;
                bool flipWinding = mtx.determinant < 0f;
                int baseVertex = vertices.Count;

                var srcVerts = mesh.vertices;
                var srcNorms = mesh.normals;
                bool hasNorms = srcNorms != null && srcNorms.Length == srcVerts.Length;
                if (!hasNorms) allNormalsValid = false;

                for (int v = 0; v < srcVerts.Length; v++) {
                    vertices.Add(mtx.MultiplyPoint3x4(srcVerts[v]));
                    if (hasNorms) {
                        var n = normalMtx.MultiplyVector(srcNorms[v]);
                        normals.Add(n.sqrMagnitude > 1e-12f ? n.normalized : Vector3.up);
                    } else {
                        normals.Add(Vector3.up);
                    }
                }

                bool glass = glazedBand && entry.Filter.name.StartsWith("balustrade-", StringComparison.Ordinal);
                var targetTriangles = glass ? glassTriangles : triangles;
                for (int s = 0; s < mesh.subMeshCount; s++) {
                    if (mesh.GetTopology(s) != MeshTopology.Triangles) continue;
                    var srcTris = mesh.GetTriangles(s);
                    if (!flipWinding) {
                        for (int t = 0; t < srcTris.Length; t++) targetTriangles.Add(baseVertex + srcTris[t]);
                    } else {
                        for (int t = 0; t + 2 < srcTris.Length; t += 3) {
                            targetTriangles.Add(baseVertex + srcTris[t]);
                            targetTriangles.Add(baseVertex + srcTris[t + 2]);
                            targetTriangles.Add(baseVertex + srcTris[t + 1]);
                        }
                    }
                }
            }

            combined = new Mesh {
                name = "ghost " + type + " combined",
                indexFormat = UnityEngine.Rendering.IndexFormat.UInt32,
            };
            combined.SetVertices(vertices);
            if (allNormalsValid) combined.SetNormals(normals);
            bool hasGlass = glassTriangles != null && glassTriangles.Count > 0;
            combined.subMeshCount = hasGlass ? 2 : 1;
            combined.SetTriangles(triangles, 0);
            if (hasGlass) combined.SetTriangles(glassTriangles, 1);
            if (!allNormalsValid) combined.RecalculateNormals();
            combined.RecalculateBounds();

            for (int i = root.transform.childCount - 1; i >= 0; i--) {
                var child = root.transform.GetChild(i);
                if (child != null) DestroyObject(child.gameObject);
            }
            var rootFilter = root.GetComponent<MeshFilter>();
            if (rootFilter == null) rootFilter = root.AddComponent<MeshFilter>();
            rootFilter.sharedMesh = combined;
            var rootRenderer = root.GetComponent<MeshRenderer>();
            if (rootRenderer == null) rootRenderer = root.AddComponent<MeshRenderer>();
            rootRenderer.sharedMaterials = hasGlass ? new[] { ghostMaterial, ghostMaterial } : new[] { ghostMaterial };
            if (hasGlass) {
                var colour = ghostMaterial.color;
                colour.a *= .38f;
                var glass = new MaterialPropertyBlock();
                glass.SetColor("_BaseColor", colour);
                glass.SetColor("_Color", colour);
                rootRenderer.SetPropertyBlock(glass, 1);
            }
            rootRenderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            rootRenderer.receiveShadows = false;
            return true;
        }

        static void MaterializeBandStepsForPreview(VerticalModuleView view, Material ghostMaterial) {
            if (view?.BandGroup == null || view.StepLocalPositions == null || view.BandTreadMesh == null) return;
            var combines = new List<CombineInstance>(view.StepLocalPositions.Length * 2);
            var rot = view.BandStepLocalRotation;
            var treadMesh = view.BandTreadMesh;
            var riserMesh = view.BandRiserMesh;
            for (int i = 0; i < view.StepLocalPositions.Length; i++) {
                if (!view.StepVisible[i]) continue;
                var pos = view.StepLocalPositions[i];
                var treadMtx = Matrix4x4.TRS(pos, rot, Vector3.one);
                for (int sub = 0; sub < treadMesh.subMeshCount; sub++) {
                    combines.Add(new CombineInstance { mesh = treadMesh, subMeshIndex = sub, transform = treadMtx });
                }
                float sy = view.StepRiserScales[i];
                if (riserMesh != null && sy > 1e-5f) {
                    var riserMtx = Matrix4x4.TRS(pos, rot, new Vector3(1f, sy, 1f));
                    for (int sub = 0; sub < riserMesh.subMeshCount; sub++) {
                        combines.Add(new CombineInstance { mesh = riserMesh, subMeshIndex = sub, transform = riserMtx });
                    }
                }
            }
            if (combines.Count == 0) return;
            var baked = new Mesh {
                name = "ghost escalator band",
                indexFormat = UnityEngine.Rendering.IndexFormat.UInt32,
            };
            baked.CombineMeshes(combines.ToArray(), true, true);
            baked.RecalculateBounds();
            view.Meshes.Add(baked);
            var filter = view.BandGroup.GetComponent<MeshFilter>();
            if (filter != null) filter.sharedMesh = baked;
            var renderer = view.BandGroup.GetComponent<MeshRenderer>();
            if (renderer != null) {
                renderer.sharedMaterials = new[] { ghostMaterial };
                renderer.enabled = true;
            }
        }

        /// <summary>Destroy an object in the mode that supports it: DestroyImmediate in the editor, Destroy in play mode.</summary>
        internal static void DestroyObject(UnityEngine.Object target) {
            if (!target) return;
            if (Application.isPlaying) UnityEngine.Object.Destroy(target);
            else UnityEngine.Object.DestroyImmediate(target);
        }

        /// <summary>Apply one state to every view; ids are matched inside each view.</summary>
        public static int Apply(IEnumerable<VerticalModuleView> views, ModuleMotionState state) {
            if (views == null) return 0;
            int applied = 0;
            foreach (var view in views) if (view != null && view.Apply(state)) applied++;
            return applied;
        }

        internal static Bounds MeasureBounds(Transform transform) {
            var bounds = new Bounds(transform.position, Vector3.zero);
            bool any = false;
            var renderers = transform.GetComponentsInChildren<Renderer>(true);
            for (int i = 0; i < renderers.Length; i++) {
                if (!renderers[i]) continue;
                if (!any) { bounds = renderers[i].bounds; any = true; } else bounds.Encapsulate(renderers[i].bounds);
            }
            return bounds;
        }

        internal static bool TryMeasureBounds(Transform transform, out Bounds bounds) {
            bounds = default;
            if (!transform) return false;
            var renderers = transform.GetComponentsInChildren<Renderer>(true);
            bool any = false;
            for (int i = 0; i < renderers.Length; i++) {
                if (!renderers[i]) continue;
                if (!any) { bounds = renderers[i].bounds; any = true; } else bounds.Encapsulate(renderers[i].bounds);
            }
            return any;
        }

        /* -------------------------------------------------------------- motion */

        /// <summary>Port of <c>escalatorStepHeight</c> (sim/escalators.ts).</summary>
        public static double StepHeight(double along, double inclineLength, double risePerM, double horizontalPerM) {
            double bend = Math.Min(StairTransitionLength / horizontalPerM, inclineLength / 4.0);
            double Bottom(double u) {
                if (u <= -bend) return 0;
                if (u < bend) return risePerM * (u + bend) * (u + bend) / (4.0 * bend);
                return risePerM * u;
            }
            return along <= inclineLength * .5 ? Bottom(along) : inclineLength * risePerM - Bottom(inclineLength - along);
        }

        /// <summary>
        /// Advance one escalator/walkway band and repose every step. The phase advances
        /// in the authored travel direction (<c>to − from</c>) at 0.5 m/s and wraps into
        /// <c>[0, chainLength)</c>; a step is hidden only while the comb covers it, so the
        /// visible span never shows a step teleporting from one landing to the other.
        ///
        /// Local step poses are written into compact arrays for GPU-instanced submission
        /// by <see cref="EscalatorStepInstancedDrawer"/>, and only lightweight anchor
        /// transforms (<c>tread-0</c> / <c>tread-last</c> in PlayMode, all <c>tread-i</c>
        /// anchors in EditMode) touch Unity's Transform API.
        /// </summary>
        internal static bool ApplyBand(VerticalModuleView view, ModuleMotionState state) {
            var band = view.Band;
            if (band == null) return true;
            double phase;
            if (!double.IsNaN(state.PhaseMeters) && !double.IsInfinity(state.PhaseMeters)) {
                phase = state.PhaseMeters;
            } else if (state.Running && state.DirectionSign != 0) {
                phase = band.TravelSign * state.DirectionSign * EscalatorSpeed * state.Seconds;
            } else {
                return true; // stopped or paused: hold the seated pose
            }
            phase = Wrap(phase, band.ChainLength);
            view.PhaseMeters = phase;
            if (view.Steps == null) return true;

            int count = view.Steps.Count;
            var localPositions = view.StepLocalPositions;
            var riserScales = view.StepRiserScales;
            var stepVisible = view.StepVisible;
            if (localPositions == null || localPositions.Length != count) {
                view.StepLocalPositions = localPositions = new Vector3[count];
                view.StepRiserScales = riserScales = new float[count];
                view.StepVisible = stepVisible = new bool[count];
            }

            var rotation = view.BandStepLocalRotation;
            double minVisible = -band.Flat + band.Pitch * .5;
            double maxVisible = band.InclineLength + band.Flat - band.Pitch * .5;
            float invStepRise = band.StepRise > 1e-6f ? 1f / band.StepRise : 0f;

            for (int i = 0; i < count; i++) {
                var step = view.Steps[i];
                double u = Wrap(step.Index * band.Pitch + phase, band.ChainLength);
                double along = u - band.Flat;
                double height = StepHeight(along, band.InclineLength, band.Climb.z, band.RunPerMetre);
                double next = StepHeight(along + band.Pitch, band.InclineLength, band.Climb.z, band.RunPerMetre);
                bool covered = along < minVisible || along > maxVisible;
                float riserHeight = (float)Math.Max(0.0, next - height);
                Vector3 position;
                if (band.PrefabFrame) {
                    // Prefab local x = horizontal run, local y = elevation; the source
                    // step position is (climb.xy * along, height + 0.015), so the
                    // elevation channel is `height` itself (it already includes the
                    // climb), never `climb.z * along` on top of it.
                    position = new Vector3((float)(along * band.RunPerMetre), (float)(height + .015), 0f);
                } else {
                    position = new Vector3(
                        (float)(band.Climb.x * along),
                        (float)(height + .015),
                        (float)(band.Climb.y * along));
                }

                localPositions[i] = position;
                bool visible = !covered;
                stepVisible[i] = visible;
                riserScales[i] = visible && riserHeight > 1e-5f ? riserHeight * invStepRise : 0f;

                var tread = step.Tread;
                if (tread != null) {
                    tread.localPosition = position;
                    tread.localRotation = rotation;
                    if (tread.gameObject.activeSelf != visible) tread.gameObject.SetActive(visible);
                }
            }
            view.LocalPoseVersion++;
            return true;
        }

        /// <summary>
        /// Apply a lift snapshot: the cabin floor is placed at
        /// <c>CabinFraction</c>/<c>CabinHeight</c> (or the endpoint/dwell cycle), and
        /// only the landing the car is aligned with opens — a through-floor's other
        /// landing stays shut while the car travels past it.
        /// </summary>
        internal static bool ApplyLift(VerticalModuleView view, ModuleMotionState state) {
            var lift = view.Lift;
            if (lift == null) return true;
            double cabinFloor = double.NaN;
            float door = float.NaN;
            if (!float.IsNaN(state.CabinFraction)) {
                float fraction = Mathf.Clamp01(state.CabinFraction);
                cabinFloor = lift.Stops[0] + 1 + fraction * lift.Height;
            } else if (!double.IsNaN(state.CabinHeight)) {
                cabinFloor = state.CabinHeight;
            } else if (state.Running) {
                var sample = SampleLiftCycle(lift.Stops, state.Seconds, true, state.DirectionSign);
                cabinFloor = sample.CabinCellZ + 1;
                door = sample.DoorFraction;
            }
            if (!float.IsNaN(state.DoorFraction)) door = Mathf.Clamp01(state.DoorFraction);
            if (!double.IsNaN(cabinFloor)) {
                view.CabinFloorZ = cabinFloor;
                if (lift.Cabin) {
                    var position = lift.Cabin.localPosition;
                    position.y = (float)(cabinFloor - lift.PivotZ);
                    lift.Cabin.localPosition = position;
                }
            }
            // The counterweight runs opposite the car, the ropes and sheave follow it and the
            // indicators track its floor and heading.
            if (lift.Anim != null) lift.Anim.Pose((float)(view.CabinFloorZ - lift.PivotZ));
            if (float.IsNaN(door)) return true;
            view.DoorFraction = door;
            int aligned = -1;
            bool openFront = false;
            bool openBack = false;
            for (int i = 0; i < lift.LevelRigs.Count; i++) {
                var level = lift.LevelRigs[i];
                bool isAligned = Math.Abs(view.CabinFloorZ - (level.LevelZ + 1)) < .011;
                if (isAligned) {
                    aligned = level.LevelZ;
                    openFront = level.Front != null && level.Front.Count > 0;
                    openBack = level.Back != null && level.Back.Count > 0;
                }
                float open = isAligned ? door : 0f;
                ApplyLeaves(level.Front, open);
                ApplyLeaves(level.Back, open);
            }
            view.AlignedStop = aligned;
            ApplyLeaves(lift.CabinFront, openFront ? door : 0f);
            ApplyLeaves(lift.CabinBack, openBack ? door : 0f);
            return true;
        }

        static void ApplyLeaves(List<LiftLeaf> leaves, float open) {
            if (leaves == null) return;
            for (int i = 0; i < leaves.Count; i++) {
                var leaf = leaves[i];
                if (!leaf.Transform) continue;
                var position = leaf.Transform.localPosition;
                position.x = leaf.ClosedX + leaf.Sign * leaf.Travel * open;
                leaf.Transform.localPosition = position;
            }
        }

        /* -------------------------------------------------------- lift cycle */

        /// <summary>One sampled pose of the documented lift endpoint/dwell cycle.</summary>
        public struct LiftCycleSample {
            public int StopIndex;
            /// <summary>The cabin's floor is this cell z + 1 (the stop's floor surface).</summary>
            public double CabinCellZ;
            public float DoorFraction;
            public string Phase;
        }

        /// <summary>
        /// The TypeScript lift choreography as a pure cycle: at a stop the doors open
        /// over 2 s, hold 6 s, close over 2 s, then the car travels
        /// <c>max(1.5, |Δz| / 1.5)</c> seconds with a smoothstep, and reverses at the
        /// shaft ends. This is the oracle the view test samples for dwell; packet C's
        /// session currently parks an uncalled car, so the host may keep passing
        /// <see cref="ModuleMotionState.CabinFraction"/> instead.
        /// </summary>
        public static LiftCycleSample SampleLiftCycle(IReadOnlyList<double> stops, double seconds, bool running, int directionSign) {
            var result = new LiftCycleSample { Phase = "idle", DoorFraction = 0f };
            if (stops == null || stops.Count == 0) return result;
            var ordered = new List<double>(stops);
            ordered.Sort();
            if (directionSign < 0) ordered.Reverse();
            int count = ordered.Count;
            result.StopIndex = 0;
            result.CabinCellZ = ordered[0];
            if (count == 1 || !running) { result.Phase = "idle"; return result; }
            // Ping-pong visit order: 0 → … → n-1 → … → 1 (then back to 0).
            var visits = new List<int>(2 * count - 2);
            for (int i = 0; i < count; i++) visits.Add(i);
            for (int i = count - 2; i >= 1; i--) visits.Add(i);
            double travelTotal = 0;
            for (int i = 0; i < visits.Count; i++) {
                int a = visits[i], b = visits[(i + 1) % visits.Count];
                travelTotal += Math.Max(1.5, Math.Abs(ordered[b] - ordered[a]) / LiftSpeed);
            }
            double holdTotal = visits.Count * (LiftDoorSeconds * 2 + LiftDwellSeconds);
            double cycle = travelTotal + holdTotal;
            if (cycle <= 1e-6) { result.Phase = "idle"; return result; }
            double t = Wrap(seconds, cycle);
            for (int i = 0; i < visits.Count; i++) {
                int here = visits[i];
                if (t < LiftDoorSeconds) {
                    result.StopIndex = here; result.CabinCellZ = ordered[here];
                    result.DoorFraction = (float)(t / LiftDoorSeconds); result.Phase = "opening";
                    return result;
                }
                t -= LiftDoorSeconds;
                if (t < LiftDwellSeconds) {
                    result.StopIndex = here; result.CabinCellZ = ordered[here];
                    result.DoorFraction = 1f; result.Phase = "dwell";
                    return result;
                }
                t -= LiftDwellSeconds;
                if (t < LiftDoorSeconds) {
                    result.StopIndex = here; result.CabinCellZ = ordered[here];
                    result.DoorFraction = (float)(1 - t / LiftDoorSeconds); result.Phase = "closing";
                    return result;
                }
                t -= LiftDoorSeconds;
                int next = visits[(i + 1) % visits.Count];
                double travel = Math.Max(1.5, Math.Abs(ordered[next] - ordered[here]) / LiftSpeed);
                if (t < travel) {
                    double k = t / travel;
                    double eased = k * k * (3 - 2 * k);
                    result.StopIndex = here;
                    result.CabinCellZ = ordered[here] + (ordered[next] - ordered[here]) * eased;
                    result.DoorFraction = 0f;
                    result.Phase = "travel";
                    return result;
                }
                t -= travel;
            }
            result.CabinCellZ = ordered[visits[0]];
            result.DoorFraction = 0f;
            result.Phase = "idle";
            return result;
        }

        /* --------------------------------------------------------- build: stairs */

        sealed class StairFlightSpec {
            public Vector3 From, To;          // document axes (cell corner + 0.5 / +1)
            public Vector2 Slide;             // stairFlightSlides
            public bool WallLeft, WallRight;
            public bool JoinLeft, JoinRight;
            public bool OpenLeft, OpenRight;
            public int Steps;
            public float Run, Rise, TreadWidth;
            public Vector3 Origin;            // document position of the flight group
            public float YawDegrees;
            public int Index;
            public bool OuterLower, OuterUpper;
            // Bit 0 is the lower landing, bit 1 is the upper landing.
            public int FenceLeft, FenceRight;
        }

        /// <summary>
        /// `StairBlockModel.build`  a 楼梯块 fills its one-cell footprint with **steps solid
        /// from the floor up**, each a full-width slab `rise / steps` high and `1 / steps` deep,
        /// ascending along the module's own local +x. Four treads fill a 1 m rise, two fill a
        /// 0.5 m one. The finish is the saved override, then the top finish of the block the
        /// stair stands on, then the documented default (`DEFAULT_MATERIAL`).
        ///
        /// Emit only the closed outer shell in Unity local axes (along +x, up +y, across ±z):
        /// exposed front risers (-x), top treads (+y), bottom (-y), both side cheeks (+z and -z),
        /// and the last step's back wall (+x), leaving no internal partitions and no hollow side.
        /// </summary>
        static bool BuildStairBlock(BuildContext context, VerticalModuleView view, Config config) {
            var request = context.Request;
            float rise = (float)config.Number("blockHeight", 1);
            if (rise <= 1e-4f) rise = 1f;
            // `rise === 0.5 ? 2 : 4`: the source's two authored block heights.
            int steps = Math.Abs(rise - .5f) < 1e-6f ? 2 : 4;
            float tread = 1f / steps;
            var pivot = new Vector3(request.X, request.Y, request.Z);
            view.PivotDocument = pivot;
            context.Root.localPosition = StationCoordinates.Point(pivot);
            context.Root.localRotation = Quaternion.identity;

            var frame = new GameObject("stair-block").transform;
            frame.SetParent(context.Root, false);
            frame.localPosition = StationCoordinates.Point(new Vector3(request.X + .5f, request.Y + .5f, request.Z + 1f)) -
                StationCoordinates.Point(pivot);
            frame.localRotation = ModulePlacement.Rotation(request.Rotation);

            var vertices = new List<Vector3>();
            var triangles = new List<int>();
            var uvs = new List<Vector2>();
            var ex = new Vector3(tread, 0f, 0f);
            var ez = new Vector3(0f, 0f, 1f);
            for (int i = 0; i < steps; i++) {
                float xOffset = i * tread;
                float prevHeight = i * rise / steps;
                float height = (i + 1) * rise / steps;
                float stepRise = height - prevHeight;
                float cx = -.5f + xOffset + tread * .5f;
                // Unity local axes under the module's turn: (along the run, up, across).
                var stepCentre = new Vector3(cx, height * .5f, 0f);
                var ey = new Vector3(0f, height, 0f);
                var riserCentre = new Vector3(cx, (prevHeight + height) * .5f, 0f);
                var riserY = new Vector3(0f, stepRise, 0f);
                var xOrigin = new Vector2(xOffset, 0f);

                // Exposed front riser (-x), top tread (+y), bottom (-y), and both side cheeks (+z, -z).
                BoxFaces.AppendFaceUv(vertices, triangles, uvs, riserCentre, -ex, ez, riserY, new Vector2(0f, prevHeight));
                BoxFaces.AppendFaceUv(vertices, triangles, uvs, stepCentre, ey, ex, ez, xOrigin);
                BoxFaces.AppendFaceUv(vertices, triangles, uvs, stepCentre, -ey, ex, ez, xOrigin);
                BoxFaces.AppendFaceUv(vertices, triangles, uvs, stepCentre, ez, ex, ey, xOrigin);
                BoxFaces.AppendFaceUv(vertices, triangles, uvs, stepCentre, -ez, ex, ey, xOrigin);
                if (i == steps - 1) {
                    BoxFaces.AppendFaceUv(vertices, triangles, uvs, stepCentre, ex, ez, ey);
                }
            }
            var mesh = new Mesh { name = "stair-block treads" };
            mesh.SetVertices(vertices);
            mesh.SetTriangles(triangles, 0);
            mesh.SetUVs(0, uvs);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            NewMeshObject("treads", frame, mesh, StairBlockMaterial(context, config));
            view.Meshes.Add(mesh);
            view.Register("treads", frame, false);

            context.LevelMin = request.Z;
            context.LevelMax = request.Z + (int)Math.Ceiling(rise);
            return true;
        }

        /// <summary>
        /// The finish a 楼梯块 wears: `cfg.finish`, then its supporting block's top finish, then
        /// the documented default. A host with no finish library falls back to the palette's
        /// platform concrete, which is the same family and is named in the reject reason.
        /// </summary>
        static Material StairBlockMaterial(BuildContext context, Config config) {
            var request = context.Request;
            string finish = config.Text("finish");
            if (finish.Length == 0 && request.CellFinish != null)
                finish = request.CellFinish(request.X, request.Y, request.Z) ?? "";
            if (finish.Length == 0) finish = StationFinishIds.DefaultMaterial;
            if (request.FinishFor != null) {
                var material = request.FinishFor(finish);
                if (material) return material;
            }
            return request.MaterialFor != null ? request.MaterialFor(PalettePlatform) : DefaultMaterial(PalettePlatform);
        }

        /// <summary>Port of <c>stairSurface</c> (<c>StairModel.ts</c>): saved <c>cfg.finish</c>,
        /// then the authored cell finish at <c>mod.from</c>, then <c>DEFAULT_MATERIAL</c>.</summary>
        static string StairFinishId(VerticalModuleRequest request, Config config) {
            string finish = config.Text("finish");
            if (finish.Length == 0 && request.CellFinish != null) {
                int fx = request.HasEndpoints ? request.FromX : request.X;
                int fy = request.HasEndpoints ? request.FromY : request.Y;
                int fz = request.HasEndpoints ? request.FromZ : request.Z;
                finish = request.CellFinish(fx, fy, fz) ?? "";
            }
            return finish.Length == 0 ? StationFinishIds.DefaultMaterial : finish;
        }

        static Material StairSurfaceMaterial(BuildContext context, string finish) {
            var request = context.Request;
            if (request.FinishFor != null) {
                var material = request.FinishFor(finish);
                if (material) return material;
            }
            return context.Material(PaletteLight);
        }

        static bool BuildStair(BuildContext context, VerticalModuleView view) {
            var request = context.Request;
            var config = ParseConfig(request.ConfigJson);
            // Plan 22 §3: a 楼梯块 is a **solid** one-cell stair and is built before any
            // endpoint is read (`StairBlockModel.build`). The saved `from`/`to` of a block only
            // describe its one-metre step, so letting them through the flight path drew thin
            // treads, stringers, glass panels and handrails inside the cube.
            if (config.Bool("block")) return BuildStairBlock(context, view, config);
            var flights = ReadFlights(config, request);
            if (flights.Count == 0) return false;
            bool block = config.Bool("block");
            string style = config.Text("style") ?? "";
            bool straight = style.Length == 0 || style.StartsWith("straight", StringComparison.Ordinal);
            float savedWidth = (float)config.Number("width", .68f);
            float treadWidth = StairTreadWidth(flights.Count, block, savedWidth);
            var slides = StairFlightSlides(flights, style, savedWidth, treadWidth);
            var mates = request.Neighbours != null && request.Facts != null
                ? StationRampOpenings.StairLaneMates(request.Neighbours, request.Facts)
                : null;
            var outerA = request.HasEndpoints ? new Vector3(request.FromX, request.FromY, request.FromZ) : flights[0].From;
            var outerB = request.HasEndpoints ? new Vector3(request.ToX, request.ToY, request.ToZ) : flights[flights.Count - 1].To;
            bool IsOuter(Vector3 p) =>
                (Mathf.Abs(p.x - outerA.x) < 1e-4f && Mathf.Abs(p.y - outerA.y) < 1e-4f && Mathf.Abs(p.z - outerA.z) < 1e-4f) ||
                (Mathf.Abs(p.x - outerB.x) < 1e-4f && Mathf.Abs(p.y - outerB.y) < 1e-4f && Mathf.Abs(p.z - outerB.z) < 1e-4f);

            float maxExitLift = 0f;
            var specs = new List<StairFlightSpec>(flights.Count);
            for (int i = 0; i < flights.Count; i++) {
                var flight = flights[i];
                var lowerRaw = flight.From.z <= flight.To.z ? flight.From : flight.To;
                var upperRaw = flight.From.z <= flight.To.z ? flight.To : flight.From;
                float liftFrom = (float)StationRampOpenings.ExitLandingHeight(request.Neighbours, flight.From.x, flight.From.y, flight.From.z);
                float liftTo = (float)StationRampOpenings.ExitLandingHeight(request.Neighbours, flight.To.x, flight.To.y, flight.To.z);
                maxExitLift = Mathf.Max(maxExitLift, Mathf.Max(liftFrom, liftTo));
                var liftedFrom = new Vector3(flight.From.x, flight.From.y, flight.From.z + liftFrom);
                var liftedTo = new Vector3(flight.To.x, flight.To.y, flight.To.z + liftTo);
                bool rawFromIsLower = liftedFrom.z <= liftedTo.z;
                var lower = rawFromIsLower ? liftedFrom : liftedTo;
                var upper = rawFromIsLower ? liftedTo : liftedFrom;
                var lowerUnlifted = rawFromIsLower ? flight.From : flight.To;
                var upperUnlifted = rawFromIsLower ? flight.To : flight.From;
                var delta = upper - lower;
                float run = new Vector2(delta.x, delta.y).magnitude;
                float rise = delta.z;
                if (run < 1e-3f || Math.Abs(rise) < 1e-3f) continue;
                var slide = i < slides.Count ? slides[i] : Vector2.zero;
                var walls = request.Solid != null ? StairWallSides(request.Solid, lowerRaw, upperRaw, treadWidth, slide) : default(Vector2Int);
                bool joinLeft = false, joinRight = false, openLeft = false, openRight = false;
                if (mates != null && mates.Count > 0) {
                    float ux = delta.x / run, uy = delta.y / run;
                    for (int m = 0; m < mates.Count; m++) {
                        var mate = mates[m];
                        float cross = mate.StepX * -uy + mate.StepY * ux;
                        if (cross > 1e-4f) {
                            joinLeft = true;
                            if (mate.SameFlight) openLeft = true;
                        } else if (cross < -1e-4f) {
                            joinRight = true;
                            if (mate.SameFlight) openRight = true;
                        }
                    }
                }
                specs.Add(new StairFlightSpec {
                    From = liftedFrom, To = liftedTo, Slide = slide,
                    WallLeft = request.Solid != null && walls.x != 0,
                    WallRight = request.Solid != null && walls.y != 0,
                    JoinLeft = joinLeft, JoinRight = joinRight,
                    OpenLeft = openLeft, OpenRight = openRight,
                    Run = run, Rise = rise, TreadWidth = treadWidth,
                    Origin = new Vector3(lower.x + .5f + slide.x, lower.y + .5f + slide.y, lower.z + 1f),
                    YawDegrees = Mathf.Atan2(delta.y, delta.x) * Mathf.Rad2Deg,
                    Index = i,
                    Steps = Mathf.Max(2, Mathf.RoundToInt(Mathf.Abs(rise) / StairRiseTarget)),
                    OuterLower = IsOuter(lowerUnlifted),
                    OuterUpper = IsOuter(upperUnlifted),
                });
            }
            if (specs.Count == 0) return false;
            string liftSide = config.Text("stairLift");
            int liftSign = liftSide == "left" ? 1 : liftSide == "right" ? -1 : 0;
            int bottomFlight = 0;
            for (int i = 1; i < specs.Count; i++) {
                if (specs[i].Origin.z < specs[bottomFlight].Origin.z) bottomFlight = i;
            }

            bool anyWall = false;
            for (int i = 0; i < specs.Count; i++) if (specs[i].WallLeft || specs[i].WallRight) anyWall = true;
            bool anyMate = mates != null && mates.Count > 0;
            bool anyExitLift = maxExitLift > 1e-4f;
            string finish = StairFinishId(request, config);
            bool hasCustomFinish = config.Text("finish").Length > 0 || finish != StationFinishIds.DefaultMaterial;
            var modulePivot = new Vector3(request.X, request.Y, request.Z);
            var fencePillars = FitStairFencePillars(context, flights, specs, treadWidth, modulePivot);

            // The promoted straight stair is an exact reference only when the authored
            // piece has the same one-flight run and needs no fitted landing or side details.
            bool prefabExact = request.Prefab != null && straight && specs.Count == 1 &&
                string.Equals(request.PrefabKey ?? "stair-straight", "stair-straight", StringComparison.Ordinal) &&
                Math.Abs(specs[0].Run - CanonicalStairRunCells) < 1e-3f &&
                Math.Abs(specs[0].Rise - CanonicalStairRise) < 1e-3f &&
                Math.Abs(specs[0].TreadWidth - CanonicalStairTreadWidth) < 1e-3f &&
                !anyWall && !anyMate && !anyExitLift && !hasCustomFinish && fencePillars == null;
            if (request.Prefab != null && !prefabExact) {
                if (anyWall) view.PrefabRejectReason = "wall-sides";
                else if (anyMate) view.PrefabRejectReason = "lane-mates";
                else if (anyExitLift) view.PrefabRejectReason = "exit-landing";
                else if (hasCustomFinish) view.PrefabRejectReason = "finish";
                else if (fencePillars != null) view.PrefabRejectReason = "fence-landing";
                else view.PrefabRejectReason = "dimensions";
            }

            Vector3 pivot;
            if (prefabExact) {
                // Reference origin = the module cell corner. The canonical flight starts
                // one cell centre into the module, so a turned stair places the corner
                // through the reversed quarter turn about that start.
                var first = specs[0];
                var lower = first.From.z <= first.To.z ? first.From : first.To;
                var start = new Vector3(lower.x + .5f, lower.y + .5f, lower.z + 1f);
                var turned = RotateClockwise(request.Rotation, .5f, .5f);
                pivot = new Vector3(start.x - turned.x, start.y - turned.y, start.z - 1f);
                context.Root.localPosition = StationCoordinates.Point(pivot);
                context.Root.localRotation = Quaternion.identity;
                var instance = UnityEngine.Object.Instantiate(request.Prefab, context.Root, false);
                instance.transform.localPosition = Vector3.zero;
                instance.transform.localRotation = Quaternion.Euler(0f, 90f * request.Rotation, 0f);
                var finishMaterial = request.FinishFor?.Invoke(finish);
                if (finishMaterial) {
                    foreach (var renderer in instance.GetComponentsInChildren<MeshRenderer>(true)) {
                        if (renderer.sharedMaterial?.name == "stairFinish") renderer.sharedMaterial = finishMaterial;
                    }
                }
                StationCommonMaterials.UpgradePrefabHierarchy(instance, request.Prefab.name);
                view.Root = context.Root;
                view.UsedPrefab = true;
                view.PrefabKey = request.PrefabKey ?? "stair-straight";
                // Older promoted prefabs need the finish and underside detail meshes supplied by the runtime.
                bool hasBakedFinish = Array.Exists(instance.GetComponentsInChildren<MeshFilter>(),
                    part => part.name == "stair-tile-joints");
                bool hasBakedUnderside = Array.Exists(instance.GetComponentsInChildren<MeshFilter>(),
                    part => part.name == "stair-soffit-seams");
                if (!hasBakedUnderside) {
                    var claddingMat = context.Material(PaletteRampCladding);
                    foreach (var renderer in instance.GetComponentsInChildren<MeshRenderer>(true)) {
                        string partName = renderer.gameObject.name;
                        if (partName == "stair-soffit" || partName == "stair-stringer" || partName == "stair-landing-frame") {
                            renderer.sharedMaterial = claddingMat;
                            var mf = renderer.GetComponent<MeshFilter>();
                            if (mf != null && mf.sharedMesh != null) {
                                var cloned = CloneMeshWithMetricPlanarUVs(mf.sharedMesh);
                                mf.sharedMesh = cloned;
                                view.Meshes.Add(cloned);
                            }
                        }
                    }
                }
                if (!hasBakedFinish || !hasBakedUnderside || liftSign != 0) {
                    var detailFrame = StairFlightFrame(context.Root, first, pivot, "stair-finish-detail");
                    if (!hasBakedFinish || liftSign != 0)
                        AddStairFlightDetails(context, view, detailFrame, first, liftSign, hasBakedFinish);
                    if (!hasBakedUnderside) {
                        float pInner = (float)StationRunGeometry.StairTreadTrim(first.Run);
                        float pStairRun = first.Run - pInner * 2f;
                        if (pStairRun >= .2f && first.Rise >= 1e-3f) {
                            float pHalf = first.TreadWidth * .5f;
                            float pTheta = Mathf.Atan2(first.Rise, pStairRun);
                            float pUnderside = first.Rise * .5f - StairBodyDrop;
                            AddStairFlightUndersideDetails(context, view, detailFrame, first, pStairRun,
                                pInner + pStairRun * .5f, -pHalf - .03f, pHalf + .03f, pUnderside, pTheta);
                        }
                    }
                }
                RegisterStairAnchors(view, specs, flights, pivot);
                context.LevelMin = Mathf.FloorToInt(Mathf.Min(flights[0].From.z, flights[0].To.z));
                context.LevelMax = Mathf.CeilToInt(Mathf.Max(flights[0].From.z, flights[0].To.z));
                return true;
            }

            var surfaceMaterial = StairSurfaceMaterial(context, finish);
            pivot = modulePivot;
            view.PivotDocument = pivot;
            context.Root.localPosition = StationCoordinates.Point(pivot);
            context.Root.localRotation = Quaternion.identity;
            for (int i = 0; i < specs.Count; i++)
                BuildStairFlight(context, view, specs[i], surfaceMaterial, pivot, i == bottomFlight ? liftSign : 0);
            BuildStairLandings(context, view, flights, slides, style, savedWidth, treadWidth, surfaceMaterial, request, pivot);
            if (fencePillars != null) {
                view.Meshes.Add(fencePillars.Build(context.Root, context.Material(PaletteSteel), "fence-pillar"));
                view.Register("fence-pillar", context.Root.Find("fence-pillar"), false);
            }
            RegisterStairAnchors(view, specs, flights, pivot);
            view.RunLength = specs[0].Run;
            context.LevelMin = int.MaxValue; context.LevelMax = int.MinValue;
            for (int i = 0; i < flights.Count; i++) {
                context.LevelMin = Mathf.Min(context.LevelMin, Mathf.FloorToInt(Mathf.Min(flights[i].From.z, flights[i].To.z)));
                context.LevelMax = Mathf.Max(context.LevelMax, Mathf.CeilToInt(Mathf.Max(flights[i].From.z, flights[i].To.z)));
            }
            return true;
        }

        static void AppendFittedBeam(PartMesh target, float inner, float stairRun, float midX, float yCenter,
            float width, float zCenter, float thickness, float theta) {
            float cosT = Mathf.Cos(theta), sinT = Mathf.Sin(theta), tanT = Mathf.Tan(theta);
            float slopeLen = Mathf.Sqrt(stairRun * stairRun + (stairRun * tanT) * (stairRun * tanT));
            float halfLen = (slopeLen - thickness * tanT) * .5f;
            float halfT = thickness * .5f;
            var lb = new Vector2(midX - halfLen * cosT + halfT * sinT, zCenter - halfLen * sinT - halfT * cosT);
            var ub = new Vector2(midX + halfLen * cosT + halfT * sinT, zCenter + halfLen * sinT - halfT * cosT);
            var ut = new Vector2(midX + halfLen * cosT - halfT * sinT, zCenter + halfLen * sinT + halfT * cosT);
            var lt = new Vector2(midX - halfLen * cosT - halfT * sinT, zCenter - halfLen * sinT + halfT * cosT);
            lb = new Vector2(inner, lb.y + (inner - lb.x) * tanT);
            lt = new Vector2(inner, lt.y + (inner - lt.x) * tanT);
            float endX = inner + stairRun;
            ub = new Vector2(endX, ub.y + (endX - ub.x) * tanT);
            ut = new Vector2(endX, ut.y + (endX - ut.x) * tanT);
            target.ExtrudePolygonDoc(new[] { lb, ub, ut, lt },
                new Vector3(0f, yCenter - width * .5f, 0f),
                new Vector3(1f, 0f, 0f), new Vector3(0f, 0f, 1f), new Vector3(0f, 1f, 0f), width);
        }

        static Transform StairFlightFrame(Transform root, StairFlightSpec spec, Vector3 pivot, string name) {
            var frame = new GameObject(name).transform;
            frame.SetParent(root, false);
            frame.localPosition = StationCoordinates.Point(spec.Origin) - StationCoordinates.Point(pivot);
            frame.localRotation = Quaternion.Euler(0f, -spec.YawDegrees, 0f);
            return frame;
        }

        static void BuildStairFlight(BuildContext context, VerticalModuleView view, StairFlightSpec spec,
            Material surfaceMaterial, Vector3 pivot, int liftSign) {
            var frame = StairFlightFrame(context.Root, spec, pivot, "flight-" + spec.Index);
            view.Register("flight-" + spec.Index, frame, false);

            float half = spec.TreadWidth * .5f;
            float yLo = spec.JoinRight ? -.5f : -half;
            float yHi = spec.JoinLeft ? .5f : half;
            float yMid = (yLo + yHi) * .5f;
            float yWide = yHi - yLo;
            float inner = (float)StationRunGeometry.StairTreadTrim(spec.Run);
            float stairRun = spec.Run - inner * 2f;
            var treads = new PartMesh(Vector3.zero);
            if (stairRun < .2f || spec.Rise < 1e-3f) {
                float span = Mathf.Max(spec.Run, .5f);
                treads.Box(new Vector3(span * .5f, yMid, -StairTreadThickness * .5f),
                    new Vector3(span, yWide, StairTreadThickness), Quaternion.identity);
                view.Meshes.Add(treads.Build(frame, surfaceMaterial, "treads"));
                view.Register("treads-" + spec.Index, frame, false);
                return;
            }
            float steps = spec.Steps;
            float stepRise = spec.Rise / steps;
            float going = stairRun / steps;
            float theta = Mathf.Atan2(spec.Rise, stairRun);
            float underside = spec.Rise * .5f - StairBodyDrop;

            var risers = new PartMesh(Vector3.zero);
            var stringers = new PartMesh(Vector3.zero);
            var soffit = new PartMesh(Vector3.zero);
            var handrails = new PartMesh(Vector3.zero);
            var posts = new PartMesh(Vector3.zero);
            // Each side is a separate plane for the station glass reflection pass.
            var leftGlass = new PartMesh(Vector3.zero);
            var rightGlass = new PartMesh(Vector3.zero);

            for (int i = 0; i < spec.Steps; i++) {
                treads.Box(new Vector3(inner + i * going + going * .5f, yMid, (i + 1) * stepRise - StairTreadThickness * .5f),
                    new Vector3(going + .002f, yWide, StairTreadThickness), Quaternion.identity);
                risers.Box(new Vector3(inner + i * going, yMid, i * stepRise + stepRise * .5f),
                    new Vector3(.05f, yWide, stepRise), Quaternion.identity);
            }
            float midX = inner + stairRun * .5f;
            float stringerZ = underside + StairStringerThickness / (2f * Mathf.Cos(theta));
            for (int side = 0; side < 2; side++) {
                float sign = side == 0 ? 1f : -1f;
                bool open = sign > 0 ? spec.OpenLeft : spec.OpenRight;
                if (open) continue;
                bool walled = sign > 0 ? spec.WallLeft : spec.WallRight;
                string railName = (sign > 0 ? "handrail-left-" : "handrail-right-") + spec.Index;
                // The stringer keeps every non-open side, a walled one included, and meets vertical planes at both ends.
                AppendFittedBeam(stringers, inner, stairRun, midX, sign * (half + .05f), .11f,
                    stringerZ, StairStringerThickness, theta);
                if (walled) {
                    bool acrossX = Mathf.Abs(spec.From.x - spec.To.x) < 1e-6f;
                    float yaw = spec.YawDegrees * Mathf.Deg2Rad;
                    float centre = acrossX ? spec.Origin.x : spec.Origin.y;
                    float outward = sign * (acrossX ? -Mathf.Sign(Mathf.Sin(yaw)) : Mathf.Sign(Mathf.Cos(yaw)));
                    float wall = outward > 0 ? Mathf.Floor(centre + half - .5f) + 1f : Mathf.Ceil(centre - half - .5f);
                    AddStairWallRail(context, view, frame, new Vector3(inner, 0f, 0f),
                        0f, stairRun, spec.Rise, sign * Mathf.Abs(wall - centre), sign);
                    view.Register((sign > 0 ? "wall-handrail-left-" : "wall-handrail-right-") + spec.Index, frame, false);
                    continue;
                }
                float railY = sign * (half + .07f);
                var glass = side == 0 ? leftGlass : rightGlass;
                StairTube(handrails, new Vector3(inner, railY, StairRailHeight),
                    new Vector3(inner + stairRun, railY, spec.Rise + StairRailHeight), StairRailRadius, 16);
                view.Register(railName, NewAnchor(context.Root, railName,
                    spec.Origin + RotateDoc(spec.YawDegrees, new Vector3(midX, railY, spec.Rise * .5f + StairRailHeight)), Quaternion.identity), false);
                for (int i = 0; i <= 2; i++) {
                    float u = inner + (i / 2f) * stairRun;
                    posts.Box(new Vector3(u, railY, ((u - inner) / stairRun) * spec.Rise + .47f),
                        new Vector3(.05f, .05f, .94f), Quaternion.identity);
                }
                for (int pane = 0; pane < 2; pane++) {
                    float x0 = inner + pane * stairRun * .5f + .03f;
                    float x1 = inner + (pane + 1) * stairRun * .5f - .03f;
                    float z0 = (x0 - inner) / stairRun * spec.Rise;
                    float z1 = (x1 - inner) / stairRun * spec.Rise;
                    float paneTop = StairRailHeight - .06f;
                    glass.ExtrudePolygonDoc(new[] {
                        new Vector2(x0, z0 + .09f), new Vector2(x1, z1 + .09f),
                        new Vector2(x1, z1 + paneTop), new Vector2(x0, z0 + paneTop),
                    }, new Vector3(0f, railY - .0125f, 0f),
                        new Vector3(1f, 0f, 0f), new Vector3(0f, 0f, 1f), new Vector3(0f, 1f, 0f), .025f);
                }
            }
            float sLo = yLo - (spec.JoinRight ? 0f : .03f);
            float sHi = yHi + (spec.JoinLeft ? 0f : .03f);
            AppendFittedBeam(soffit, inner, stairRun, midX, (sLo + sHi) * .5f, sHi - sLo,
                underside + StairSoffitThickness / (2f * Mathf.Cos(theta)), StairSoffitThickness, theta);
            float capDepth = Mathf.Min(.05f, going * .5f);
            float capBottomZ0 = -StairBodyDrop + .002f;
            float capBottomZ1 = .001f;
            if (capBottomZ1 - capBottomZ0 > 1e-4f) {
                soffit.Box(new Vector3(inner + .001f + capDepth * .5f, (sLo + sHi) * .5f, (capBottomZ0 + capBottomZ1) * .5f),
                    new Vector3(capDepth, sHi - sLo, capBottomZ1 - capBottomZ0), Quaternion.identity);
            }
            float capTopZ0 = spec.Rise - StairBodyDrop + .002f;
            float capTopZ1 = spec.Rise - StairTreadThickness + .002f;
            if (capTopZ1 - capTopZ0 > 1e-4f) {
                soffit.Box(new Vector3(inner + stairRun - .001f - capDepth * .5f, (sLo + sHi) * .5f, (capTopZ0 + capTopZ1) * .5f),
                    new Vector3(capDepth, sHi - sLo, capTopZ1 - capTopZ0), Quaternion.identity);
            }

            // Outer handrails level off, wrap a quarter-turn elbow and drop into a newel post
            // at the landings the piece owns (the module's two authored endpoints), with curved glass infill.
            for (int side = 0; side < 2; side++) {
                float sign = side == 0 ? 1f : -1f;
                if ((sign > 0 ? spec.OpenLeft : spec.OpenRight) || (sign > 0 ? spec.WallLeft : spec.WallRight)) continue;
                float y = sign * (half + .07f);
                var glass = side == 0 ? leftGlass : rightGlass;
                for (int end = 0; end < 2; end++) {
                    int o = end == 0 ? -1 : 1;
                    if (o < 0 ? !spec.OuterLower : !spec.OuterUpper) continue;
                    float xEnd = o < 0 ? inner : inner + stairRun;
                    float floor = o < 0 ? 0f : spec.Rise;
                    float zEnd = floor + StairRailHeight;
                    int fenceEnds = sign > 0 ? spec.FenceLeft : spec.FenceRight;
                    if ((fenceEnds & (1 << end)) != 0) {
                        // The fence receiver post is centred on the landing cell. Seat the stair
                        // handrail into the cylindrical post and end the flat pane inside its clamps.
                        float lead = inner - StairFencePostRadius;
                        float start = xEnd - o * .02f;
                        float stop = xEnd + o * inner;
                        StairTube(handrails, new Vector3(start, y, zEnd), new Vector3(stop, y, zEnd), StairRailRadius, 24);
                        float glassStart = xEnd + o * .03f, glassEnd = xEnd + o * (lead - .004f);
                        glass.Box(new Vector3((glassStart + glassEnd) * .5f, y, floor + StairRailHeight * .5f + .015f),
                            new Vector3(Mathf.Abs(glassEnd - glassStart), .025f, StairRailHeight - .15f), Quaternion.identity);
                        continue;
                    }
                    StairTube(handrails, new Vector3(xEnd - o * .02f, y, zEnd),
                        new Vector3(xEnd + o * StairLead, y, zEnd), StairRailRadius, 24);
                    handrails.TorusArcDoc(new Vector3(xEnd + o * StairLead, y, zEnd - StairReturnRadius),
                        new Vector3(o, 0f, 0f), new Vector3(0f, 0f, 1f), new Vector3(0f, 1f, 0f),
                        StairReturnRadius, StairRailRadius, 0f, Mathf.PI * .5f, 20, 20);
                    float post = zEnd - StairReturnRadius - floor;
                    posts.Box(new Vector3(xEnd + o * (StairLead + StairReturnRadius), y, floor + post * .5f), new Vector3(.07f, .07f, post), Quaternion.identity);

                    float panelEnd = StairLead + StairReturnRadius - .04f;
                    var returnGlass = new List<Vector2>(12) {
                        new Vector2(xEnd + o * .03f, floor + .09f),
                        new Vector2(xEnd + o * panelEnd, floor + .09f),
                    };
                    for (int k = 8; k >= 0; k--) {
                        float u = StairLead + (panelEnd - StairLead) * (k / 8f);
                        float du = u - StairLead;
                        float h = StairRailHeight - StairReturnRadius
                            + Mathf.Sqrt(Mathf.Max(0f, StairReturnRadius * StairReturnRadius - du * du)) - .06f;
                        returnGlass.Add(new Vector2(xEnd + o * u, floor + h));
                    }
                    returnGlass.Add(new Vector2(xEnd + o * .03f, floor + StairRailHeight - .06f));
                    glass.ExtrudePolygonDoc(returnGlass, new Vector3(0f, y - .0125f, 0f),
                        new Vector3(1f, 0f, 0f), new Vector3(0f, 0f, 1f), new Vector3(0f, 1f, 0f), .025f);
                }
            }
            int paletteSteel = PaletteSteel, paletteCladding = PaletteRampCladding;
            if (treads.VertexCount > 0) view.Meshes.Add(treads.Build(frame, surfaceMaterial, "treads"));
            if (risers.VertexCount > 0) view.Meshes.Add(risers.Build(frame, surfaceMaterial, "risers"));
            if (stringers.VertexCount > 0) view.Meshes.Add(stringers.Build(frame, context.Material(paletteCladding), "stringers"));
            if (soffit.VertexCount > 0) view.Meshes.Add(soffit.Build(frame, context.Material(paletteCladding), "soffit"));
            if (handrails.VertexCount > 0) view.Meshes.Add(handrails.Build(frame, context.Material(paletteSteel), "handrails"));
            if (posts.VertexCount > 0) view.Meshes.Add(posts.Build(frame, context.Material(paletteSteel), "posts"));
            if (leftGlass.VertexCount > 0) view.Meshes.Add(leftGlass.Build(frame, context.Material(PaletteGlass), "stair-glass-left"));
            if (rightGlass.VertexCount > 0) view.Meshes.Add(rightGlass.Build(frame, context.Material(PaletteGlass), "stair-glass-right"));
            AddStairFlightDetails(context, view, frame, spec, liftSign);
            AddStairFlightUndersideDetails(context, view, frame, spec, stairRun, midX, sLo, sHi, underside, theta);
            view.Register("treads-" + spec.Index, frame, false);
            // The middle tread is the traversal plane anchor packet C can snap to.
            if (spec.Steps > 0) {
                int middle = spec.Steps / 2;
                float u = inner + middle * going + going * .5f;
                var point = spec.Origin + RotateDoc(spec.YawDegrees, new Vector3(u, yMid, (middle + 1) * stepRise));
                view.Register("tread-sample-" + spec.Index, NewAnchor(context.Root, "tread-sample-" + spec.Index, point, Quaternion.identity), false);
            }
        }

        struct LandingRailSegment {
            public float Lo;
            public float Hi;
            public bool FlushLo;
            public bool FlushHi;
        }

        static bool HasFullLandingJoin(StationStairLandingJoins joins, string edge, int cx0, int cx1, int cy0, int cy1) {
            if (joins == null) return false;
            var spans = joins.Of(edge);
            if (spans.Count == 0) return false;
            int lo = (edge == "s" || edge == "n") ? cx0 : cy0;
            int hi = (edge == "s" || edge == "n") ? cx1 : cy1;
            for (int i = 0; i < spans.Count; i++) {
                if (spans[i].Lo <= lo && spans[i].Hi >= hi) return true;
            }
            return false;
        }

        static bool HasLandingJoinAt(StationStairLandingJoins joins, string edge, int coord) {
            if (joins == null) return false;
            var spans = joins.Of(edge);
            for (int i = 0; i < spans.Count; i++) {
                if (spans[i].Lo <= coord && coord <= spans[i].Hi) return true;
            }
            return false;
        }

        static void BuildStairLandings(BuildContext context, VerticalModuleView view, List<StairFlight> flights,
            List<Vector2> slides, string style, float savedWidth, float treadWidth, Material surfaceMaterial,
            VerticalModuleRequest request, Vector3 pivot) {
            List<StationStairFlight> runFlights = null;
            List<StationRunPoint> runSlides = null;
            if (request.Neighbours != null && request.Neighbours.Count > 0 && flights.Count >= 2) {
                runFlights = new List<StationStairFlight>(flights.Count);
                for (int k = 0; k < flights.Count; k++) {
                    runFlights.Add(new StationStairFlight(
                        new StationRunPoint(flights[k].From.x, flights[k].From.y, flights[k].From.z),
                        new StationRunPoint(flights[k].To.x, flights[k].To.y, flights[k].To.z)));
                }
                runSlides = new List<StationRunPoint>(slides.Count);
                for (int k = 0; k < slides.Count; k++) {
                    runSlides.Add(new StationRunPoint(slides[k].x, slides[k].y, 0.0));
                }
            }
            for (int i = 0; i + 1 < flights.Count; i++) {
                var a = flights[i].To;
                var shape = LandingShape(flights, slides, style, savedWidth, treadWidth, i);
                var joins = runFlights != null
                    ? StationRunGeometry.StairLandingJoins(request.Neighbours, request.ModuleId, request.Facts,
                        runFlights, runSlides, style, savedWidth, treadWidth, i)
                    : StationStairLandingJoins.Empty;
                int cx0 = Mathf.FloorToInt((float)(shape.x0 + 1e-6));
                int cx1 = Mathf.CeilToInt((float)(shape.x1 - 1e-6));
                int cy0 = Mathf.FloorToInt((float)(shape.y0 + 1e-6));
                int cy1 = Mathf.CeilToInt((float)(shape.y1 - 1e-6));
                float x0 = (float)shape.x0, x1 = (float)shape.x1;
                float y0 = (float)shape.y0, y1 = (float)shape.y1;
                bool fullW = HasFullLandingJoin(joins, "w", cx0, cx1, cy0, cy1);
                bool fullE = HasFullLandingJoin(joins, "e", cx0, cx1, cy0, cy1);
                bool fullS = HasFullLandingJoin(joins, "s", cx0, cx1, cy0, cy1);
                bool fullN = HasFullLandingJoin(joins, "n", cx0, cx1, cy0, cy1);
                float sx0 = fullW && x0 > cx0 ? cx0 : x0;
                float sx1 = fullE && x1 < cx1 ? cx1 : x1;
                float sy0 = fullS && y0 > cy0 ? cy0 : y0;
                float sy1 = fullN && y1 < cy1 ? cy1 : y1;

                float top = a.z + 1f;
                var center = new Vector3((x0 + x1) * .5f, (y0 + y1) * .5f, top);
                var mesh = new PartMesh(center);
                var surface = new PartMesh(center);
                var joints = new PartMesh(center);
                var landingSeams = new PartMesh(center);

                void AddSlab(float ax0, float ay0, float ax1, float ay1) {
                    float w = ax1 - ax0, d = ay1 - ay0;
                    if (w <= 1e-4f || d <= 1e-4f) return;
                    float mx = (ax0 + ax1) * .5f, my = (ay0 + ay1) * .5f;
                    surface.Box(new Vector3(mx, my, top - StairTreadThickness * .5f),
                        new Vector3(w, d, StairTreadThickness), Quaternion.identity);
                    mesh.Box(new Vector3(mx, my, top - StairTreadThickness - (StairLandingThickness - StairTreadThickness) * .5f),
                        new Vector3(w, d, StairLandingThickness - StairTreadThickness), Quaternion.identity);
                    AddLandingTileJoints(joints, ax0, ay0, ax1, ay1, top);
                    AddLandingUndersideDetails(landingSeams, ax0, ay0, ax1, ay1, top - StairLandingThickness);
                }

                AddSlab(sx0, sy0, sx1, sy1);
                if (!fullW && sx0 > cx0 + 1e-4f) {
                    var spans = joins.West;
                    for (int s = 0; s < spans.Count; s++)
                        AddSlab(cx0, Mathf.Max(sy0, spans[s].Lo), sx0, Mathf.Min(sy1, spans[s].Hi));
                }
                if (!fullE && sx1 < cx1 - 1e-4f) {
                    var spans = joins.East;
                    for (int s = 0; s < spans.Count; s++)
                        AddSlab(sx1, Mathf.Max(sy0, spans[s].Lo), cx1, Mathf.Min(sy1, spans[s].Hi));
                }
                if (!fullS && sy0 > cy0 + 1e-4f) {
                    var spans = joins.South;
                    for (int s = 0; s < spans.Count; s++) {
                        float px0 = spans[s].Lo <= cx0 && HasLandingJoinAt(joins, "w", cy0) ? cx0 : Mathf.Max(sx0, spans[s].Lo);
                        float px1 = spans[s].Hi >= cx1 && HasLandingJoinAt(joins, "e", cy0) ? cx1 : Mathf.Min(sx1, spans[s].Hi);
                        AddSlab(px0, cy0, px1, sy0);
                    }
                }
                if (!fullN && sy1 < cy1 - 1e-4f) {
                    var spans = joins.North;
                    for (int s = 0; s < spans.Count; s++) {
                        float px0 = spans[s].Lo <= cx0 && HasLandingJoinAt(joins, "w", cy1) ? cx0 : Mathf.Max(sx0, spans[s].Lo);
                        float px1 = spans[s].Hi >= cx1 && HasLandingJoinAt(joins, "e", cy1) ? cx1 : Mathf.Min(sx1, spans[s].Hi);
                        AddSlab(px0, sy1, px1, cy1);
                    }
                }

                var landing = new GameObject("landing-" + i).transform;
                landing.SetParent(context.Root, false);
                landing.localPosition = StationCoordinates.Point(center) - StationCoordinates.Point(pivot);
                landing.localRotation = Quaternion.identity;
                view.Register("landing-" + i, landing, false);
                view.Meshes.Add(surface.Build(landing, surfaceMaterial, "landing-surface"));
                view.Meshes.Add(mesh.Build(landing, context.Material(PaletteRampCladding), "landing-frame"));
                if (joints.VertexCount > 0) view.Meshes.Add(joints.Build(landing, context.Material(PaletteDark), "stair-landing-tile-joints"));
                if (landingSeams.VertexCount > 0) view.Meshes.Add(landingSeams.Build(landing, context.Material(PaletteDark), "stair-landing-soffit-seams"));
                var landingWalls = request.Solid != null ? LandingWalls(flights, i, shape, request.Solid) : default(StairLandingWalls);
                var slideIn = i < slides.Count ? slides[i] : Vector2.zero;
                var slideOut = i + 1 < slides.Count ? slides[i + 1] : Vector2.zero;
                BuildLandingRails(context, view, landing, center, x0, x1, y0, y1, cx0, cx1, cy0, cy1,
                    flights, i, landingWalls, joins, treadWidth, slideIn, slideOut);
                view.Register("turn-landing", NewAnchor(context.Root, "turn-landing", center, Quaternion.identity), false);
            }
        }

        static List<LandingRailSegment> SubtractLandingJoins(List<LandingRailSegment> segments, IReadOnlyList<StationStairLandingSpan> cuts) {
            if (cuts == null || cuts.Count == 0 || segments.Count == 0) return segments;
            var cur = segments;
            for (int c = 0; c < cuts.Count; c++) {
                float cutLo = cuts[c].Lo, cutHi = cuts[c].Hi;
                var next = new List<LandingRailSegment>(cur.Count + 1);
                for (int s = 0; s < cur.Count; s++) {
                    var seg = cur[s];
                    if (cutHi <= seg.Lo + 1e-4f || cutLo >= seg.Hi - 1e-4f) {
                        next.Add(seg);
                        continue;
                    }
                    if (cutLo - seg.Lo > .1f)
                        next.Add(new LandingRailSegment { Lo = seg.Lo, Hi = cutLo, FlushLo = seg.FlushLo, FlushHi = true });
                    if (seg.Hi - cutHi > .1f)
                        next.Add(new LandingRailSegment { Lo = cutHi, Hi = seg.Hi, FlushLo = true, FlushHi = seg.FlushHi });
                }
                cur = next;
            }
            return cur;
        }

        static void BuildLandingRails(BuildContext context, VerticalModuleView view, Transform landing, Vector3 center,
            float x0, float x1, float y0, float y1, int cx0, int cx1, int cy0, int cy1,
            List<StairFlight> flights, int index, StairLandingWalls walls, StationStairLandingJoins joins,
            float treadWidth, Vector2 slideIn, Vector2 slideOut) {
            var fin = flights[index];
            var fout = flights[index + 1];
            var attached = new HashSet<string>();
            AttachEdge(attached, fin.To, fin.From);
            AttachEdge(attached, fout.From, fout.To);
            var rail = new PartMesh(center);
            var steel = new PartMesh(center);
            float top = center.z;

            float RailLine(char axis, float edge) {
                float best = float.NaN;
                float bestDist = float.MaxValue;
                void Consider(StairFlight f, Vector2 s) {
                    float fFrom = axis == 'x' ? f.From.x : f.From.y;
                    float fTo = axis == 'x' ? f.To.x : f.To.y;
                    if (Mathf.Abs(fFrom - fTo) > 1e-6f) return;
                    float c = fFrom + .5f + (axis == 'x' ? s.x : s.y);
                    float c0 = c - treadWidth * .5f - .07f;
                    float c1 = c + treadWidth * .5f + .07f;
                    float d0 = Mathf.Abs(c0 - edge), d1 = Mathf.Abs(c1 - edge);
                    if (d0 < bestDist) { bestDist = d0; best = c0; }
                    if (d1 < bestDist) { bestDist = d1; best = c1; }
                }
                Consider(fin, slideIn);
                Consider(fout, slideOut);
                return !float.IsNaN(best) && bestDist < .22f ? best : edge;
            }

            float rx0 = RailLine('x', x0), rx1 = RailLine('x', x1);
            float ry0 = RailLine('y', y0), ry1 = RailLine('y', y1);

            void Rail(PartMesh glass, string edge, float start, float end, bool flushLo, bool flushHi) {
                bool horizontal = edge == "s" || edge == "n";
                float length = end - start;
                if (length <= .01f) return;
                float postLo = start + (flushLo ? .025f : .07f);
                float postHi = end - (flushHi ? .025f : .07f);
                float glassLo = start + (flushLo ? .05f : .1f);
                float glassHi = end - (flushHi ? .05f : .1f);
                float glassLen = Mathf.Max(.01f, glassHi - glassLo);
                float glassMid = (glassLo + glassHi) * .5f;
                if (horizontal) {
                    float y = edge == "s" ? ry0 : ry1;
                    StairTube(rail, new Vector3(start, y, top + StairRailHeight),
                        new Vector3(end, y, top + StairRailHeight), .03f, 16);
                    glass.Box(new Vector3(glassMid, y, top + StairRailHeight * .5f), new Vector3(glassLen, .025f, StairRailHeight - .16f), Quaternion.identity);
                    steel.Box(new Vector3(postLo, y, top + StairRailHeight * .5f), new Vector3(.05f, .05f, StairRailHeight), Quaternion.identity);
                    steel.Box(new Vector3(postHi, y, top + StairRailHeight * .5f), new Vector3(.05f, .05f, StairRailHeight), Quaternion.identity);
                } else {
                    float x = edge == "w" ? rx0 : rx1;
                    StairTube(rail, new Vector3(x, start, top + StairRailHeight),
                        new Vector3(x, end, top + StairRailHeight), .03f, 16);
                    glass.Box(new Vector3(x, glassMid, top + StairRailHeight * .5f), new Vector3(.025f, glassLen, StairRailHeight - .16f), Quaternion.identity);
                    steel.Box(new Vector3(x, postLo, top + StairRailHeight * .5f), new Vector3(.05f, .05f, StairRailHeight), Quaternion.identity);
                    steel.Box(new Vector3(x, postHi, top + StairRailHeight * .5f), new Vector3(.05f, .05f, StairRailHeight), Quaternion.identity);
                }
            }

            string[] edges = { "s", "n", "w", "e" };
            var incoming = fin.To - fin.From;
            var outgoing = fout.To - fout.From;
            bool forwardOffset = incoming.x * outgoing.x + incoming.y * outgoing.y > 0f;
            for (int i = 0; i < edges.Length; i++) {
                var edge = edges[i];
                var glass = new PartMesh(center);
                bool horizontal = edge == "s" || edge == "n";
                int seamCoord = edge == "s" ? cy0 : edge == "n" ? cy1 : edge == "w" ? cx0 : cx1;
                bool flushLo = horizontal ? HasLandingJoinAt(joins, "w", seamCoord) : HasLandingJoinAt(joins, "s", seamCoord);
                bool flushHi = horizontal ? HasLandingJoinAt(joins, "e", seamCoord) : HasLandingJoinAt(joins, "n", seamCoord);
                float extStart = horizontal ? (flushLo ? cx0 : rx0) : (flushLo ? cy0 : ry0);
                float extEnd = horizontal ? (flushHi ? cx1 : rx1) : (flushHi ? cy1 : ry1);
                var baseSegments = new List<LandingRailSegment>(2);
                if (!attached.Contains(edge)) {
                    baseSegments.Add(new LandingRailSegment { Lo = extStart, Hi = extEnd, FlushLo = flushLo, FlushHi = flushHi });
                } else if (forwardOffset) {
                    // Forward offset flights attach to opposite halves; rail the exposed remainder.
                    var a = fin.To;
                    string incomingEdge = Mathf.Abs(fin.From.x - a.x) >= Mathf.Abs(fin.From.y - a.y)
                        ? (fin.From.x > a.x ? "e" : "w")
                        : (fin.From.y > a.y ? "n" : "s");
                    var endPt = edge == incomingEdge ? fin.To : fout.From;
                    var slide = edge == incomingEdge ? slideIn : slideOut;
                    float centre = horizontal ? endPt.x + .5f + slide.x : endPt.y + .5f + slide.y;
                    float lo = horizontal ? x0 : y0;
                    float hi = horizontal ? x1 : y1;
                    float openLo = centre - treadWidth * .5f;
                    float openHi = centre + treadWidth * .5f;
                    if (openLo - lo > .1f)
                        baseSegments.Add(new LandingRailSegment { Lo = extStart, Hi = openLo - .07f, FlushLo = flushLo, FlushHi = false });
                    if (hi - openHi > .1f)
                        baseSegments.Add(new LandingRailSegment { Lo = openHi + .07f, Hi = extEnd, FlushLo = false, FlushHi = flushHi });
                }
                var finalSegments = SubtractLandingJoins(baseSegments, joins?.Of(edge));
                for (int s = 0; s < finalSegments.Count; s++) {
                    var seg = finalSegments[s];
                    if (WallOf(walls, edge)) {
                        if (seg.Hi - seg.Lo <= .15f) continue;
                        float wall = edge == "s" ? cy0 : edge == "n" ? cy1 : edge == "w" ? cx0 : cx1;
                        var start = horizontal ? new Vector3(seg.Lo, wall, top) : new Vector3(wall, seg.Lo, top);
                        float sign = edge == "n" || edge == "w" ? 1f : -1f;
                        AddStairWallRail(context, view, landing, start - center,
                            horizontal ? 0f : 90f, seg.Hi - seg.Lo, 0f, 0f, sign);
                    } else {
                        Rail(glass, edge, seg.Lo, seg.Hi, seg.FlushLo, seg.FlushHi);
                    }
                }
                if (glass.VertexCount > 0)
                    view.Meshes.Add(glass.Build(landing, context.Material(PaletteGlass), "landing-glass-" + edge));
            }
            if (rail.VertexCount > 0) view.Meshes.Add(rail.Build(landing, context.Material(PaletteSteel), "landing-rails"));
            if (steel.VertexCount > 0) view.Meshes.Add(steel.Build(landing, context.Material(PaletteSteel), "landing-posts"));
        }

        static void RegisterStairAnchors(VerticalModuleView view, List<StairFlightSpec> specs, List<StairFlight> flights, Vector3 pivot) {
            view.PivotDocument = pivot;
            view.Register("pivot", NewAnchor(view.Root, "pivot", pivot, Quaternion.identity), false);
            var first = specs[0].From;
            var last = specs[specs.Count - 1].To;
            var low = first.z <= last.z ? first : last;
            var high = first.z <= last.z ? last : first;
            view.Register("lower-landing", NewAnchor(view.Root, "lower-landing",
                new Vector3(low.x + .5f, low.y + .5f, low.z + 1f), Quaternion.identity), false);
            view.Register("upper-landing", NewAnchor(view.Root, "upper-landing",
                new Vector3(high.x + .5f, high.y + .5f, high.z + 1f), Quaternion.identity), false);
        }

        /* ------------------------------------------------------- build: band */

        const float RampJoinThickness = .05f;
        const float RampJoinDomeRadius = .065f;
        const float RampJoinDomeSpacing = 1.5f;
        const int BandNewelSegments = 36;
        const float BandLandingPlateLength = .30f;
        const float BandCombLength = .065f;
        const float BandCombMarkLength = .012f;
        const float BandPlateHeight = .026f;

        static Material BandSteel(BuildContext context) =>
            context.Request.FinishFor?.Invoke("wall.stainless") ?? context.Material(PaletteRampSteel);

        static bool BuildBand(BuildContext context, VerticalModuleView view) {
            var request = context.Request;
            var config = ParseConfig(request.ConfigJson);
            if (!request.HasEndpoints && !(request.ToX != 0 || request.ToY != 0 || request.ToZ != 0)) return false;
            var from = new Vector3Int(request.FromX, request.FromY, request.FromZ);
            var to = new Vector3Int(request.ToX, request.ToY, request.ToZ);
            bool escalator = request.Type == "escalator";
            float inclineDegrees = escalator ? (float)config.Number("incline", 30) : 0f;
            float widthBlocks = (float)config.Number("width", 1);
            var band = BandGeometry(from, to, inclineDegrees, widthBlocks, escalator, request.Neighbours);
            if (band == null) return false;
            view.Band = band;
            view.RunLength = band.ChainLength;
            view.StepPitch = band.Pitch;
            view.StepCount = band.Count;
            view.LoopSeconds = band.ChainLength / EscalatorSpeed;
            view.PivotDocument = band.Lower;
            view.EscalatorSpeed = EscalatorSpeed;

            bool prefabExact = request.Prefab != null && escalator &&
                string.Equals(request.PrefabKey ?? "escalator", "escalator", StringComparison.Ordinal) &&
                Math.Abs(band.AuthoredHorizontal - CanonicalEscalatorRunCells) < 1e-3f &&
                Math.Abs(band.AuthoredRise - CanonicalEscalatorRise) < 1e-3f &&
                Math.Abs(band.InclineDegrees - CanonicalEscalatorIncline) < 1e-3f &&
                Math.Abs(band.WidthBlocks - 1f) < 1e-3f &&
                band.ExitLift < 1e-4f;
            if (request.Prefab != null && !prefabExact)
                view.PrefabRejectReason = band.ExitLift >= 1e-4f ? "exit-landing" : "dimensions";

            context.Root.localPosition = StationCoordinates.Point(band.Lower);
            context.Root.localRotation = Quaternion.identity;
            GameObject prefabInstance = null;
            if (prefabExact) {
                prefabInstance = BuildBandPrefab(context, view, band, request);
            }
            BuildBandDimensioned(context, view, band, config.Text("style") == "steel", prefabInstance);
            SetupBandInstancedSteps(context, view, band, prefabInstance != null ? prefabInstance.transform : context.Root);
            if (escalator && request.Neighbours != null && request.Facts != null) {
                BuildRampJoins(context, view, band);
            }
            if (request.Neighbours != null) {
                BuildBandFencePillars(context, view, band, from, to, escalator, prefabInstance);
            }
            RegisterBandAnchors(context, view, band, from, to);
            context.LevelMin = Mathf.Min(from.z, to.z);
            context.LevelMax = Mathf.Max(from.z, to.z);
            // Seat the band at phase 0 so the piece is complete before the first state.
            ApplyBand(view, new ModuleMotionState {
                ModuleId = request.ModuleId, Seconds = 0, Running = true, DirectionSign = 1,
                CabinFraction = float.NaN, DoorFraction = float.NaN, PhaseMeters = 0, CabinHeight = double.NaN,
            });
            return true;
        }

        static GameObject BuildBandPrefab(BuildContext context, VerticalModuleView view, BandRig band, VerticalModuleRequest request) {
            var instance = UnityEngine.Object.Instantiate(request.Prefab, context.Root, false);
            var yaw = Quaternion.Euler(0f, band.PrefabYawDegrees, 0f);
            instance.transform.localPosition = Vector3.zero;
            instance.transform.localRotation = yaw;
            view.UsedPrefab = true;
            view.PrefabKey = request.PrefabKey ?? "escalator";
            StationCommonMaterials.UpgradePrefabHierarchy(instance, request.Prefab.name);
            // Keep the canonical prefab root for bounds/anchors while rendering
            // the metric-UV cladding truss, undercroft, and underside seams in
            // `BuildBandDimensioned` so canonical and dimensioned runs match.
            foreach (var renderer in instance.GetComponentsInChildren<MeshRenderer>(true)) {
                renderer.enabled = false;
                renderer.forceRenderingOff = true;
            }
            band.PrefabFrame = true;
            return instance;
        }

        static void BuildBandDimensioned(BuildContext context, VerticalModuleView view, BandRig band,
            bool steelBalustrade, GameObject prefabInstance) {
            var runFrame = new GameObject("run").transform;
            runFrame.SetParent(context.Root, false);
            runFrame.localPosition = Vector3.zero;
            runFrame.localRotation = Quaternion.identity;
            var basis = RunBasis(band);
            var runRotation = RotationFromBasis(basis.x, basis.y, basis.z);

            var truss = new PartMesh(band.Lower);
            var undercroft = new PartMesh(band.Lower);
            var trussSeams = new PartMesh(band.Lower);
            var undercroftSeams = new PartMesh(band.Lower);
            var skirt = new PartMesh(band.Lower);
            var skirtTrim = new PartMesh(band.Lower);
            var balustradeLeft = new PartMesh(band.Lower);
            var balustradeRight = new PartMesh(band.Lower);
            var handrail = new PartMesh(band.Lower);
            var railGuide = new PartMesh(band.Lower);
            var landingMarks = new PartMesh(band.Lower);
            var comb = new PartMesh(band.Lower);
            var gripPlate = new PartMesh(band.Lower);
            var deck = new PartMesh(band.Lower);
            var indicatorSteel = new PartMesh(band.Lower);
            var indicatorDark = new PartMesh(band.Lower);
            var indicatorGreen = new PartMesh(band.Lower);
            var indicatorRed = new PartMesh(band.Lower);

            float cosT = new Vector2(basis.x.x, basis.x.y).magnitude;
            float sinT = basis.x.z;
            float trussOffset = EscalatorFlatLength * cosT - EscalatorTrussDepth * .5f;
            truss.Box(band.Lower + runRotation * new Vector3(band.Length * .5f, 0f, -trussOffset),
                new Vector3(band.Length, band.BodyWidth, EscalatorTrussDepth), runRotation);

            // Port of `trussUndersideSeamsGeometry` (RampBandSurfaces.ts): subtle recessed
            // cladding panel seams aligned with the side-skirt panel joints.
            {
                float zBot = -trussOffset - EscalatorTrussDepth * .5f;
                float usableLen = Mathf.Max(.2f, band.Length - .16f);
                void TrussSeamBox(float dx, float dy, float dz, float x, float y, float z) =>
                    trussSeams.Box(band.Lower + runRotation * new Vector3(x, y, z), new Vector3(dx, dy, dz), runRotation);

                for (int s = -1; s <= 1; s += 2) {
                    TrussSeamBox(usableLen, .012f, .004f, band.Length * .5f, s * (band.BodyWidth * .5f - .022f), zBot - .002f);
                }
                if (band.BodyWidth >= 1.5f) {
                    TrussSeamBox(usableLen, .010f, .004f, band.Length * .5f, 0f, zBot - .002f);
                }
                int trussPanels = Mathf.Max(2, Mathf.CeilToInt(band.Length / 1.7f));
                for (int i = 1; i < trussPanels; i++) {
                    float x = (i * band.Length) / trussPanels;
                    TrussSeamBox(.010f, Mathf.Max(.06f, band.BodyWidth - .04f), .004f, x, 0f, zBot - .002f);
                }
            }

            var horizontal = new Vector3(band.Climb.x, band.Climb.y, 0f);
            if (horizontal.sqrMagnitude > 1e-9f) horizontal.Normalize();
            var docUp = new Vector3(0f, 0f, 1f);

            // Port of `undercroftSolid` & `undercroftSeamsGeometry` (EscalatorModel.ts / RampBandSurfaces.ts).
            if (sinT >= .05f && cosT >= .05f) {
                float slope = sinT / cosT;
                float flat = band.Length * cosT;
                float lidRise = band.Length * sinT - .5f;
                float foot = .5f / slope;
                float courseEnd = 1.5f / slope;
                float end = Mathf.Min(flat, lidRise <= 1f ? flat : .5f + Mathf.Ceil(courseEnd - .5f));
                float top = end * slope - .5f;
                if (top >= .05f && end >= foot + .05f) {
                    float insetWidth = band.BodyWidth - 2f * EscalatorSurfaceClearance;
                    undercroft.ExtrudePolygonDoc(new[] {
                        new Vector2(foot, -EscalatorBaseBury),
                        new Vector2(end, -EscalatorBaseBury),
                        new Vector2(end, top + EscalatorSurfaceClearance),
                        new Vector2(foot, EscalatorSurfaceClearance),
                    }, band.Lower - basis.y * (insetWidth * .5f), horizontal, docUp, basis.y, insetWidth);

                    float halfZ = insetWidth * .5f;
                    float spanX = end - foot;
                    if (spanX >= .15f && top >= .12f) {
                        var ucRot = RotationFromBasis(horizontal, basis.y, docUp);
                        void UcSeamBox(float dx, float dy, float dz, float ux, float uy, float uz) =>
                            undercroftSeams.Box(band.Lower + horizontal * ux + basis.y * uy + docUp * uz, new Vector3(dx, dy, dz), ucRot);

                        float revealZ = Mathf.Min(.09f, top * .30f);
                        const float sideProud = .003f;
                        UcSeamBox(.004f, insetWidth, .010f, end + .002f, 0f, revealZ);
                        float sideStart = Mathf.Min(end - .05f, foot + revealZ / slope + .04f);
                        float sideLen = end - sideStart;
                        if (sideLen > .08f) {
                            for (int s = -1; s <= 1; s += 2) {
                                UcSeamBox(sideLen, sideProud, .010f,
                                    sideStart + sideLen * .5f, s * (halfZ + sideProud * .5f), revealZ);
                            }
                        }

                        if (top >= .40f && insetWidth >= .46f) {
                            float panelH = Mathf.Min(.62f, top - revealZ - .14f);
                            float panelW = Mathf.Min(.58f, insetWidth - .18f);
                            if (panelH >= .22f && panelW >= .24f) {
                                float baseZ = revealZ + .06f;
                                float cz = baseZ + panelH * .5f;
                                const float line = .009f;
                                UcSeamBox(.004f, panelW, line, end + .002f, 0f, baseZ);
                                UcSeamBox(.004f, panelW, line, end + .002f, 0f, baseZ + panelH);
                                UcSeamBox(.004f, line, panelH, end + .002f, -panelW * .5f, cz);
                                UcSeamBox(.004f, line, panelH, end + .002f, panelW * .5f, cz);
                                if (insetWidth >= 1.5f) {
                                    UcSeamBox(.004f, line, panelH, end + .002f, 0f, cz);
                                }
                            }
                        }

                        for (int s = -1; s <= 1; s += 2) {
                            float ySurf = s * (halfZ + sideProud * .5f);
                            for (float x = end - .85f; x > foot + .35f; x -= .85f) {
                                float h = x * slope - .5f - .02f;
                                if (h <= revealZ + .08f) break;
                                float segH = h - revealZ;
                                UcSeamBox(.010f, sideProud, segH, x, ySurf, revealZ + segH * .5f);
                            }
                        }
                    }
                }
            }

            float skirtWidth = (band.BodyWidth - band.BandWidth) * .5f + .03f;
            bool wideDeck = skirtWidth > .25f;
            for (int side = -1; side <= 1; side += 2) {
                float skirtY = side * (band.BandWidth * .5f + skirtWidth * .5f);
                float railY = side * (band.RailWidth * .5f + .03f);
                var crown = BandSkirtCrown(band.Length);
                float skirtInset = Mathf.Min(EscalatorSurfaceClearance, band.Length * .1f);
                var skirtOutline = new List<Vector2>(crown.Length + 2) {
                    new Vector2(skirtInset, -.29f), new Vector2(band.Length - skirtInset, -.29f),
                };
                for (int i = crown.Length - 1; i >= 0; i--) {
                    float cx = i == 0 ? skirtInset : i == crown.Length - 1 ? band.Length - skirtInset : crown[i].x;
                    skirtOutline.Add(new Vector2(cx, crown[i].y));
                }
                skirt.ExtrudePolygonDoc(skirtOutline, band.Lower + basis.y * (skirtY - skirtWidth * .5f),
                    basis.x, basis.z, basis.y, skirtWidth);
                if (band.WideShell) {
                    int pStart = band.Length > .35f ? 1 : 0;
                    int pEnd = band.Length > .35f ? crown.Length - 2 : crown.Length - 1;
                    var plinthOutline = new List<Vector2>((pEnd - pStart + 1) * 2);
                    for (int i = pStart; i <= pEnd; i++) plinthOutline.Add(new Vector2(crown[i].x, crown[i].y - .004f));
                    for (int i = pEnd; i >= pStart; i--) plinthOutline.Add(new Vector2(crown[i].x, crown[i].y + .032f));
                    skirt.ExtrudePolygonDoc(plinthOutline, band.Lower + basis.y * (railY - .038f),
                        basis.x, basis.z, basis.y, .076f);
                }
                float shoeWidth = band.WideShell ? skirtWidth - .020f : .13f;
                float shoeY = band.WideShell ? side * (band.BandWidth * .5f + .015f + shoeWidth * .5f) : railY;
                for (int end = -1; end <= 1; end += 2) {
                    float seat = end < 0 ? 0f : band.Length;
                    var shoe = new[] {
                        new Vector2(seat + end * .29f, -.045f), new Vector2(seat - end * .20f, -.045f),
                        new Vector2(seat - end * .22f, .19f), new Vector2(seat - end * .12f, .155f),
                        new Vector2(seat + end * .24f, .075f), new Vector2(seat + end * .29f, .026f),
                    };
                    skirt.ExtrudePolygonDoc(shoe, band.Lower + basis.y * (shoeY - shoeWidth * .5f),
                        basis.x, basis.z, basis.y, shoeWidth);
                }
                void Trim(Vector3 offset, Vector3 size) =>
                    skirtTrim.Box(band.Lower + runRotation * offset, size, runRotation);
                float lipY = side * (skirtWidth * .5f + .001f);
                Trim(new Vector3(band.Length * .5f, skirtY - lipY, .09f), new Vector3(band.Length - .52f, .004f, .028f));
                Trim(new Vector3(band.Length * .5f, skirtY + lipY, -.18f), new Vector3(band.Length - .55f, .004f, .011f));
                float trussSide = skirtY + side * (skirtWidth * .5f - .029f);
                Trim(new Vector3(band.Length * .5f, trussSide, -trussOffset - .12f), new Vector3(band.Length - .65f, .004f, .012f));
                if (wideDeck && band.Length > .96f)
                    Trim(new Vector3(band.Length * .5f, skirtY + side * (skirtWidth * .5f - .025f), .271f), new Vector3(band.Length - .88f, .007f, .003f));
                float outerDeckStart = railY + side * .040f;
                float outerDeckEnd = skirtY + side * (skirtWidth * .5f - .004f);
                float outerDeckSpan = Mathf.Abs(outerDeckEnd - outerDeckStart);
                float outerDeckMid = (outerDeckStart + outerDeckEnd) * .5f;
                int panels = Mathf.CeilToInt(band.Length / 1.7f);
                for (int i = 1; i < panels; i++) {
                    float x = band.Length * i / panels;
                    Trim(new Vector3(x, skirtY + lipY, .014f), new Vector3(.007f, .004f, .43f));
                    Trim(new Vector3(x, trussSide, -trussOffset - .025f), new Vector3(.006f, .004f, .25f));
                    if (wideDeck && x > .45f && x < band.Length - .45f && outerDeckSpan > .04f)
                        Trim(new Vector3(x, outerDeckMid, .271f), new Vector3(.007f, outerDeckSpan, .003f));
                    if (steelBalustrade)
                        Trim(new Vector3(x, railY + side * .005f, .61f), new Vector3(.008f, .015f, .74f));
                }

                Vector3 railOrigin = band.Lower + basis.y * railY;
                var balustrade = side > 0 ? balustradeLeft : balustradeRight;
                AppendBalustrade(balustrade, band.Length, railOrigin, basis.x, basis.y, basis.z);
                handrail.AppendBandHandrail(band.Length, railOrigin, basis.x, basis.y, basis.z, guide: false);
                railGuide.AppendBandHandrail(band.Length, railOrigin, basis.x, basis.y, basis.z, guide: true);
            }

            // Upright newel indicator housings, bezels and direction symbols (`EscalatorIndicatorModel.ts`).
            var bezelOutline = new Vector2[20];
            for (int k = 0; k < bezelOutline.Length; k++) {
                float a = 2f * Mathf.PI * k / bezelOutline.Length;
                bezelOutline[k] = new Vector2(.052f * Mathf.Cos(a), .052f * Mathf.Sin(a));
            }
            var arrowOutline = new[] {
                new Vector2(-.011f, -.036f), new Vector2(.011f, -.036f), new Vector2(.011f, 0f),
                new Vector2(.033f, 0f), new Vector2(0f, .036f), new Vector2(-.033f, 0f), new Vector2(-.011f, 0f),
            };
            for (int endIdx = 0; endIdx < 2; endIdx++) {
                bool atLower = endIdx == 0;
                bool isEntry = atLower ? band.TravelSign >= 0f : band.TravelSign < 0f;
                Vector3 endBase = atLower ? band.Lower : band.Upper;
                Vector3 outward = atLower ? -horizontal : horizontal;
                Vector3 lightX = Vector3.Cross(docUp, outward).normalized;
                Quaternion lightRot = RotationFromBasis(lightX, docUp, outward);
                for (int side = 0; side < 2; side++) {
                    float sign = side == 0 ? -1f : 1f;
                    float railY = sign * (band.RailWidth * .5f + .03f);
                    Vector3 lightPos = endBase + basis.y * railY + basis.z * .5f + outward * .51f;
                    indicatorSteel.Box(lightPos, new Vector3(.15f, .19f, .07f), lightRot);
                    indicatorDark.ExtrudePolygonDoc(bezelOutline, lightPos + outward * .0325f, lightX, docUp, outward, .009f);
                    if (isEntry) {
                        indicatorGreen.ExtrudePolygonDoc(arrowOutline, lightPos + outward * .042f, lightX, docUp, outward, .002f);
                    } else {
                        indicatorRed.Box(lightPos + outward * .043f, new Vector3(.066f, .018f, .002f), lightRot);
                    }
                }
            }

            // Level comb plates and U-shaped landing decks (`EscalatorModel.ts` lines 309-340).
            var levelYaw = Quaternion.AngleAxis(band.YawDegrees, Vector3.forward);
            float gripLength = BandLandingPlateLength - BandCombLength - BandCombMarkLength;
            float halfW = band.WidthBlocks * .5f;
            float innerDeck = band.FlatLength - BandLandingPlateLength;
            var deckOutline = new[] {
                new Vector2(0f, -halfW),
                new Vector2(band.FlatLength, -halfW),
                new Vector2(band.FlatLength, halfW),
                new Vector2(0f, halfW),
                new Vector2(0f, band.BandWidth * .5f),
                new Vector2(innerDeck, band.BandWidth * .5f),
                new Vector2(innerDeck, -band.BandWidth * .5f),
                new Vector2(0f, -band.BandWidth * .5f),
            };
            for (int end = 0; end < 2; end++) {
                int dir = end == 0 ? -1 : 1;
                var endPoint = end == 0 ? band.Lower : band.Upper;
                Vector3 Centre(float distance) => endPoint + horizontal * (dir * distance) + docUp * BandPlateHeight;
                void Plate(PartMesh target, float distance, float length, float width, float relief, float pitch, Quaternion rotation) {
                    var centre = Centre(distance);
                    const float thickness = .034f;
                    float backing = relief + .0005f;
                    target.Box(centre - docUp * ((thickness + backing) * .5f),
                        new Vector3(length, width, thickness - backing), rotation);
                    AppendGroovedSurface(length, width, relief, (a, b, c, d) => target.QuadDoc(
                        centre + rotation * a, centre + rotation * b, centre + rotation * c, centre + rotation * d, docUp), pitch);
                }
                Plate(comb, innerDeck + BandCombLength * .5f, BandCombLength, band.BandWidth, .003f, .023f, levelYaw);
                Plate(gripPlate, band.FlatLength - gripLength * .5f, band.BandWidth, gripLength, .004f, .012f,
                    levelYaw * Quaternion.AngleAxis(90f, Vector3.forward));
                var markPoint = Centre(innerDeck + BandCombLength + BandCombMarkLength * .5f) - docUp * .003f;
                landingMarks.Box(markPoint, new Vector3(BandCombMarkLength, band.BandWidth, .007f), levelYaw);
                deck.ExtrudePolygonDoc(deckOutline,
                    endPoint + new Vector3(0f, 0f, EscalatorSurfaceClearance - .09f),
                    horizontal * dir, basis.y * dir, docUp, .09f);
            }

            var cladding = context.Material(PaletteRampCladding);
            view.Meshes.Add(truss.Build(runFrame, cladding, "truss"));
            if (undercroft.VertexCount > 0) view.Meshes.Add(undercroft.Build(runFrame, cladding, "undercroft"));
            var steel = BandSteel(context);
            if (trussSeams.VertexCount > 0) view.Meshes.Add(trussSeams.Build(runFrame, context.Material(PaletteDark), "truss-soffit-seams"));
            if (undercroftSeams.VertexCount > 0) view.Meshes.Add(undercroftSeams.Build(runFrame, context.Material(PaletteDark), "undercroft-seams"));
            var panel = steelBalustrade ? steel : context.Material(PaletteGlass);
            view.Meshes.Add(skirt.Build(runFrame, steel, "skirt"));
            view.Meshes.Add(skirtTrim.Build(runFrame, context.Material(PaletteDark), "side-skirt-trim"));
            view.Meshes.Add(balustradeLeft.Build(runFrame, panel, "balustrade-left"));
            view.Meshes.Add(balustradeRight.Build(runFrame, panel, "balustrade-right"));
            view.Meshes.Add(handrail.Build(runFrame, context.Material(PaletteRampRubber), "handrail"));
            view.Meshes.Add(railGuide.Build(runFrame, steel, "handrail-guide"));
            view.Meshes.Add(comb.Build(runFrame, steel, "comb-plate"));
            view.Meshes.Add(gripPlate.Build(runFrame, steel, "landing-grip-plate"));
            view.Meshes.Add(landingMarks.Build(runFrame, context.Material(PaletteWarm), "comb-marking"));
            if (deck.VertexCount > 0) view.Meshes.Add(deck.Build(runFrame, steel, "landing-deck"));
            if (indicatorSteel.VertexCount > 0) view.Meshes.Add(indicatorSteel.Build(runFrame, context.Material(PaletteSteel), "escalator-indicator"));
            if (indicatorDark.VertexCount > 0) view.Meshes.Add(indicatorDark.Build(runFrame, context.Material(PaletteDark), "escalator-indicator-bezel"));
            if (indicatorGreen.VertexCount > 0) view.Meshes.Add(indicatorGreen.Build(runFrame, context.Material(PaletteGreen), "entry-arrow"));
            if (indicatorRed.VertexCount > 0) view.Meshes.Add(indicatorRed.Build(runFrame, context.Material(PaletteRed), "stop-bar"));
            view.Register("truss", runFrame, false);
        }

        static void AppendBalustrade(PartMesh mesh, float length, Vector3 origin, Vector3 along, Vector3 across, Vector3 up) {
            const int arcSegments = BandNewelSegments;
            int count = Mathf.Max(1, Mathf.CeilToInt(length / 1.7f));
            for (int i = 0; i < count; i++) {
                float left = length * i / count + (i > 0 ? .005f : 0f);
                float right = length * (i + 1) / count - (i + 1 < count ? .005f : 0f);
                var outline = new List<Vector2> { new Vector2(left, 0f), new Vector2(right, 0f) };
                if (i == count - 1) {
                    for (int k = 1; k <= arcSegments; k++) {
                        float angle = Mathf.PI * (-.5f + k / (float)arcSegments);
                        outline.Add(new Vector2(length + .5f * Mathf.Cos(angle), .5f * (1f + Mathf.Sin(angle))));
                    }
                } else outline.Add(new Vector2(right, 1f));
                outline.Add(new Vector2(left, 1f));
                if (i == 0) {
                    for (int k = 1; k < arcSegments; k++) {
                        float angle = Mathf.PI * (.5f + k / (float)arcSegments);
                        outline.Add(new Vector2(.5f * Mathf.Cos(angle), .5f * (1f + Mathf.Sin(angle))));
                    }
                }
                mesh.ExtrudePolygonDoc(outline, origin - across * .012f, along, up, across, .024f);
            }
        }

        static void SetupBandInstancedSteps(BuildContext context, VerticalModuleView view, BandRig band, Transform bandParent) {
            Mesh treadMesh;
            Mesh riserMesh;
            Mesh proxyMesh;
            if (context.StepMeshPool != null) {
                treadMesh = context.StepMeshPool.GetOrCreateTread(band);
                riserMesh = context.StepMeshPool.GetOrCreateRiser(band);
                proxyMesh = context.StepMeshPool.GetOrCreateProxy();
            } else {
                treadMesh = BuildTreadMesh(band, detailed: !context.Request.Preview);
                riserMesh = BuildRiserMesh(band, detailed: !context.Request.Preview);
                proxyMesh = BuildBandProxyMesh();
                view.Meshes.Add(treadMesh);
                view.Meshes.Add(riserMesh);
                view.Meshes.Add(proxyMesh);
            }

            var steelMaterial = context.Material(PaletteRampTread);
            var warmMaterial = context.Material(PaletteWarm);
            if (steelMaterial != null && !steelMaterial.enableInstancing) steelMaterial.enableInstancing = true;
            if (warmMaterial != null && !warmMaterial.enableInstancing) warmMaterial.enableInstancing = true;
            var treadMaterials = new[] { steelMaterial, warmMaterial };

            var groupGo = new GameObject("band", typeof(MeshFilter), typeof(MeshRenderer));
            var group = groupGo.transform;
            group.SetParent(bandParent, false);
            var proxyFilter = groupGo.GetComponent<MeshFilter>();
            proxyFilter.sharedMesh = proxyMesh;
            var proxyRenderer = groupGo.GetComponent<MeshRenderer>();
            proxyRenderer.sharedMaterials = treadMaterials;
            proxyRenderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            proxyRenderer.receiveShadows = false;
            proxyRenderer.lightProbeUsage = UnityEngine.Rendering.LightProbeUsage.Off;
            proxyRenderer.reflectionProbeUsage = UnityEngine.Rendering.ReflectionProbeUsage.Off;
            view.Register("band", group, true);

            var stepRotation = band.PrefabFrame ? Quaternion.identity : Quaternion.Euler(0f, -band.YawDegrees, 0f);
            var stepRotationMatrix = Matrix4x4.Rotate(stepRotation);

            view.BandGroup = group;
            view.BandProxyRenderer = proxyRenderer;
            view.BandTreadMesh = treadMesh;
            view.BandTreadMaterials = treadMaterials;
            view.BandRiserMesh = riserMesh;
            view.BandRiserMaterial = steelMaterial;
            view.BandStepLocalRotation = stepRotation;
            view.BandStepLocalRotationMatrix = stepRotationMatrix;
            view.BandLocalBounds = ComputeBandLocalBounds(band, treadMesh, riserMesh, stepRotationMatrix);
            view.StepLocalPositions = new Vector3[band.Count];
            view.StepRiserScales = new float[band.Count];
            view.StepVisible = new bool[band.Count];
            view.WorldTreadMatrices = new Matrix4x4[band.Count];
            view.WorldRiserMatrices = new Matrix4x4[band.Count];
            view.WorldTreadCount = 0;
            view.WorldRiserCount = 0;
            view.LocalPoseVersion = 0;
            view.BuiltWorldPoseVersion = -1;
            view.HasCachedWorldTransform = false;

            // Zero per-step MeshRenderers / MeshFilters: all step geometry renders via
            // EscalatorStepInstancedDrawer. Keep lightweight anchor-only Transforms for
            // tread-0 / tread-last in PlayMode (and all tread-i anchors in EditMode for
            // deterministic unit-test inspection).
            bool createAllTreadAnchors = !Application.isPlaying;
            view.Steps = new List<BandStep>(band.Count);
            for (int i = 0; i < band.Count; i++) {
                Transform tread = null;
                if (createAllTreadAnchors || i == 0 || i == band.Count - 1) {
                    var anchor = new GameObject("tread-" + i);
                    tread = anchor.transform;
                    tread.SetParent(group, false);
                    if (i == 0) view.Register("tread-0", tread, true);
                    if (i == band.Count - 1) view.Register("tread-last", tread, true);
                }
                view.Steps.Add(new BandStep { Index = i, Tread = tread, Riser = null });
            }
        }

        static Mesh BuildBandProxyMesh() {
            var mesh = new Mesh { name = "escalator band proxy" };
            mesh.SetVertices(Array.Empty<Vector3>());
            mesh.SetTriangles(Array.Empty<int>(), 0, false);
            mesh.bounds = new Bounds(Vector3.zero, Vector3.zero);
            return mesh;
        }

        static Bounds ComputeBandLocalBounds(BandRig band, Mesh treadMesh, Mesh riserMesh, Matrix4x4 stepRotationMatrix) {
            var localTread = treadMesh != null ? TransformBounds(treadMesh.bounds, stepRotationMatrix) : new Bounds(Vector3.zero, Vector3.one * .5f);
            Bounds localStep = localTread;
            if (riserMesh != null) {
                var riserBounds = riserMesh.bounds;
                riserBounds.min = new Vector3(riserBounds.min.x, riserBounds.min.y * 1.1f, riserBounds.min.z);
                riserBounds.max = new Vector3(riserBounds.max.x, riserBounds.max.y * 1.1f, riserBounds.max.z);
                localStep.Encapsulate(TransformBounds(riserBounds, stepRotationMatrix));
            }
            double[] samples = { -band.Flat, 0.0, band.InclineLength, band.InclineLength + band.Flat };
            Bounds bounds = default;
            bool any = false;
            for (int i = 0; i < samples.Length; i++) {
                double along = samples[i];
                double height = StepHeight(along, band.InclineLength, band.Climb.z, band.RunPerMetre);
                Vector3 pos = band.PrefabFrame
                    ? new Vector3((float)(along * band.RunPerMetre), (float)(height + .015), 0f)
                    : new Vector3((float)(band.Climb.x * along), (float)(height + .015), (float)(band.Climb.y * along));
                var sampleBounds = new Bounds(pos + localStep.center, localStep.size);
                if (!any) { bounds = sampleBounds; any = true; }
                else bounds.Encapsulate(sampleBounds);
            }
            bounds.Expand(0.5f);
            return bounds;
        }

        internal static Bounds TransformBounds(in Bounds local, in Matrix4x4 matrix) {
            var center = matrix.MultiplyPoint3x4(local.center);
            var ext = local.extents;
            var axisX = matrix.MultiplyVector(new Vector3(ext.x, 0f, 0f));
            var axisY = matrix.MultiplyVector(new Vector3(0f, ext.y, 0f));
            var axisZ = matrix.MultiplyVector(new Vector3(0f, 0f, ext.z));
            var worldExt = new Vector3(
                Mathf.Abs(axisX.x) + Mathf.Abs(axisY.x) + Mathf.Abs(axisZ.x),
                Mathf.Abs(axisX.y) + Mathf.Abs(axisY.y) + Mathf.Abs(axisZ.y),
                Mathf.Abs(axisX.z) + Mathf.Abs(axisY.z) + Mathf.Abs(axisZ.z));
            return new Bounds(center, worldExt * 2f);
        }

        static void RegisterBandAnchors(BuildContext context, VerticalModuleView view, BandRig band, Vector3Int from, Vector3Int to) {
            view.Register("pivot", NewAnchor(context.Root, "pivot", band.Lower, Quaternion.identity), false);
            bool lowerFirst = from.z != to.z ? from.z < to.z : (from.x != to.x ? from.x < to.x : from.y < to.y);
            var lowCell = lowerFirst ? from : to;
            var highCell = lowerFirst ? to : from;
            float lenPlan = new Vector2(highCell.x - lowCell.x, highCell.y - lowCell.y).magnitude;
            float halfShift = lenPlan > 1e-6f ? (band.WidthBlocks - 1f) * .5f / lenPlan : 0f;
            float shiftX = (highCell.y - lowCell.y) * halfShift;
            float shiftY = -(highCell.x - lowCell.x) * halfShift;
            float liftLow = (float)StationRampOpenings.ExitLandingHeight(context.Request.Neighbours, lowCell.x, lowCell.y, lowCell.z);
            float liftHigh = (float)StationRampOpenings.ExitLandingHeight(context.Request.Neighbours, highCell.x, highCell.y, highCell.z);
            view.Register("lower-landing", NewAnchor(context.Root, "lower-landing",
                new Vector3(lowCell.x + .5f + shiftX, lowCell.y + .5f + shiftY, lowCell.z + 1f + liftLow), Quaternion.identity), false);
            view.Register("upper-landing", NewAnchor(context.Root, "upper-landing",
                new Vector3(highCell.x + .5f + shiftX, highCell.y + .5f + shiftY, highCell.z + 1f + liftHigh), Quaternion.identity), false);
            var horizontal = new Vector3(band.Climb.x, band.Climb.y, 0f);
            if (horizontal.sqrMagnitude > 1e-9f) horizontal.Normalize();
            var right = new Vector3(-horizontal.y, horizontal.x, 0f);
            var mid = band.Lower + band.Climb * (band.Length * .5f) + new Vector3(0f, 0f, 1f);
            view.Register("band-lower", NewAnchor(context.Root, "band-lower", band.Lower, Quaternion.identity), false);
            view.Register("band-upper", NewAnchor(context.Root, "band-upper", band.Upper, Quaternion.identity), false);
            view.Register("handrail-left", NewAnchor(context.Root, "handrail-left", mid + right * (band.RailWidth * .5f + .03f), Quaternion.identity), false);
            view.Register("handrail-right", NewAnchor(context.Root, "handrail-right", mid - right * (band.RailWidth * .5f + .03f), Quaternion.identity), false);
            float plate = band.FlatLength - BandLandingPlateLength + BandCombLength * .5f;
            view.Register("comb-lower", NewAnchor(context.Root, "comb-lower",
                band.Lower + horizontal * (-plate) + new Vector3(0f, 0f, BandPlateHeight), Quaternion.identity), false);
            view.Register("comb-upper", NewAnchor(context.Root, "comb-upper",
                band.Upper + horizontal * plate + new Vector3(0f, 0f, BandPlateHeight), Quaternion.identity), false);
        }

        /* ------------------------------------------------------- ramp joins */

        sealed class RampJoinRun {
            public ModuleFacts Mod;
            public Vector3 Lower, Upper, Axis, Across, Normal;
            public float Length, PlanHalf, RailHalf, Trim, RailHeight;
            public Func<int, bool> Blocked;
        }

        static RampJoinRun MakeJoinRun(IReadOnlyList<ModuleFacts> neighbours, ModuleFacts mod,
            StationRunPoint from, StationRunPoint to, float dx = 0f, float dy = 0f) {
            var low = from.Z <= to.Z ? from : to;
            var high = from.Z <= to.Z ? to : from;
            var lower = new Vector3((float)low.X + .5f + dx, (float)low.Y + .5f + dy,
                (float)(low.Z + 1.0 + StationRampOpenings.ExitLandingHeight(neighbours, low)));
            var upper = new Vector3((float)high.X + .5f + dx, (float)high.Y + .5f + dy,
                (float)(high.Z + 1.0 + StationRampOpenings.ExitLandingHeight(neighbours, high)));
            var axis = new Vector3(upper.x - lower.x, upper.y - lower.y, 0f);
            float length = axis.magnitude;
            if (length < .1f || high.Z <= low.Z || (Mathf.Abs(axis.x) > 1e-5f && Mathf.Abs(axis.y) > 1e-5f)) return null;
            axis /= length;
            var across = new Vector3(-axis.y, axis.x, 0f);
            var climb = (upper - lower).normalized;
            var normal = new Vector3(-axis.x * climb.z, -axis.y * climb.z, new Vector2(climb.x, climb.y).magnitude);
            if (mod.Type == "escalator") {
                return new RampJoinRun {
                    Mod = mod, Lower = lower, Upper = upper, Axis = axis, Across = across, Normal = normal,
                    Length = length, PlanHalf = StationRunGeometry.EscalatorWidth(mod) * .5f,
                    RailHalf = (float)StationRunGeometry.EscalatorBalustradeWidth(mod) * .5f + .03f,
                    Trim = 0f, RailHeight = 1f, Blocked = _ => false,
                };
            }
            if (mod.Type != "stair") return null;
            float width = (float)StationRunGeometry.StairTreadWidth(mod);
            return new RampJoinRun {
                Mod = mod, Lower = lower, Upper = upper, Axis = axis, Across = across, Normal = normal,
                Length = length, PlanHalf = Mathf.Max(.5f, width * .5f + StairRailProud),
                RailHalf = width * .5f + .07f, Trim = (float)StationRunGeometry.StairTreadTrim(length),
                RailHeight = StairRailHeight, Blocked = _ => false,
            };
        }

        static List<RampJoinRun> JoinRunsOf(BuildContext context, ModuleFacts mod) {
            var list = new List<RampJoinRun>(2);
            var neighbours = context.Request.Neighbours;
            if (mod.Type == "escalator") {
                StationRunGeometry.EscalatorRun(mod, out var fFrom, out var fTo);
                var r = MakeJoinRun(neighbours, mod, fFrom, fTo);
                if (r != null) list.Add(r);
                return list;
            }
            if (mod.Type != "stair" || mod.Config.Bool("block")) return list;
            var flights = StationRunGeometry.StairFlights(mod);
            var slides = StationRunGeometry.StairFlightSlides(mod, flights);
            float treadW = (float)StationRunGeometry.StairTreadWidth(mod);
            for (int i = 0; i < flights.Count; i++) {
                var f = flights[i];
                var slide = i < slides.Count ? slides[i] : default;
                var r = MakeJoinRun(neighbours, mod, f.From, f.To, (float)slide.X, (float)slide.Y);
                if (r == null) continue;
                var lowVec = f.From.Z <= f.To.Z
                    ? new Vector3((float)f.From.X, (float)f.From.Y, (float)f.From.Z)
                    : new Vector3((float)f.To.X, (float)f.To.Y, (float)f.To.Z);
                var highVec = f.From.Z <= f.To.Z
                    ? new Vector3((float)f.To.X, (float)f.To.Y, (float)f.To.Z)
                    : new Vector3((float)f.From.X, (float)f.From.Y, (float)f.From.Z);
                var slideVec = new Vector2((float)slide.X, (float)slide.Y);
                r.Blocked = checkSide => {
                    if (context.Request.Solid != null) {
                        var walls = StairWallSides(context.Request.Solid, lowVec, highVec, treadW, slideVec);
                        if (checkSide > 0 ? walls.x != 0 : walls.y != 0) return true;
                    }
                    var mates = StationRampOpenings.StairLaneMates(neighbours, mod);
                    for (int m = 0; m < mates.Count; m++) {
                        var mate = mates[m];
                        if (mate.SameFlight && Math.Sign(mate.StepX * r.Across.x + mate.StepY * r.Across.y) == checkSide) return true;
                    }
                    return false;
                };
                list.Add(r);
            }
            return list;
        }

        static (Vector3 a, Vector3 b) JoinRail(RampJoinRun r, int side) {
            var offset = r.Across * (side * r.RailHalf);
            if (r.Mod.Type == "escalator") {
                offset += r.Normal * r.RailHeight;
                return (r.Lower + offset, r.Upper + offset);
            }
            offset.z = r.RailHeight;
            return (r.Lower + offset + r.Axis * r.Trim, r.Upper + offset - r.Axis * r.Trim);
        }

        static Vector3 JoinRailAt((Vector3 a, Vector3 b) line, Vector3 axis, float u) {
            float a = Vector3.Dot(line.a, axis);
            float b = Vector3.Dot(line.b, axis);
            return Vector3.LerpUnclamped(line.a, line.b, (u - a) / (b - a));
        }

        static List<Vector3> PairedJoinReturn(RampJoinRun run, int side, int end) {
            float liftDelta = run.Upper.z - run.Lower.z - Math.Abs(run.Mod.To.Z - run.Mod.From.Z);
            StationRunGeometry.EscalatorInclineRun(run.Mod, out _, out _, out double inset,
                liftDelta * Math.Sign(run.Mod.To.Z - run.Mod.From.Z));
            var low = run.Lower + run.Axis * (float)inset;
            var high = run.Upper - run.Axis * (float)inset;
            var climb = (high - low).normalized;
            var radial = Vector3.Cross(climb, run.Across);
            var pivot = (end < 0 ? low : high) + run.Across * (side * (run.RailHalf + .041f)) + radial * .5f;
            float floor = (end < 0 ? low.z : high.z) + EscalatorSurfaceClearance;
            const float radius = .478f;
            var points = new List<Vector3>(BandNewelSegments + 1);
            for (int i = 0; i <= BandNewelSegments; i++) {
                float phi = Mathf.PI * i / BandNewelSegments;
                var point = pivot + radial * (radius * Mathf.Cos(phi)) + climb * (end * radius * Mathf.Sin(phi));
                if (point.z < floor && points.Count > 0) {
                    var previous = points[points.Count - 1];
                    points.Add(Vector3.Lerp(previous, point, (previous.z - floor) / (previous.z - point.z)));
                    return points;
                }
                points.Add(point);
            }
            var last = points[points.Count - 1];
            points.Add(new Vector3(last.x, last.y, floor));
            return points;
        }

        static bool JoinSpanBlocked(BuildContext context, RampJoinRun own, RampJoinRun other, int side, float start, float end) {
            float inner = Vector3.Dot(own.Lower, own.Across) + side * own.PlanHalf;
            float outer = Vector3.Dot(other.Lower, own.Across) - side * other.PlanHalf;
            float minAcross = Mathf.Min(inner, outer), maxAcross = Mathf.Max(inner, outer);
            bool IntersectsBox(float x0, float y0, float z0, float x1, float y1, float z1) {
                float aMin = float.MaxValue, aMax = float.MinValue;
                float cMin = float.MaxValue, cMax = float.MinValue;
                for (int k = 0; k < 4; k++) {
                    var corner = new Vector3((k & 1) == 0 ? x0 : x1, (k & 2) == 0 ? y0 : y1, 0f);
                    float al = Vector3.Dot(corner, own.Axis);
                    float ac = Vector3.Dot(corner, own.Across);
                    if (al < aMin) aMin = al; if (al > aMax) aMax = al;
                    if (ac < cMin) cMin = ac; if (ac > cMax) cMax = ac;
                }
                float lo = Mathf.Max(start, aMin), hi = Mathf.Min(end, aMax);
                if (hi <= lo + .001f || cMax <= minAcross + .001f || cMin >= maxAcross - .001f) return false;
                float ownOriginAlong = Vector3.Dot(own.Lower, own.Axis);
                float hLo = own.Lower.z + (lo - ownOriginAlong) / own.Length * (own.Upper.z - own.Lower.z);
                float hHi = own.Lower.z + (hi - ownOriginAlong) / own.Length * (own.Upper.z - own.Lower.z);
                return z1 > hLo + .001f && z0 < hHi + own.RailHeight - .001f;
            }

            var neighbours = context.Request.Neighbours;
            if (neighbours != null) {
                for (int i = 0; i < neighbours.Count; i++) {
                    var m = neighbours[i];
                    if (m == null || m.Id == own.Mod.Id || m.Id == other.Mod.Id) continue;
                    if (m.Type == "escalator" || m.Type == "walkway") {
                        if (!m.From.HasValue || !m.To.HasValue) continue;
                        StationRunGeometry.EscalatorRun(m, out var rf, out var rt);
                        float half = (float)StationRunOpeningsCorridorHalf(m);
                        float x0 = Mathf.Min((float)rf.X, (float)rt.X) + .5f - half, x1 = Mathf.Max((float)rf.X, (float)rt.X) + .5f + half;
                        float y0 = Mathf.Min((float)rf.Y, (float)rt.Y) + .5f - half, y1 = Mathf.Max((float)rf.Y, (float)rt.Y) + .5f + half;
                        float z0 = Mathf.Min((float)rf.Z, (float)rt.Z) + 1f, z1 = Mathf.Max((float)rf.Z, (float)rt.Z) + 3.2f;
                        if (IntersectsBox(x0, y0, z0, x1, y1, z1)) return true;
                    } else if (m.Type == "stair" && !m.Config.Bool("block")) {
                        var fls = StationRunGeometry.StairFlights(m);
                        var sls = StationRunGeometry.StairFlightSlides(m, fls);
                        float half = (float)StationRampOpenings.RampCorridorHalf(m);
                        for (int f = 0; f < fls.Count; f++) {
                            var fl = fls[f]; var sl = f < sls.Count ? sls[f] : default;
                            float x0 = Mathf.Min((float)fl.From.X, (float)fl.To.X) + .5f + (float)sl.X - half;
                            float x1 = Mathf.Max((float)fl.From.X, (float)fl.To.X) + .5f + (float)sl.X + half;
                            float y0 = Mathf.Min((float)fl.From.Y, (float)fl.To.Y) + .5f + (float)sl.Y - half;
                            float y1 = Mathf.Max((float)fl.From.Y, (float)fl.To.Y) + .5f + (float)sl.Y + half;
                            float z0 = Mathf.Min((float)fl.From.Z, (float)fl.To.Z) + 1f;
                            float z1 = Mathf.Max((float)fl.From.Z, (float)fl.To.Z) + 2.3f;
                            if (IntersectsBox(x0, y0, z0, x1, y1, z1)) return true;
                        }
                    } else if (m.Type == "lift" && m.From.HasValue && m.To.HasValue) {
                        int sz = StationRunGeometry.LiftSize(m);
                        float z0 = Mathf.Min(m.From.Z, m.To.Z) + 1f, z1 = Mathf.Max(m.From.Z, m.To.Z) + 3.5f;
                        if (IntersectsBox(m.X, m.Y, z0, m.X + sz, m.Y + sz, z1)) return true;
                    }
                }
            }

            if (context.Request.Solid != null) {
                Vector3 p0 = own.Lower + own.Across * minAcross - own.Across * Vector3.Dot(own.Lower, own.Across);
                Vector3 p1 = own.Upper + own.Across * maxAcross - own.Across * Vector3.Dot(own.Upper, own.Across);
                int xMin = Mathf.FloorToInt(Mathf.Min(p0.x, p1.x)) - 1;
                int xMax = Mathf.CeilToInt(Mathf.Max(p0.x, p1.x)) + 1;
                int yMin = Mathf.FloorToInt(Mathf.Min(p0.y, p1.y)) - 1;
                int yMax = Mathf.CeilToInt(Mathf.Max(p0.y, p1.y)) + 1;
                int zMin = Mathf.FloorToInt(own.Lower.z) - 1;
                int zMax = Mathf.CeilToInt(own.Upper.z + own.RailHeight) + 1;
                for (int cx = xMin; cx <= xMax; cx++) {
                    for (int cy = yMin; cy <= yMax; cy++) {
                        for (int cz = zMin; cz <= zMax; cz++) {
                            if (!context.Request.Solid(cx, cy, cz)) continue;
                            if (!IntersectsBox(cx, cy, cz, cx + 1f, cy + 1f, cz + 1f)) continue;
                            bool shaft = !context.Request.Solid(cx, cy, cz - 1) && !context.Request.Solid(cx, cy, cz - 2);
                            if (!shaft) return true;
                        }
                    }
                }
            }
            return false;
        }

        static double StationRunOpeningsCorridorHalf(ModuleFacts m) => StationRampOpenings.RampCorridorHalf(m);

        static void AppendJoinBoard(PartMesh mesh, List<(Vector3 a, Vector3 b)> rows, bool verticalThickness) {
            if (rows.Count < 2) return;
            var centres = new Vector3[rows.Count];
            for (int i = 0; i < rows.Count; i++) centres[i] = (rows[i].a + rows[i].b) * .5f;
            var back = new (Vector3 a, Vector3 b)[rows.Count];
            var normals = new Vector3[rows.Count];
            for (int i = 0; i < rows.Count; i++) {
                var previous = (centres[i] - centres[Mathf.Max(0, i - 1)]).normalized;
                var next = (centres[Mathf.Min(i + 1, rows.Count - 1)] - centres[i]).normalized;
                normals[i] = Vector3.Cross(previous + next, rows[i].b - rows[i].a).normalized;
                var shift = verticalThickness ? Vector3.back * RampJoinThickness : normals[i] * -RampJoinThickness;
                back[i] = (rows[i].a + shift, rows[i].b + shift);
            }
            for (int i = 0; i + 1 < rows.Count; i++) {
                var (a, b) = rows[i]; var (c, d) = rows[i + 1];
                var (aa, bb) = back[i]; var (cc, dd) = back[i + 1];
                if (verticalThickness) mesh.QuadThreeDoc(a, c, d, b);
                else mesh.SmoothQuadDoc(a, c, d, b, normals[i], normals[i + 1]);
                mesh.QuadThreeDoc(aa, bb, dd, cc);
                mesh.QuadThreeDoc(a, aa, cc, c);
                mesh.QuadThreeDoc(b, d, dd, bb);
            }
            mesh.QuadThreeDoc(rows[0].a, rows[0].b, back[0].b, back[0].a);
            int last = rows.Count - 1;
            mesh.QuadThreeDoc(rows[last].a, back[last].a, back[last].b, rows[last].b);
        }

        static Vector2[] BandSkirtCrown(float length) => new[] {
            new Vector2(0f, .07f), new Vector2(.14f, .18f), new Vector2(.42f, .27f),
            new Vector2(length - .42f, .27f), new Vector2(length - .14f, .18f), new Vector2(length, .07f),
        };

        // Mixed pairs close the seam at the skirt and stringer, below both handrails.
        static bool AppendMixedSkirtBoard(PartMesh mesh, BandRig band, RampJoinRun own, RampJoinRun stair, int side) {
            const float overlap = .008f;
            var normal = Vector3.Cross(band.Climb, own.Across);
            var casing = own.Across * (side * (band.BodyWidth * .5f + .03f - overlap));
            var profile = BandSkirtCrown(band.Length);
            var skirt = new Vector3[profile.Length];
            for (int i = 0; i < profile.Length; i++)
                skirt[i] = band.Lower + band.Climb * profile[i].x + normal * (profile[i].y - .015f) + casing;

            float stairRun = stair.Length - 2f * stair.Trim;
            float stairRise = stair.Upper.z - stair.Lower.z;
            float stairLength = Mathf.Sqrt(stairRun * stairRun + stairRise * stairRise);
            float stringerTop = StairStringerThickness * stairLength / stairRun - StairBodyDrop - .015f;
            var lower = stair.Lower + own.Axis * stair.Trim - own.Across * (side * (stair.RailHalf + .035f - overlap))
                + new Vector3(0f, 0f, stringerTop);
            var upper = lower + own.Axis * stairRun + new Vector3(0f, 0f, stairRise);
            float start = Mathf.Max(Vector3.Dot(skirt[0], own.Axis), Vector3.Dot(lower, own.Axis) + .02f);
            float end = Mathf.Min(Vector3.Dot(skirt[skirt.Length - 1], own.Axis),
                Vector3.Dot(upper, own.Axis) - StairStringerThickness * stairRise / stairLength - .02f);
            if (end - start < .1f) return false;

            var rows = new List<(Vector3 a, Vector3 b)>(profile.Length);
            void AddRow(float u, int i) {
                var near = JoinRailAt((skirt[i - 1], skirt[i]), own.Axis, u);
                var far = JoinRailAt((lower, upper), own.Axis, u);
                rows.Add(side > 0 ? (near, far) : (far, near));
            }
            int segment = 1;
            while (Vector3.Dot(skirt[segment], own.Axis) < start) segment++;
            AddRow(start, segment);
            for (; segment < skirt.Length - 1; segment++) {
                float u = Vector3.Dot(skirt[segment], own.Axis);
                if (u >= end) break;
                if (u > start) AddRow(u, segment);
            }
            AddRow(end, segment);
            AppendJoinBoard(mesh, rows, true);
            return mesh.VertexCount > 0;
        }

        static void BuildRampJoins(BuildContext context, VerticalModuleView view, BandRig band) {
            var ownList = JoinRunsOf(context, context.Request.Facts);
            if (ownList.Count == 0) return;
            var own = ownList[0];
            var neighbours = context.Request.Neighbours;
            for (int nIdx = 0; nIdx < neighbours.Count; nIdx++) {
                var neighbour = neighbours[nIdx];
                if (neighbour == null || neighbour.Id == own.Mod.Id) continue;
                if (neighbour.Type != "escalator" && neighbour.Type != "stair" && neighbour.Type != "walkway") continue;
                if (neighbour.Type == "escalator" && string.CompareOrdinal(own.Mod.Id, neighbour.Id) > 0) continue;

                var otherRuns = JoinRunsOf(context, neighbour);
                for (int oIdx = 0; oIdx < otherRuns.Count; oIdx++) {
                    var other = otherRuns[oIdx];
                    if (Vector3.Dot(own.Axis, other.Axis) < .999f ||
                        Mathf.Abs(own.Lower.z - other.Lower.z) > .001f ||
                        Mathf.Abs(own.Upper.z - other.Upper.z) > .001f) continue;
                    bool mixed = neighbour.Type == "stair";
                    var delta = other.Lower - own.Lower;
                    float lowerOffset = Vector3.Dot(delta, own.Axis);
                    float upperOffset = lowerOffset + other.Length - own.Length;
                    // Catalogue stairs can be one cell shorter on the same rise.
                    float tolerance = mixed ? 1.001f : .001f;
                    if (Mathf.Abs(lowerOffset) > tolerance || Mathf.Abs(upperOffset) > tolerance) continue;
                    float distance = Vector3.Dot(delta, own.Across);
                    float separation = Mathf.Abs(distance);
                    float spacing = separation - own.PlanHalf - other.PlanHalf;
                    float maxSpan = neighbour.Type == "escalator" ? 1f : 0f;
                    if (spacing < -.001f || spacing > maxSpan + .001f) continue;
                    int side = distance >= 0f ? 1 : -1;
                    if (other.Blocked(-side)) continue;

                    if (mixed) {
                        var filler = new PartMesh(band.Lower);
                        if (!AppendMixedSkirtBoard(filler, band, own, other, side)) continue;
                        var steel = BandSteel(context);
                        view.Meshes.Add(filler.Build(context.Root, steel, "ramp-join"));
                        var joinNode = context.Root.Find("ramp-join");
                        if (joinNode) view.Register("ramp-join", joinNode, false);
                        // Older saves use steel at a shared stair unless the balustrade has an explicit finish.
                        if (string.IsNullOrEmpty(own.Mod.Config.Text("style"))) {
                            string target = side > 0 ? "balustrade-left" : "balustrade-right";
                            foreach (var renderer in context.Root.GetComponentsInChildren<MeshRenderer>(false)) {
                                if (renderer.enabled && renderer.name == target) renderer.sharedMaterial = steel;
                            }
                        }
                        continue;
                    }
                    var first = JoinRail(own, side);
                    var second = JoinRail(other, -side);
                    float start = Mathf.Max(Vector3.Dot(first.a, own.Axis), Vector3.Dot(second.a, own.Axis));
                    float end = Mathf.Min(Vector3.Dot(first.b, own.Axis), Vector3.Dot(second.b, own.Axis));
                    if (end - start < .1f) continue;
                    float gap = separation - own.RailHalf - other.RailHalf;
                    if (gap <= .03f) continue;
                    if (spacing > .001f && JoinSpanBlocked(context, own, other, side, start, end)) continue;

                    (Vector3 a, Vector3 b) Row(Vector3 p, Vector3 q) => side > 0 ? (p, q) : (q, p);
                    var lowA = PairedJoinReturn(own, side, -1);
                    var lowB = PairedJoinReturn(other, -side, -1);
                    var highA = PairedJoinReturn(own, side, 1);
                    var highB = PairedJoinReturn(other, -side, 1);
                    if (lowA.Count == 0 || lowA.Count != lowB.Count || highA.Count != highB.Count ||
                        Math.Abs(Vector3.Dot(lowA[0] - lowB[0], own.Axis)) > .001f) continue;
                    var firstRow = Row(lowA[0], lowB[0]);
                    var lastRow = Row(highA[0], highB[0]);
                    var rows = new List<(Vector3 a, Vector3 b)>(lowA.Count + highA.Count);
                    for (int i = lowA.Count - 1; i >= 0; i--) rows.Add(Row(lowA[i], lowB[i]));
                    for (int i = 0; i < highA.Count; i++) rows.Add(Row(highA[i], highB[i]));
                    var joinMesh = new PartMesh(band.Lower);
                    AppendJoinBoard(joinMesh, rows, false);
                    if (joinMesh.VertexCount > 0) {
                        view.Meshes.Add(joinMesh.Build(context.Root, BandSteel(context), "ramp-join"));
                        var joinNode = context.Root.Find("ramp-join");
                        if (joinNode) view.Register("ramp-join", joinNode, false);
                    }

                    var centreStart = (firstRow.a + firstRow.b) * .5f;
                    var centreEnd = (lastRow.a + lastRow.b) * .5f;
                    int domeCount = Mathf.Max(1, Mathf.FloorToInt(Vector3.Distance(centreStart, centreEnd) / RampJoinDomeSpacing));
                    bool twoColumn = spacing > .001f;
                    float[] columns = twoColumn ? new[] { .25f, .75f } : new[] { .5f };
                    float radius = RampJoinDomeRadius * (twoColumn ? 2f : 1f);
                    var domeMesh = new PartMesh(band.Lower);
                    for (int i = 0; i < domeCount; i++) {
                        float t = (i + .5f) / domeCount;
                        var (a, b) = firstRow; var (c, d) = lastRow;
                        var domeNormal = (t >= .5f ? Vector3.Cross(c - a, d - a) : Vector3.Cross(d - a, b - a)).normalized;
                        for (int col = 0; col < columns.Length; col++) {
                            float acrossCol = columns[col];
                            Vector3 centre = twoColumn
                                ? Vector3.Lerp(Vector3.Lerp(a, c, t), Vector3.Lerp(b, d, t), acrossCol)
                                : (t >= .5f
                                    ? a * (1f - t) + c * (t - .5f) + d * .5f
                                    : a * .5f + d * t + b * (.5f - t));
                            domeMesh.HemisphereDoc(centre, domeNormal, radius, ModelDetailTiers.Select(24, 16, 16), ModelDetailTiers.Select(12, 8, 8));
                        }
                    }
                    if (domeMesh.VertexCount > 0) {
                        view.Meshes.Add(domeMesh.Build(context.Root, BandSteel(context), "ramp-join-dome"));
                    }
                }
            }
        }

        /// <summary>
        /// Vertical steel receiver pillar on each escalator/walkway landing side where an adjacent
        /// fence snaps to the landing cell. Fills the lateral gap between the outer face of the
        /// black moving rubber handrail and the landing cell boundary (±halfW) so the fence rail,
        /// glass, and clamps bolt flush into the pillar without penetrating the moving handrail.
        /// </summary>
        static void BuildBandFencePillars(
            BuildContext context,
            VerticalModuleView view,
            BandRig band,
            Vector3Int from,
            Vector3Int to,
            bool escalator,
            GameObject prefabInstance) {
            var neighbours = context.Request.Neighbours;
            if (neighbours == null || neighbours.Count == 0) return;
            var horizontal = new Vector3(band.Climb.x, band.Climb.y, 0f);
            if (horizontal.sqrMagnitude <= 1e-9f) return;
            horizontal.Normalize();
            var docUp = new Vector3(0f, 0f, 1f);
            var across = Vector3.Cross(docUp, horizontal);
            if (across.sqrMagnitude <= 1e-9f) return;
            across.Normalize();

            bool lowerFirst = from.z != to.z ? from.z < to.z : (from.x != to.x ? from.x < to.x : from.y < to.y);
            var lowCell = lowerFirst ? from : to;
            var highCell = lowerFirst ? to : from;
            float lenPlan = new Vector2(highCell.x - lowCell.x, highCell.y - lowCell.y).magnitude;
            float halfShift = lenPlan > 1e-6f ? (band.WidthBlocks - 1f) * .5f / lenPlan : 0f;
            float shiftX = (highCell.y - lowCell.y) * halfShift;
            float shiftY = -(highCell.x - lowCell.x) * halfShift;
            float halfW = band.WidthBlocks * .5f;
            var pillarRot = RotationFromBasis(horizontal, across, docUp);

            var pillarMesh = new PartMesh(band.Lower);
            for (int endIdx = 0; endIdx < 2; endIdx++) {
                var cell = endIdx == 0 ? lowCell : highCell;
                float lift = (float)StationRampOpenings.ExitLandingHeight(neighbours, cell.x, cell.y, cell.z);
                var landingCenter = new Vector3(cell.x + .5f + shiftX, cell.y + .5f + shiftY, cell.z + 1f + lift);
                for (int side = -1; side <= 1; side += 2) {
                    var probe = landingCenter + across * (side * (halfW + .5f));
                    int adjX = Mathf.FloorToInt(probe.x);
                    int adjY = Mathf.FloorToInt(probe.y);
                    int adjZ = cell.z;
                    bool hasFence = false;
                    bool tallFence = false;
                    for (int n = 0; n < neighbours.Count; n++) {
                        var m = neighbours[n];
                        if (m == null || !string.Equals(m.Type, "fence", StringComparison.Ordinal)) continue;
                        if (m.X != adjX || m.Y != adjY || m.Z != adjZ) continue;
                        var variant = m.Config.Text("variant");
                        if (OutdoorModuleViews.IsNoiseBarrier(variant)) continue;
                        hasFence = true;
                        if (string.Equals(variant, "steel-blue", StringComparison.Ordinal)) tallFence = true;
                    }
                    if (!hasFence) continue;

                    // Detailed cylindrical fence post matching `OutdoorModuleViews.AppendFencePost`
                    // (or square blue-steel post for 2 m tall fences): floor shoe spans
                    // [innerEdge, outerEdge] to stay clear of the moving handrail while the top rail
                    // bridge and glass clamps seat flush at the cell boundary.
                    float outerEdge = halfW;
                    // Torus handrail outer edge sits at halfW - 0.095 m; straight handrail at halfW - 0.090 m.
                    float innerEdge = (escalator && !tallFence) ? halfW - .094f : halfW - .090f;
                    float pillarW = outerEdge - innerEdge;
                    float acrossCenter = side * ((innerEdge + outerEdge) * .5f);
                    var shoeBase = landingCenter + across * acrossCenter;
                    var outerBase = landingCenter + across * (side * outerEdge);
                    AppendFenceReceiverPost(pillarMesh, shoeBase, shoeBase, outerBase,
                        horizontal, across, across * side, pillarW, tallFence, 0);
                }
            }
            if (pillarMesh.VertexCount == 0) return;
            var material = ExtractPrefabSteelMaterial(prefabInstance) ?? context.Material(PaletteSteel);
            view.Meshes.Add(pillarMesh.Build(context.Root, material, "fence-pillar"));
            var pillarNode = context.Root.Find("fence-pillar");
            if (pillarNode != null) view.Register("fence-pillar", pillarNode, false);
        }

        /// <summary>
        /// Emits a detailed fence-snapping receiver post matching <see cref="OutdoorModuleViews.AppendFencePost"/>
        /// (floor shoe, 12-sided cylindrical stainless upright tube, top-rail bridge + cap, and paired
        /// glass-clamp collars) or <c>AppendBlueSteelPost</c> for 2 m <c>steel-blue</c> fences.
        /// </summary>
        static void AppendFenceReceiverPost(
            PartMesh mesh,
            Vector3 shoeBase,
            Vector3 postBase,
            Vector3 outerBase,
            Vector3 alongAxis,
            Vector3 acrossAxis,
            Vector3 outwardAxis,
            float pillarW,
            bool tallFence,
            int stairJoinAlongDir) {
            var docUp = new Vector3(0f, 0f, 1f);
            var rightAcross = Vector3.Cross(docUp, alongAxis).normalized;
            var boxRot = RotationFromBasis(alongAxis, rightAcross, docUp);
            if (tallFence) {
                const float tallShoeH = .03f;
                const float postW = .045f;
                const float postH = 2.0f;
                mesh.Box(shoeBase + docUp * (tallShoeH * .5f), new Vector3(.08f, pillarW, tallShoeH), boxRot);
                mesh.Box(postBase + docUp * (postH * .5f), new Vector3(postW, postW, postH), boxRot);
                float bridgeLen = Mathf.Max(0f, Vector3.Dot(outerBase - postBase, outwardAxis));
                if (bridgeLen > 1e-4f) {
                    foreach (float rz in new[] { .06f, .72f, 1.975f }) {
                        StairTube(mesh, postBase + docUp * rz, outerBase + docUp * rz, .025f, 20);
                    }
                    mesh.Box(postBase + outwardAxis * (bridgeLen * .5f) + docUp * .39f,
                        new Vector3(.018f, bridgeLen, .60f), boxRot);
                }
                return;
            }

            const float shoeH = .036f;
            const float shoeAlong = .11f;
            mesh.Box(shoeBase + docUp * (shoeH * .5f), new Vector3(shoeAlong, pillarW, shoeH), boxRot);
            StairTube(mesh, postBase + docUp * .035f, postBase + docUp * StairFenceTopRailHeight, StairFencePostRadius, 20);
            // Clean cylindrical cap closing the upright-to-rail junction at the fence top-rail height.
            StairTube(mesh,
                postBase + docUp * (StairFenceTopRailHeight - .004f),
                postBase + docUp * (StairFenceTopRailHeight + StairFenceTopRailRadius),
                StairFenceTopRailRadius, 20);
            float railSpan = Vector3.Dot(outerBase - postBase, outwardAxis);
            if (railSpan > 1e-4f) {
                StairTube(mesh,
                    postBase + docUp * StairFenceTopRailHeight,
                    outerBase + docUp * StairFenceTopRailHeight,
                    StairFenceTopRailRadius, 20);
            }
            // Paired glass-clamp collars matching `AppendFenceRail`'s flush clamps at 0.18 m and 0.78 m.
            const float collarBack = .028f;
            float clampLen = Mathf.Max(.056f, railSpan + collarBack);
            Vector3 clampCenterXY = postBase + outwardAxis * (clampLen * .5f - collarBack);
            foreach (float cz in new[] { .18f, .78f }) {
                mesh.Box(clampCenterXY + docUp * cz, new Vector3(.044f, clampLen, .032f), boxRot);
                if (stairJoinAlongDir != 0) {
                    mesh.Box(postBase + alongAxis * (stairJoinAlongDir * .0225f) + docUp * cz,
                        new Vector3(.045f, .044f, .032f), boxRot);
                }
            }
        }

        /// <summary>
        /// Vertical steel receiver pillar on each stair landing outer edge where an adjacent fence
        /// snaps to the landing cell. Emits on both open stairs and pit-walled stairs (where the
        /// below-floor wall suppresses the stair's flight handrail), seating the fence's rail,
        /// glass, and clamps flush at the cell seam without blocking stair treads.
        /// </summary>
        static PartMesh FitStairFencePillars(
            BuildContext context,
            List<StairFlight> flights,
            List<StairFlightSpec> specs,
            float treadWidth,
            Vector3 pivot) {
            var neighbours = context.Request.Neighbours;
            if (neighbours == null || neighbours.Count == 0) return null;

            PartMesh pillarMesh = null;
            var seen = new HashSet<(int X, int Y, int Z, int Side)>();
            for (int s = 0; s < specs.Count; s++) {
                var spec = specs[s];
                if (spec.Index < 0 || spec.Index >= flights.Count) continue;
                var flight = flights[spec.Index];
                var rawDelta = flight.To - flight.From;
                float run = new Vector2(rawDelta.x, rawDelta.y).magnitude;
                if (run < 1e-5f) continue;
                float rux = rawDelta.x / run, ruy = rawDelta.y / run;
                if (Mathf.Abs(rux) > 1e-4f && Mathf.Abs(ruy) > 1e-4f) continue;
                bool acrossX = Mathf.Abs(rux) < Mathf.Abs(ruy);

                var low = flight.From.z <= flight.To.z ? flight.From : flight.To;
                var high = flight.From.z <= flight.To.z ? flight.To : flight.From;
                float cux = (high.x - low.x) / run, cuy = (high.y - low.y) / run;

                for (int endIdx = 0; endIdx < 2; endIdx++) {
                    var pt = endIdx == 0 ? flight.From : flight.To;
                    if (Mathf.Abs(pt.x - Mathf.Round(pt.x)) > 1e-4f ||
                        Mathf.Abs(pt.y - Mathf.Round(pt.y)) > 1e-4f ||
                        Mathf.Abs(pt.z - Mathf.Round(pt.z)) > 1e-4f) continue;
                    int pz = Mathf.RoundToInt(pt.z);
                    float lift = (float)StationRampOpenings.ExitLandingHeight(neighbours, pt.x, pt.y, pt.z);
                    float floorZ = pz + 1f + lift;
                    float bandCentre = (acrossX ? pt.x : pt.y) + .5f + (acrossX ? spec.Slide.x : spec.Slide.y);
                    int lo = Mathf.FloorToInt(bandCentre - treadWidth * .5f + 1e-5f);
                    int hi = Mathf.CeilToInt(bandCentre + treadWidth * .5f - 1e-5f) - 1;
                    int alongCell = Mathf.RoundToInt(acrossX ? pt.y : pt.x);
                    float alongCentre = alongCell + .5f;

                    for (int side = -1; side <= 1; side += 2) {
                        int adjAcross = side < 0 ? lo - 1 : hi + 1;
                        int adjX = acrossX ? adjAcross : alongCell;
                        int adjY = acrossX ? alongCell : adjAcross;
                        if (!seen.Add((adjX, adjY, pz, side))) continue;

                        bool hasFence = false;
                        bool tallFence = false;
                        for (int n = 0; n < neighbours.Count; n++) {
                            var m = neighbours[n];
                            if (m == null || !string.Equals(m.Type, "fence", StringComparison.Ordinal)) continue;
                            if (m.X != adjX || m.Y != adjY || m.Z != pz) continue;
                            var variant = m.Config.Text("variant");
                            if (OutdoorModuleViews.IsNoiseBarrier(variant)) continue;
                            hasFence = true;
                            if (string.Equals(variant, "steel-blue", StringComparison.Ordinal)) tallFence = true;
                        }
                        if (!hasFence) continue;

                        bool isLeft = (acrossX ? side * (-cuy) : side * cux) > 0f;
                        if (isLeft ? spec.OpenLeft : spec.OpenRight) continue;
                        bool hasHandrail = isLeft ? !spec.WallLeft : !spec.WallRight;

                        float cellEdge = side < 0 ? lo : hi + 1f;
                        float treadEdge = bandCentre + side * (treadWidth * .5f);
                        float marginToTread = Mathf.Abs(cellEdge - treadEdge);
                        float inwardDepth;
                        if (marginToTread < .05f) {
                            inwardDepth = .084f;
                        } else if (marginToTread <= .115f) {
                            inwardDepth = .094f;
                        } else {
                            inwardDepth = Mathf.Min(marginToTread - .011f, Mathf.Max(.094f, marginToTread - .025f));
                        }
                        float proud = hasHandrail && marginToTread >= .05f && marginToTread <= .106f ? .002f : 0f;
                        float outerPos = cellEdge + side * proud;
                        float innerPos = cellEdge - side * inwardDepth;
                        int end = pt.z == low.z ? 0 : 1;
                        float railAcross = treadEdge + side * .07f;
                        bool joinedHandrail = false;
                        if (hasHandrail && (end == 0 ? spec.OuterLower : spec.OuterUpper) &&
                            (railAcross - outerPos) * side <= StairRailRadius &&
                            (innerPos - railAcross) * side <= StairRailRadius) {
                            if (isLeft) spec.FenceLeft |= 1 << end;
                            else spec.FenceRight |= 1 << end;
                            joinedHandrail = true;
                        }
                        float pillarW = Mathf.Abs(outerPos - innerPos);
                        float acrossCentre = (outerPos + innerPos) * .5f;
                        float postHalf = tallFence ? .0225f : StairFencePostRadius;
                        float loBound = Mathf.Min(innerPos, outerPos) + postHalf;
                        float hiBound = Mathf.Max(innerPos, outerPos) - postHalf;
                        float postAcross = joinedHandrail && loBound <= hiBound
                            ? Mathf.Clamp(railAcross, loBound, hiBound)
                            : acrossCentre;

                        Vector3 alongAxis = acrossX ? new Vector3(0f, 1f, 0f) : new Vector3(1f, 0f, 0f);
                        Vector3 acrossAxis = acrossX ? new Vector3(1f, 0f, 0f) : new Vector3(0f, 1f, 0f);
                        Vector3 outwardAxis = acrossAxis * side;
                        Vector3 PointOnLanding(float acrossCoord) => acrossX
                            ? new Vector3(acrossCoord, alongCentre, floorZ)
                            : new Vector3(alongCentre, acrossCoord, floorZ);
                        // Direction along `alongAxis` pointing back toward the stair treads from this landing.
                        float climbAlong = acrossX ? cuy : cux;
                        int stairJoinAlongDir = joinedHandrail
                            ? (end == 0 ? (climbAlong >= 0f ? 1 : -1) : (climbAlong >= 0f ? -1 : 1))
                            : 0;

                        pillarMesh ??= new PartMesh(pivot);
                        AppendFenceReceiverPost(pillarMesh, PointOnLanding(acrossCentre), PointOnLanding(postAcross),
                            PointOnLanding(outerPos), alongAxis, acrossAxis, outwardAxis, pillarW, tallFence, stairJoinAlongDir);
                    }
                }
            }
            return pillarMesh;
        }

        static Material ExtractPrefabSteelMaterial(GameObject prefabInstance) {
            if (!prefabInstance) return null;
            var renderers = prefabInstance.GetComponentsInChildren<MeshRenderer>(true);
            for (int i = 0; i < renderers.Length; i++) {
                var renderer = renderers[i];
                if (!renderer) continue;
                var materials = renderer.sharedMaterials;
                for (int m = 0; m < materials.Length; m++) {
                    var material = materials[m];
                    if (!material) continue;
                    if (StationCommonMaterials.IsStainlessMaterial(material) ||
                        string.Equals(OutdoorModuleViews.MaterialBaseName(material.name), "steel", StringComparison.OrdinalIgnoreCase))
                        return StationCommonMaterials.ResolveStainlessMaterial(material);
                }
            }
            return null;
        }

        static Mesh BoxMesh(string name, Vector3 size) {
            var mesh = new Mesh { name = name };
            var verts = new List<Vector3>(24);
            var tris = new List<int>(36);
            BoxFaces.AppendAxisAligned(verts, tris, Vector3.zero, size);
            mesh.SetVertices(verts);
            mesh.SetTriangles(tris, 0);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }

        /* -------------------------------------------------------- geometry kit */

        sealed class BuildContext {
            public VerticalModuleRequest Request;
            public Transform Root;
            public VerticalModuleKind Kind;
            public int LevelMin, LevelMax;
            public BandStepMeshPool StepMeshPool;
            public Material Material(int palette) => Request.MaterialFor != null ? Request.MaterialFor(palette) : DefaultMaterial(palette);
        }

        sealed class PartMesh {
            readonly List<Vector3> vertices = new List<Vector3>();
            readonly List<int> triangles = new List<int>();
            readonly List<Vector2> uvs = new List<Vector2>();
            List<(int start, Vector3 first, Vector3 last)> smoothQuads;
            readonly Vector3 pivot;
            public PartMesh(Vector3 pivotDocument) { pivot = pivotDocument; }
            public int VertexCount => vertices.Count;

            /// <summary>
            /// Append one document-axis box (centre/size/rotation in document axes). The edge
            /// vectors are mapped to Unity space before the faces are wound, so the
            /// document-to-Unity mirror (which swaps y and z) cannot invert a triangle  the
            /// old 8-vertex table ignored that mirror and produced bowtie quads (RCA 15 §3).
            /// </summary>
            public void Box(Vector3 centre, Vector3 size, Quaternion rotation) {
                BoxFaces.AppendUv(vertices, triangles, uvs, Doc(centre - pivot),
                    Doc(rotation * new Vector3(size.x, 0f, 0f)),
                    Doc(rotation * new Vector3(0f, size.y, 0f)),
                    Doc(rotation * new Vector3(0f, 0f, size.z)));
            }

            public void TriDoc(Vector3 a, Vector3 b, Vector3 c, Vector3 outwardDoc,
                Vector2 uvA = default, Vector2 uvB = default, Vector2 uvC = default, bool hasUv = false) {
                var pa = Doc(a - pivot);
                var pb = Doc(b - pivot);
                var pc = Doc(c - pivot);
                var cross = Vector3.Cross(pb - pa, pc - pa);
                if (cross.sqrMagnitude < 1e-16f) return;
                bool flip = Vector3.Dot(cross, Doc(outwardDoc)) < 0f;
                int start = vertices.Count;
                vertices.Add(pa);
                vertices.Add(pb);
                vertices.Add(pc);
                if (hasUv) {
                    uvs.Add(uvA);
                    uvs.Add(uvB);
                    uvs.Add(uvC);
                } else {
                    uvs.Add(new Vector2(a.x + a.y, a.z));
                    uvs.Add(new Vector2(b.x + b.y, b.z));
                    uvs.Add(new Vector2(c.x + c.y, c.z));
                }
                if (flip) {
                    triangles.Add(start); triangles.Add(start + 2); triangles.Add(start + 1);
                } else {
                    triangles.Add(start); triangles.Add(start + 1); triangles.Add(start + 2);
                }
            }

            public void QuadDoc(Vector3 a, Vector3 b, Vector3 c, Vector3 d, Vector3 outwardDoc) {
                float uLen = Vector3.Distance(a, b);
                float vLen = Vector3.Distance(a, d);
                TriDoc(a, b, c, outwardDoc, new Vector2(0f, 0f), new Vector2(uLen, 0f), new Vector2(uLen, vLen), true);
                TriDoc(a, c, d, outwardDoc, new Vector2(0f, 0f), new Vector2(uLen, vLen), new Vector2(0f, vLen), true);
            }

            public void SmoothQuadDoc(Vector3 a, Vector3 b, Vector3 c, Vector3 d, Vector3 first, Vector3 last) {
                int start = vertices.Count;
                QuadDoc(a, b, c, d, first + last);
                if (vertices.Count == start + 6) {
                    smoothQuads ??= new List<(int, Vector3, Vector3)>();
                    smoothQuads.Add((start, Doc(first), Doc(last)));
                }
            }

            /// <summary>Append a triangle authored with right-handed Three.js CCW winding in document axes.</summary>
            public void TriThreeDoc(Vector3 a, Vector3 b, Vector3 c) {
                var nDoc = Vector3.Cross(b - a, c - a);
                if (nDoc.sqrMagnitude < 1e-16f) return;
                TriDoc(a, b, c, nDoc);
            }

            /// <summary>Append a quad authored with right-handed Three.js CCW winding in document axes.</summary>
            public void QuadThreeDoc(Vector3 a, Vector3 b, Vector3 c, Vector3 d) {
                TriThreeDoc(a, b, c);
                TriThreeDoc(a, c, d);
            }

            /// <summary>Extrude a 2D simple polygon along <paramref name="wAxisDoc"/> by <paramref name="depth"/>.</summary>
            public void ExtrudePolygonDoc(IReadOnlyList<Vector2> poly, Vector3 originDoc,
                Vector3 uAxisDoc, Vector3 vAxisDoc, Vector3 wAxisDoc, float depth) {
                if (poly == null || poly.Count < 3 || Mathf.Abs(depth) < 1e-6f) return;
                if (depth < 0f) {
                    originDoc += wAxisDoc * depth;
                    depth = -depth;
                }
                var pts = new List<Vector2>(poly.Count);
                for (int i = 0; i < poly.Count; i++) {
                    var p = poly[i];
                    if (pts.Count == 0 || (pts[pts.Count - 1] - p).sqrMagnitude > 1e-12f) pts.Add(p);
                }
                while (pts.Count > 1 && (pts[pts.Count - 1] - pts[0]).sqrMagnitude <= 1e-12f) pts.RemoveAt(pts.Count - 1);
                if (pts.Count < 3) return;

                float area2 = 0f;
                for (int i = 0; i < pts.Count; i++) {
                    var p = pts[i];
                    var q = pts[(i + 1) % pts.Count];
                    area2 += p.x * q.y - q.x * p.y;
                }
                if (Mathf.Abs(area2) < 1e-12f) return;
                if (area2 < 0f) pts.Reverse();

                Vector3 Back(Vector2 p) => originDoc + uAxisDoc * p.x + vAxisDoc * p.y;
                Vector3 Front(Vector2 p) => originDoc + uAxisDoc * p.x + vAxisDoc * p.y + wAxisDoc * depth;

                // Perimeter walls: each edge keeps its own flat normal.
                for (int i = 0; i < pts.Count; i++) {
                    var p = pts[i];
                    var q = pts[(i + 1) % pts.Count];
                    float du = q.x - p.x, dv = q.y - p.y;
                    if (du * du + dv * dv < 1e-12f) continue;
                    var wallOut = uAxisDoc * dv - vAxisDoc * du;
                    QuadDoc(Back(p), Back(q), Front(q), Front(p), wallOut);
                }

                // 2D ear-clipping triangulation for front and back caps.
                var idx = new List<int>(pts.Count);
                for (int i = 0; i < pts.Count; i++) idx.Add(i);
                int guard = idx.Count * idx.Count + 8;
                while (idx.Count > 3 && guard-- > 0) {
                    int earPos = -1;
                    for (int pass = 0; pass < 2 && earPos < 0; pass++) {
                        for (int k = 0; k < idx.Count; k++) {
                            int ia = idx[(k + idx.Count - 1) % idx.Count];
                            int ib = idx[k];
                            int ic = idx[(k + 1) % idx.Count];
                            var a2 = pts[ia]; var b2 = pts[ib]; var c2 = pts[ic];
                            float cross = (b2.x - a2.x) * (c2.y - a2.y) - (b2.y - a2.y) * (c2.x - a2.x);
                            if (pass == 0 ? cross <= 1e-8f : cross < -1e-8f) continue;
                            if (pass == 0) {
                                bool inside = false;
                                for (int m = 0; m < idx.Count; m++) {
                                    int id = idx[m];
                                    if (id == ia || id == ib || id == ic) continue;
                                    var p = pts[id];
                                    if ((p - a2).sqrMagnitude <= 1e-12f || (p - b2).sqrMagnitude <= 1e-12f || (p - c2).sqrMagnitude <= 1e-12f) continue;
                                    float c1 = (b2.x - a2.x) * (p.y - a2.y) - (b2.y - a2.y) * (p.x - a2.x);
                                    float c2v = (c2.x - b2.x) * (p.y - b2.y) - (c2.y - b2.y) * (p.x - b2.x);
                                    float c3 = (a2.x - c2.x) * (p.y - c2.y) - (a2.y - c2.y) * (p.x - c2.x);
                                    if (c1 >= -1e-7f && c2v >= -1e-7f && c3 >= -1e-7f) { inside = true; break; }
                                }
                                if (inside) continue;
                            }
                            earPos = k;
                            break;
                        }
                    }
                    if (earPos < 0) earPos = 0;
                    var pa2 = pts[idx[(earPos + idx.Count - 1) % idx.Count]];
                    var pb2 = pts[idx[earPos]];
                    var pc2 = pts[idx[(earPos + 1) % idx.Count]];
                    TriDoc(Back(pa2), Back(pc2), Back(pb2), -wAxisDoc, pa2, pc2, pb2, true);
                    TriDoc(Front(pa2), Front(pb2), Front(pc2), wAxisDoc, pa2, pb2, pc2, true);
                    idx.RemoveAt(earPos);
                }
                if (idx.Count == 3) {
                    var pa2 = pts[idx[0]]; var pb2 = pts[idx[1]]; var pc2 = pts[idx[2]];
                    TriDoc(Back(pa2), Back(pc2), Back(pb2), -wAxisDoc, pa2, pc2, pb2, true);
                    TriDoc(Front(pa2), Front(pb2), Front(pc2), wAxisDoc, pa2, pb2, pc2, true);
                }
            }

            // Sweep the same flattened rubber profile along the crown and around both newels.
            public void AppendBandHandrail(float length, Vector3 origin, Vector3 along, Vector3 across, Vector3 up, bool guide) {
                const int arcs = BandNewelSegments, radial = 12;
                float width = guide ? .075f : .102f;
                float depth = guide ? .022f : .060f;
                int first = vertices.Count;
                for (int i = 0; i <= 2 * arcs + 1; i++) {
                    bool left = i <= arcs;
                    float angle = Mathf.PI * (left ? 1.5f - i / (float)arcs : .5f - (i - arcs - 1) / (float)arcs);
                    var outward = along * Mathf.Cos(angle) + up * Mathf.Sin(angle);
                    var centre = origin + up * .5f + outward * .5f + along * (left ? 0f : length);
                    for (int j = 0; j < radial; j++) {
                        float v = 2f * Mathf.PI * j / radial;
                        float a = Mathf.Cos(v), b = Mathf.Sin(v);
                        float radius = Mathf.Sign(a) * Mathf.Sqrt(Mathf.Abs(a)) * depth * .5f - (guide ? .032f : 0f);
                        float lateral = Mathf.Sign(b) * Mathf.Sqrt(Mathf.Abs(b)) * width * .5f;
                        vertices.Add(Doc(centre + outward * radius + across * lateral - pivot));
                        uvs.Add(new Vector2(i / (float)(2 * arcs + 1), j / (float)radial));
                        if (i == 0) continue;
                        int current = first + i * radial + j;
                        int next = first + i * radial + (j + 1) % radial;
                        triangles.Add(current - radial); triangles.Add(next); triangles.Add(current);
                        triangles.Add(current - radial); triangles.Add(next - radial); triangles.Add(next);
                    }
                }
            }

            /// <summary>Append a smooth-shaded torus arc tube in document axes, with flat end caps.</summary>
            public void TorusArcDoc(Vector3 centreDoc, Vector3 axisUDoc, Vector3 axisVDoc, Vector3 binormalDoc,
                float majorRadius, float minorRadius, float startAngle, float sweepAngle, int majorSegments, int radialSegments) {
                majorSegments = Mathf.Max(2, majorSegments);
                radialSegments = Mathf.Max(4, radialSegments);
                var uAxis = axisUDoc.normalized;
                var vAxis = axisVDoc.normalized;
                var bAxis = binormalDoc.normalized;
                int ringStride = radialSegments + 1;
                int baseIndex = vertices.Count;
                for (int i = 0; i <= majorSegments; i++) {
                    float tMajor = i / (float)majorSegments;
                    float u = startAngle + sweepAngle * tMajor;
                    var majorDir = (uAxis * Mathf.Cos(u) + vAxis * Mathf.Sin(u)).normalized;
                    for (int j = 0; j <= radialSegments; j++) {
                        float tMinor = j / (float)radialSegments;
                        float v = 2f * Mathf.PI * tMinor;
                        var radialOut = majorDir * Mathf.Cos(v) + bAxis * Mathf.Sin(v);
                        var posDoc = centreDoc + majorDir * majorRadius + radialOut * minorRadius;
                        vertices.Add(Doc(posDoc - pivot));
                        uvs.Add(new Vector2(tMajor * majorRadius * Mathf.Abs(sweepAngle), tMinor * 2f * Mathf.PI * minorRadius));
                    }
                }
                for (int i = 0; i < majorSegments; i++) {
                    float uMid = startAngle + sweepAngle * ((i + .5f) / majorSegments);
                    var majorMid = (uAxis * Mathf.Cos(uMid) + vAxis * Mathf.Sin(uMid)).normalized;
                    for (int j = 0; j < radialSegments; j++) {
                        float vMid = 2f * Mathf.PI * ((j + .5f) / radialSegments);
                        var outDoc = majorMid * Mathf.Cos(vMid) + bAxis * Mathf.Sin(vMid);
                        int i00 = baseIndex + i * ringStride + j;
                        int i10 = baseIndex + (i + 1) * ringStride + j;
                        int i11 = i10 + 1;
                        int i01 = i00 + 1;
                        var p00 = vertices[i00]; var p10 = vertices[i10]; var p11 = vertices[i11];
                        bool flip = Vector3.Dot(Vector3.Cross(p10 - p00, p11 - p00), Doc(outDoc)) < 0f;
                        if (flip) {
                            triangles.Add(i00); triangles.Add(i11); triangles.Add(i10);
                            triangles.Add(i00); triangles.Add(i01); triangles.Add(i11);
                        } else {
                            triangles.Add(i00); triangles.Add(i10); triangles.Add(i11);
                            triangles.Add(i00); triangles.Add(i11); triangles.Add(i01);
                        }
                    }
                }
                // End caps so open tube ends are never hollow.
                if (Mathf.Abs(sweepAngle) < 2f * Mathf.PI - 1e-3f) {
                    float sign = sweepAngle >= 0f ? 1f : -1f;
                    for (int end = 0; end < 2; end++) {
                        float u = end == 0 ? startAngle : startAngle + sweepAngle;
                        var majorDir = (uAxis * Mathf.Cos(u) + vAxis * Mathf.Sin(u)).normalized;
                        var tangent = (-uAxis * Mathf.Sin(u) + vAxis * Mathf.Cos(u)).normalized * sign;
                        var capOut = end == 0 ? -tangent : tangent;
                        var capCentre = centreDoc + majorDir * majorRadius;
                        for (int j = 0; j < radialSegments; j++) {
                            float v0 = 2f * Mathf.PI * (j / (float)radialSegments);
                            float v1 = 2f * Mathf.PI * ((j + 1) / (float)radialSegments);
                            var p0 = capCentre + (majorDir * Mathf.Cos(v0) + bAxis * Mathf.Sin(v0)) * minorRadius;
                            var p1 = capCentre + (majorDir * Mathf.Cos(v1) + bAxis * Mathf.Sin(v1)) * minorRadius;
                            TriDoc(capCentre, p0, p1, capOut);
                        }
                    }
                }
            }

            /// <summary>Append a smooth-shaded hemisphere dome in document axes (`RampJoinModel.ts` dome).</summary>
            public void HemisphereDoc(Vector3 centreDoc, Vector3 normalDoc, float radius, int lonSegments, int latSegments) {
                lonSegments = Mathf.Max(6, lonSegments);
                latSegments = Mathf.Max(3, latSegments);
                var n = normalDoc.sqrMagnitude > 1e-12f ? normalDoc.normalized : new Vector3(0f, 0f, 1f);
                var refAxis = Mathf.Abs(n.z) < .9f ? new Vector3(0f, 0f, 1f) : new Vector3(1f, 0f, 0f);
                var t1 = Vector3.Cross(refAxis, n).normalized;
                var t2 = Vector3.Cross(n, t1).normalized;
                int stride = lonSegments + 1;
                int baseIndex = vertices.Count;
                for (int lat = 0; lat <= latSegments; lat++) {
                    float v = lat / (float)latSegments;
                    float phi = Mathf.PI * .5f * v;
                    float cosP = Mathf.Cos(phi), sinP = Mathf.Sin(phi);
                    for (int lon = 0; lon <= lonSegments; lon++) {
                        float u = lon / (float)lonSegments;
                        float theta = 2f * Mathf.PI * u;
                        var dir = (t1 * Mathf.Cos(theta) + t2 * Mathf.Sin(theta)) * cosP + n * sinP;
                        vertices.Add(Doc(centreDoc + dir * radius - pivot));
                        uvs.Add(new Vector2(u, v));
                    }
                }
                for (int lat = 0; lat < latSegments; lat++) {
                    float phiMid = Mathf.PI * .5f * ((lat + .5f) / latSegments);
                    for (int lon = 0; lon < lonSegments; lon++) {
                        float thetaMid = 2f * Mathf.PI * ((lon + .5f) / lonSegments);
                        var outDoc = (t1 * Mathf.Cos(thetaMid) + t2 * Mathf.Sin(thetaMid)) * Mathf.Cos(phiMid) + n * Mathf.Sin(phiMid);
                        int i00 = baseIndex + lat * stride + lon;
                        int i01 = i00 + 1;
                        int i10 = baseIndex + (lat + 1) * stride + lon;
                        int i11 = i10 + 1;
                        if (lat == latSegments - 1) {
                            var p0 = vertices[i00]; var p1 = vertices[i01]; var pTop = vertices[i10];
                            bool flipTop = Vector3.Dot(Vector3.Cross(p1 - p0, pTop - p0), Doc(outDoc)) < 0f;
                            if (flipTop) { triangles.Add(i00); triangles.Add(i10); triangles.Add(i01); }
                            else { triangles.Add(i00); triangles.Add(i01); triangles.Add(i10); }
                        } else {
                            var p00 = vertices[i00]; var p01 = vertices[i01]; var p11 = vertices[i11];
                            bool flip = Vector3.Dot(Vector3.Cross(p01 - p00, p11 - p00), Doc(outDoc)) < 0f;
                            if (flip) {
                                triangles.Add(i00); triangles.Add(i11); triangles.Add(i01);
                                triangles.Add(i00); triangles.Add(i10); triangles.Add(i11);
                            } else {
                                triangles.Add(i00); triangles.Add(i01); triangles.Add(i11);
                                triangles.Add(i00); triangles.Add(i11); triangles.Add(i10);
                            }
                        }
                    }
                }
            }

            public Mesh BuildMesh(string name) {
                var mesh = new Mesh { name = name };
                if (vertices.Count > 65000) mesh.indexFormat = UnityEngine.Rendering.IndexFormat.UInt32;
                mesh.SetVertices(vertices);
                mesh.SetTriangles(triangles, 0);
                if (uvs.Count == vertices.Count) mesh.SetUVs(0, uvs);
                mesh.RecalculateNormals();
                if (smoothQuads != null) {
                    var normals = mesh.normals;
                    foreach (var (start, first, last) in smoothQuads) {
                        normals[start] = normals[start + 3] = normals[start + 5] = first;
                        normals[start + 1] = normals[start + 2] = normals[start + 4] = last;
                    }
                    mesh.normals = normals;
                }
                mesh.RecalculateBounds();
                return mesh;
            }

            public Mesh Build(Transform parent, Material material, string name) {
                var mesh = BuildMesh(name);
                var go = NewMeshObject(name, parent, mesh, material);
                go.transform.localPosition = Vector3.zero;
                go.transform.localRotation = Quaternion.identity;
                return mesh;
            }
        }

        /* ------------------------------------------------------------- math */

        static Vector3 Doc(Vector3 document) => new Vector3(document.x, document.z, document.y);

        /// <summary>Rotate a document-axis vector counter-clockwise about the elevation axis.</summary>
        static Vector3 RotateDoc(float yawDegrees, Vector3 local) {
            float radians = yawDegrees * Mathf.Deg2Rad;
            float cos = Mathf.Cos(radians), sin = Mathf.Sin(radians);
            return new Vector3(local.x * cos - local.y * sin, local.x * sin + local.y * cos, local.z);
        }
        /// <summary>A Unity rotation whose local axes are the given document-axis basis (right-handed).</summary>
        static Quaternion RotationFromBasis(Vector3 x, Vector3 y, Vector3 z) {
            var matrix = new Matrix4x4();
            matrix.SetColumn(0, new Vector4(x.x, x.y, x.z, 0f));
            matrix.SetColumn(1, new Vector4(y.x, y.y, y.z, 0f));
            matrix.SetColumn(2, new Vector4(z.x, z.y, z.z, 0f));
            matrix.SetColumn(3, new Vector4(0f, 0f, 0f, 1f));
            return matrix.rotation;
        }

        public static double Wrap(double value, double modulo) {
            if (modulo <= 0) return value;
            double wrapped = value % modulo;
            return wrapped < 0 ? wrapped + modulo : wrapped;
        }

        /// <summary>The clockwise plan quarter turn a saved stair rotation applies.</summary>
        static Vector2 RotateClockwise(int rotation, float x, float y) {
            switch (((rotation % 4) + 4) % 4) {
                case 1: return new Vector2(y, -x);
                case 2: return new Vector2(-x, -y);
                case 3: return new Vector2(-y, x);
                default: return new Vector2(x, y);
            }
        }

        static (Vector3 x, Vector3 y, Vector3 z) RunBasis(BandRig band) {
            var t = band.Climb.normalized;
            var docUp = new Vector3(0f, 0f, 1f);
            var side = Vector3.Cross(docUp, t).normalized;
            var normal = Vector3.Cross(t, side).normalized;
            return (t, side, normal);
        }

        /* ---------------------------------------------------------- parsing */

        sealed class Config {
            readonly JObject root;
            public Config(JObject root) { this.root = root ?? new JObject(); }
            public string Text(string key) => root[key]?.Type == JTokenType.String ? (string)root[key] : "";
            public double Number(string key, double fallback) {
                var token = root[key];
                return token != null && (token.Type == JTokenType.Integer || token.Type == JTokenType.Float) ? (double)token : fallback;
            }
            public bool Bool(string key, bool fallback = false) {
                var token = root[key];
                return token != null && token.Type == JTokenType.Boolean ? (bool)token : fallback;
            }
            public JObject Object(string key) => root[key] as JObject;
            public JToken Token(string key) => root[key];
        }

        static Config ParseConfig(string json) {
            if (string.IsNullOrEmpty(json)) return new Config(null);
            try { return new Config(JObject.Parse(json)); } catch { return new Config(null); }
        }

        sealed class StairFlight {
            public Vector3 From, To;
        }

        static List<StairFlight> ReadFlights(Config config, VerticalModuleRequest request) {
            var result = new List<StairFlight>();
            if (config.Token("flights") is JArray list) {
                foreach (var item in list) {
                    var from = item["from"];
                    var to = item["to"];
                    if (from == null || to == null) continue;
                    result.Add(new StairFlight {
                        From = new Vector3((float)from["x"], (float)from["y"], (float)from["z"]),
                        To = new Vector3((float)to["x"], (float)to["y"], (float)to["z"]),
                    });
                }
            }
            if (result.Count == 0 && request.HasEndpoints) {
                result.Add(new StairFlight {
                    From = new Vector3(request.FromX, request.FromY, request.FromZ),
                    To = new Vector3(request.ToX, request.ToY, request.ToZ),
                });
            }
            return result;
        }

        static readonly float[] CatalogueStairWidths = { .68f, 1.36f, 2.04f };

        static float StairTreadWidth(int flightCount, bool block, float width) {
            if (block || flightCount != 1) return width;
            for (int i = 0; i < CatalogueStairWidths.Length; i++) {
                if (Math.Abs(width - CatalogueStairWidths[i]) < 1e-6f)
                    return (i + 1) - 2f * StairRailProud;
            }
            return width;
        }

        static int StairRunBlocks(float width) => Mathf.Max(1, Mathf.Min(3, Mathf.RoundToInt(width + 2f * StairRailProud)));

        static bool StairOnBlockGrid(float width) => Math.Abs(width + 2f * StairRailProud - StairRunBlocks(width)) < 1e-6f;

        static List<Vector2> StairFlightSlides(List<StairFlight> flights, string style, float width, float treadWidth) {
            var slides = new List<Vector2>(flights.Count);
            for (int i = 0; i < flights.Count; i++) slides.Add(Vector2.zero);
            if (flights.Count == 0) return slides;
            if (flights.Count > 2 && string.Equals(style, "centerForward", StringComparison.Ordinal)) {
                float grid = StairOnBlockGrid(width) ? (StairRunBlocks(width) - 1) * .5f : 0f;
                for (int i = 0; i < flights.Count; i++) {
                    var delta = flights[i].To - flights[i].From;
                    float run = new Vector2(delta.x, delta.y).magnitude;
                    if (run < 1e-6f || grid == 0f) continue;
                    slides[i] = new Vector2(delta.y / run * grid, -delta.x / run * grid);
                }
                return slides;
            }
            if (flights.Count == 1) {
                float grid = StairOnBlockGrid(treadWidth) ? (StairRunBlocks(treadWidth) - 1) * .5f : 0f;
                if (grid == 0f) return slides;
                var f = flights[0];
                var lower = f.From.z <= f.To.z ? f.From : f.To;
                var upper = f.From.z <= f.To.z ? f.To : f.From;
                var delta = upper - lower;
                float run = new Vector2(delta.x, delta.y).magnitude;
                if (run < 1e-6f) return slides;
                slides[0] = new Vector2(delta.y / run * grid, -delta.x / run * grid);
                return slides;
            }
            if (flights.Count < 2) return slides;
            var first = flights[0];
            var second = flights[1];
            var firstDelta = first.To - first.From;
            float firstRun = new Vector2(firstDelta.x, firstDelta.y).magnitude;
            if (firstRun < 1e-6f) return slides;
            float ux = firstDelta.x / firstRun;
            float uy = firstDelta.y / firstRun;
            float grid2 = StairOnBlockGrid(width) ? (StairRunBlocks(width) - 1) * .5f : 0f;
            var secondDelta = second.To - second.From;
            float dot = secondDelta.x * ux + secondDelta.y * uy;
            if (Math.Abs(dot) < 1e-6f) {
                float hand = secondDelta.x * uy - secondDelta.y * ux >= 0f ? 1f : -1f;
                slides[0] = new Vector2(uy * grid2 * hand, -ux * grid2 * hand);
                for (int i = 1; i < flights.Count; i++) {
                    var pd = flights[i - 1].To - flights[i - 1].From;
                    float len = new Vector2(pd.x, pd.y).magnitude;
                    if (len < 1e-6f) continue;
                    slides[i] = new Vector2(pd.x / len * grid2, pd.y / len * grid2);
                }
                return slides;
            }
            float rx = second.From.x - first.From.x;
            float ry = second.From.y - first.From.y;
            float across = rx * -uy + ry * ux;
            float offset = Math.Abs(across);
            float slide = StairReturnSlide(offset, width);
            float side = across == 0f ? 0f : across > 0f ? -1f : 1f;
            slides[0] = new Vector2(uy * grid2, -ux * grid2);
            for (int i = 1; i < flights.Count; i++) {
                slides[i] = (i % 2 == 1)
                    ? new Vector2(uy * grid2 - uy * side * slide, -ux * grid2 + ux * side * slide)
                    : new Vector2(uy * grid2, -ux * grid2);
            }
            return slides;
        }

        static float StairReturnSlide(float offset, float width) {
            float gap = width + 2f * StairRailProud;
            float step = offset - gap;
            float limit = Mathf.Max(0f, width * .5f - .25f);
            return Mathf.Max(0f, Mathf.Min(step, limit));
        }

        static Vector2Int StairWallSides(Func<int, int, int, bool> solid, Vector3 low, Vector3 high, float width, Vector2 slide) {
            var none = Vector2Int.zero;
            var delta = high - low;
            float run = new Vector2(delta.x, delta.y).magnitude;
            float rise = delta.z;
            if (run < 1e-6f || rise < 1e-3f) return none;
            float ux = delta.x / run, uy = delta.y / run;
            if (Math.Abs(Math.Abs(ux) + Math.Abs(uy) - 1f) > 1e-6f) return none;
            float half = width * .5f;
            float reach = half + StairRailProud;
            bool acrossX = ux == 0f;
            float right = acrossX ? uy : -ux;
            int probes = Mathf.Max(1, Mathf.RoundToInt(run));
            bool leftWall = true, rightWall = true;
            for (int i = 0; i < probes && (leftWall || rightWall); i++) {
                float cx = low.x + ux * i;
                float cy = low.y + uy * i;
                float along = acrossX ? cy : cx;
                float treadZ = low.z + 1f + ((i + .5f) / run) * rise;
                int zTread = Mathf.FloorToInt(Mathf.Min(treadZ + 1e-9f, high.z));
                // Wall-mounted handrails attach at 0.70 m and 0.90 m above the treads (upper bracket at +0.835 m).
                // Probe both the tread course and the upper bracket course so a pit wall stopping at the upper
                // floor slab (`high.z`) without a wall above it (`high.z + 1`) never produces floating wall brackets.
                int zRail = Mathf.FloorToInt(treadZ + .835f + 1e-9f);
                float centre = acrossX ? cx + .5f + slide.x : cy + .5f + slide.y;
                int lo = Mathf.CeilToInt(centre - half - .5f);
                int hi = Mathf.FloorToInt(centre + half - .5f);
                bool ProbeAt(int side, int z) {
                    float a = centre + side * right * half;
                    float b = centre + side * right * reach;
                    for (int k = Mathf.FloorToInt(Mathf.Min(a, b)); k <= Mathf.CeilToInt(Mathf.Max(a, b)) - 1; k++) {
                        if (k >= lo && k <= hi) continue;
                        if (!solid(acrossX ? k : (int)along, acrossX ? (int)along : k, z)) return false;
                    }
                    int outer = side * right > 0 ? hi + 1 : lo - 1;
                    return solid(acrossX ? outer : (int)along, acrossX ? (int)along : outer, z);
                }
                bool Probe(int side) => ProbeAt(side, zTread) && (zRail == zTread || ProbeAt(side, zRail));
                rightWall = rightWall && Probe(1);
                leftWall = leftWall && Probe(-1);
            }
            return new Vector2Int(leftWall ? 1 : 0, rightWall ? 1 : 0);
        }

        struct Shape { public double x0, y0, x1, y1, z; }

        static bool IsQuarterTurnAt(List<StairFlight> flights, int index) {
            if (index < 0 || index + 1 >= flights.Count) return false;
            var d0 = flights[index].To - flights[index].From;
            var d1 = flights[index + 1].To - flights[index + 1].From;
            return Math.Abs(d0.x * d1.x + d0.y * d1.y) < 1e-6f;
        }

        static Shape LandingShape(List<StairFlight> flights, List<Vector2> slides, string style, float savedWidth, float treadWidth, int index) {
            if (IsQuarterTurnAt(flights, index)) {
                var corner = flights[index].To;
                int lanes = StairOnBlockGrid(savedWidth) ? StairRunBlocks(savedWidth) : 1;
                var slide = index + 1 < slides.Count ? slides[index + 1] : Vector2.zero;
                var out2 = flights[index + 1];
                bool alongX = Math.Abs(out2.To.x - out2.From.x) > 1e-6f;
                int ux = Math.Sign(out2.To.x - out2.From.x);
                int uy = Math.Sign(out2.To.y - out2.From.y);
                int reach = Mathf.RoundToInt(alongX ? Mathf.Abs(out2.From.x - corner.x) : Mathf.Abs(out2.From.y - corner.y)) + 1;
                int depth = index == 0 ? reach : Math.Max(reach, lanes);
                int dir = index == 0 ? 1 : -1;
                float centre = (alongX ? corner.y : corner.x) + .5f + (alongX ? slide.y : slide.x);
                double lo = centre - treadWidth * .5f;
                double hi = centre + treadWidth * .5f;
                int minRun = int.MaxValue, maxRun = int.MinValue;
                for (int along = 0; along < depth; along++) {
                    int c = Mathf.RoundToInt(alongX ? corner.x + dir * ux * along : corner.y + dir * uy * along);
                    if (c < minRun) minRun = c;
                    if (c > maxRun) maxRun = c;
                }
                double a0 = minRun, a1 = maxRun + 1;
                return alongX
                    ? new Shape { x0 = a0, y0 = lo, x1 = a1, y1 = hi, z = corner.z }
                    : new Shape { x0 = lo, y0 = a0, x1 = hi, y1 = a1, z = corner.z };
            }
            var a = flights[index].To;
            var b = flights[index + 1].From;
            float ax = a.x + .5f + (index < slides.Count ? slides[index].x : 0f);
            float ay = a.y + .5f + (index < slides.Count ? slides[index].y : 0f);
            float bx = b.x + .5f + (index + 1 < slides.Count ? slides[index + 1].x : 0f);
            float by = b.y + .5f + (index + 1 < slides.Count ? slides[index + 1].y : 0f);
            float cx = (ax + bx) * .5f, cy = (ay + by) * .5f;
            bool alignedForward = string.Equals(style, "centerForward", StringComparison.Ordinal);
            bool acrossX = Math.Abs(a.x - b.x) > 1e-6f || (alignedForward && Math.Abs(flights[index].From.x - a.x) < 1e-6f);
            bool acrossY = Math.Abs(a.y - b.y) > 1e-6f || (alignedForward && Math.Abs(flights[index].From.y - a.y) < 1e-6f);
            bool corner2 = !acrossX && !acrossY;
            float sx = acrossX ? Math.Abs(bx - ax) + savedWidth : corner2 ? savedWidth : 1f;
            float sy = acrossY ? Math.Abs(by - ay) + savedWidth : corner2 ? savedWidth : 1f;
            return new Shape { x0 = cx - sx * .5f, y0 = cy - sy * .5f, x1 = cx + sx * .5f, y1 = cy + sy * .5f, z = a.z };
        }

        struct StairLandingWalls { public bool n, s, w, e; }

        static StairLandingWalls LandingWalls(List<StairFlight> flights, int index, Shape shape, Func<int, int, int, bool> solid) {
            int z = Mathf.FloorToInt((float)shape.z);
            var xs = new List<int>();
            for (int k = Mathf.FloorToInt((float)shape.x0); k < Mathf.CeilToInt((float)shape.x1); k++) xs.Add(k);
            var ys = new List<int>();
            for (int k = Mathf.FloorToInt((float)shape.y0); k < Mathf.CeilToInt((float)shape.y1); k++) ys.Add(k);
            int west = Mathf.FloorToInt((float)shape.x0 - 1f);
            int east = Mathf.CeilToInt((float)shape.x1);
            int south = Mathf.FloorToInt((float)shape.y0 - 1f);
            int north = Mathf.CeilToInt((float)shape.y1);
            bool everyX(int x) { for (int i = 0; i < ys.Count; i++) if (!solid(x, ys[i], z)) return false; return ys.Count > 0; }
            bool everyY(int y) { for (int i = 0; i < xs.Count; i++) if (!solid(xs[i], y, z)) return false; return xs.Count > 0; }
            return new StairLandingWalls { w = everyX(west), e = everyX(east), s = everyY(south), n = everyY(north) };
        }

        static bool WallOf(StairLandingWalls walls, string edge) {
            switch (edge) {
                case "n": return walls.n;
                case "s": return walls.s;
                case "w": return walls.w;
                case "e": return walls.e;
                default: return false;
            }
        }

        static void AttachEdge(HashSet<string> attached, Vector3 from, Vector3 to) {
            float dx = to.x - from.x, dy = to.y - from.y;
            attached.Add(Math.Abs(dx) >= Math.Abs(dy) ? (dx > 0 ? "e" : "w") : (dy > 0 ? "n" : "s"));
        }

        static BandRig BandGeometry(Vector3Int from, Vector3Int to, float inclineDegrees, float widthBlocks, bool escalator,
            IReadOnlyList<ModuleFacts> neighbours = null) {
            float dx = to.x - from.x, dy = to.y - from.y;
            float horizontal = new Vector2(dx, dy).magnitude;
            if (horizontal < 1e-6f) return null;
            float liftFrom = (float)StationRampOpenings.ExitLandingHeight(neighbours, from.x, from.y, from.z);
            float liftTo = (float)StationRampOpenings.ExitLandingHeight(neighbours, to.x, to.y, to.z);
            float rise = (to.z + liftTo) - (from.z + liftFrom);
            float angle = Mathf.Abs(inclineDegrees) < 1e-6f ? 0f : inclineDegrees * Mathf.Deg2Rad;
            float inset = 0f;
            if (escalator && angle > 1e-6f && Math.Abs(rise) > 1e-6f)
                inset = Mathf.Max(0f, (horizontal - Math.Abs(rise) / Mathf.Tan(angle)) * .5f);
            // `escalatorRun`: order low/high first so a descending wide run shifts to the same lanes as an ascending one.
            bool lowerFirst = from.z != to.z ? from.z < to.z : (from.x != to.x ? from.x < to.x : from.y < to.y);
            var lowCell = lowerFirst ? from : to;
            var highCell = lowerFirst ? to : from;
            float half = (widthBlocks - 1f) * .5f / horizontal;
            float shiftX = (highCell.y - lowCell.y) * half;
            float shiftY = -(highCell.x - lowCell.x) * half;
            float ux = dx / horizontal, uy = dy / horizontal;
            float fromX = from.x + .5f + shiftX + ux * inset;
            float fromY = from.y + .5f + shiftY + uy * inset;
            float toX = to.x + .5f + shiftX - ux * inset;
            float toY = to.y + .5f + shiftY - uy * inset;
            var a = new Vector3(fromX, fromY, from.z + 1f + liftFrom);
            var b = new Vector3(toX, toY, to.z + 1f + liftTo);
            float length = (b - a).magnitude;
            if (length < 1e-4f) return null;
            var t = (b - a) / length;
            bool ascends = b.z >= a.z;
            var lower = ascends ? a : b;
            var upper = ascends ? b : a;
            var climb = ascends ? t : -t;
            float runPerMetre = new Vector2(climb.x, climb.y).magnitude;
            if (runPerMetre < 1e-6f) return null;
            float flatLength = EscalatorFlatLength + inset;
            float flat = flatLength / runPerMetre;
            float chain = length + 2f * flat;
            int count = Mathf.Max(4, Mathf.RoundToInt(chain / EscalatorStepPitch));
            float pitch = chain / count;
            float stepRise = Mathf.Max(.05f, climb.z * pitch);
            float stepRun = Mathf.Max(.05f, runPerMetre * pitch);
            bool wideShell = escalator && widthBlocks >= 2f;
            bool tripleShell = escalator && widthBlocks >= 2.5f;
            float bodyWidth = wideShell ? widthBlocks - EscalatorWideBodyInset : EscalatorBalustradeSpacing + (widthBlocks - 1f);
            float bandWidth = wideShell
                ? widthBlocks - (tripleShell ? EscalatorTripleBandInset : EscalatorWideBandInset)
                : EscalatorBandBase + (widthBlocks - 1f) - 2f * EscalatorSkirtInset;
            float railWidth = wideShell
                ? widthBlocks - (tripleShell ? EscalatorTripleBalustradeInset : EscalatorWideBalustradeInset)
                : bodyWidth - 2f * EscalatorSkirtInset;
            return new BandRig {
                A = a, B = b, Lower = lower, Upper = upper, Climb = climb,
                Length = length, InclineLength = length, RunPerMetre = runPerMetre, FlatLength = flatLength, Flat = flat,
                ChainLength = chain, Pitch = pitch, StepRise = stepRise, StepRun = stepRun, Count = count,
                InclineDegrees = inclineDegrees, WidthBlocks = widthBlocks, BodyWidth = bodyWidth,
                BandWidth = bandWidth, RailWidth = railWidth,
                AuthoredHorizontal = horizontal, AuthoredRise = Mathf.Abs(to.z - from.z),
                ExitLift = Mathf.Max(liftFrom, liftTo),
                YawDegrees = Mathf.Atan2(climb.y, climb.x) * Mathf.Rad2Deg,
                PrefabYawDegrees = Mathf.Atan2(-climb.y, climb.x) * Mathf.Rad2Deg,
                TravelSign = ascends ? 1f : -1f,
                WideShell = wideShell,
            };
        }

        static Mesh BuildTreadMesh(BandRig band, bool detailed = true) {
            var mesh = new Mesh { name = "escalator tread", subMeshCount = 2 };
            var vertices = new List<Vector3>(48);
            var uvs = new List<Vector2>(48);
            var steelTris = new List<int>(36);
            var nosingTris = new List<int>(36);
            if (detailed)
                AppendGroovedRunPlate(vertices, steelTris, uvs, Vector3.zero, band.StepRun * 1.02f, band.BandWidth, .06f, .008f, Quaternion.identity);
            else
                AppendRunBox(vertices, steelTris, uvs, new Vector3(0f, 0f, -.03f),
                    new Vector3(band.StepRun * 1.02f, band.BandWidth, .06f), Quaternion.identity);
            AppendRunBox(vertices, nosingTris, uvs, new Vector3(-band.StepRun * .5f + .009f, 0f, .001f),
                new Vector3(.016f, band.BandWidth, .003f), Quaternion.identity);
            mesh.SetVertices(vertices);
            mesh.SetUVs(0, uvs);
            mesh.SetTriangles(steelTris, 0);
            mesh.SetTriangles(nosingTris, 1);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }

        static Mesh BuildRiserMesh(BandRig band, bool detailed = true) {
            var mesh = new Mesh { name = "escalator riser" };
            var vertices = new List<Vector3>(24);
            var triangles = new List<int>(36);
            var uvs = new List<Vector2>(24);
            if (detailed)
                AppendGroovedRunPlate(vertices, triangles, uvs, new Vector3(band.StepRun * .5f - .025f, 0f, band.StepRise * .5f),
                    band.StepRise, band.BandWidth, .05f, .006f, Quaternion.AngleAxis(-90f, Vector3.up));
            else
                AppendRunBox(vertices, triangles, uvs, new Vector3(band.StepRun * .5f, 0f, band.StepRise * .5f),
                    new Vector3(.05f, band.BandWidth, band.StepRise), Quaternion.identity);
            mesh.SetVertices(vertices);
            mesh.SetUVs(0, uvs);
            mesh.SetTriangles(triangles, 0);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }

        static void AppendGroovedSurface(float length, float width, float relief, Action<Vector3, Vector3, Vector3, Vector3> quad, float pitch = .023f) {
            int count = Mathf.Max(1, Mathf.RoundToInt(width / pitch));
            float spacing = width / count;
            float x = length * .5f;
            var profile = new[] { new Vector2(0f, 0f), new Vector2(.55f, 0f),
                new Vector2(.73f, -relief), new Vector2(.84f, -relief), new Vector2(1f, 0f) };
            for (int rib = 0; rib < count; rib++) {
                float y = -width * .5f + rib * spacing;
                for (int i = 1; i < profile.Length; i++) {
                    var a = profile[i - 1];
                    var b = profile[i];
                    float ya = y + a.x * spacing, yb = y + b.x * spacing;
                    quad(new Vector3(-x, ya, a.y), new Vector3(x, ya, a.y),
                        new Vector3(x, yb, b.y), new Vector3(-x, yb, b.y));
                }
            }
        }

        static void AppendGroovedRunPlate(List<Vector3> vertices, List<int> triangles, List<Vector2> uvs,
            Vector3 centre, float length, float width, float depth, float relief, Quaternion rotation) {
            float backing = relief + .0005f;
            AppendRunBox(vertices, triangles, uvs, centre + rotation * new Vector3(0f, 0f, -(depth + backing) * .5f),
                new Vector3(length, width, depth - backing), rotation);
            AppendGroovedSurface(length, width, relief, (a, b, c, d) => {
                int i = vertices.Count;
                foreach (var point in new[] { a, b, c, d }) {
                    vertices.Add(Doc(centre + rotation * point));
                    uvs.Add(new Vector2(point.x / length + .5f, point.y / width + .5f));
                }
                // StationCoordinates reflects the document basis.
                triangles.Add(i); triangles.Add(i + 2); triangles.Add(i + 1);
                triangles.Add(i); triangles.Add(i + 3); triangles.Add(i + 2);
            });
        }

        /// <summary>
        /// Append a box authored in the run frame (x along the run, y across, z up) as Unity
        /// local vertices. As with <see cref="PartMesh.Box"/> the edges are mapped through the
        /// document-to-Unity mirror first and the winding is derived from the corners, so the
        /// escalator tread and riser faces are single-wound and flat (RCA 15 §3).
        /// </summary>
        static void AppendRunBox(List<Vector3> vertices, List<int> triangles, List<Vector2> uvs, Vector3 centre, Vector3 size, Quaternion rotation) {
            BoxFaces.AppendUv(vertices, triangles, uvs, Doc(centre),
                Doc(rotation * new Vector3(size.x, 0f, 0f)),
                Doc(rotation * new Vector3(0f, size.y, 0f)),
                Doc(rotation * new Vector3(0f, 0f, size.z)));
        }

        static Transform NewMeshObject(string name, Transform parent, Mesh mesh, Material material) {
            var go = new GameObject(name, typeof(MeshFilter), typeof(MeshRenderer));
            go.transform.SetParent(parent, false);
            go.GetComponent<MeshFilter>().sharedMesh = mesh;
            var renderer = go.GetComponent<MeshRenderer>();
            renderer.sharedMaterial = material;
            return go.transform;
        }

        static Transform NewMeshObject(string name, Transform parent, Mesh mesh, Material[] materials) {
            var go = new GameObject(name, typeof(MeshFilter), typeof(MeshRenderer));
            go.transform.SetParent(parent, false);
            go.GetComponent<MeshFilter>().sharedMesh = mesh;
            var renderer = go.GetComponent<MeshRenderer>();
            renderer.sharedMaterials = materials;
            return go.transform;
        }

        static Transform NewAnchor(Transform parent, string name, Vector3 documentPoint, Quaternion rotation) {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            go.transform.SetPositionAndRotation(StationCoordinates.Point(documentPoint), rotation);
            return go.transform;
        }



        /* ------------------------------------------------------ lift helpers */

        static List<double> LiftStops(int fromZ, int toZ, List<double> rises) {
            var stops = new List<double> { fromZ };
            double z = fromZ;
            bool risesValid = rises.Count > 0;
            double sum = 0;
            for (int i = 0; i < rises.Count; i++) { if (rises[i] <= 0) risesValid = false; sum += rises[i]; }
            if (risesValid && Math.Abs(sum - (toZ - fromZ)) > 1e-6) risesValid = false;
            if (!risesValid) {
                rises = new List<double>();
                double left = toZ - fromZ;
                while (left > 1e-6) { double rise = Math.Min(LiftStep, left); rises.Add(rise); left -= rise; }
            }
            for (int i = 0; i < rises.Count; i++) {
                z += rises[i];
                if (z > toZ + 1e-6) break;
                stops.Add(z);
            }
            if (Math.Abs(stops[stops.Count - 1] - toZ) > 1e-6) stops.Add(toZ);
            return stops;
        }

        static List<int> LiftLevels(int fromZ, List<double> rises) {
            var levels = new List<int> { fromZ };
            int z = fromZ;
            for (int i = 0; i + 1 < rises.Count; i++) {
                z += (int)Math.Round(rises[i]);
                levels.Add(z);
            }
            return levels;
        }

        static bool ServesSide(JObject doors, int level, bool back) {
            if (doors == null) return !back;
            var token = doors[level.ToString(CultureInfo.InvariantCulture)];
            string side = token != null && token.Type == JTokenType.String ? (string)token : "front";
            if (side == "both") return true;
            if (side == "none") return false;
            return back ? side == "back" : side == "front";
        }

        static bool LandingFloor(Func<int, int, int, bool> solid, int x, int y, int size, int rotation, int level, bool back) {
            for (int lane = 0; lane < size; lane++) {
                var cell = LandingCell(x, y, size, rotation, level, back, lane);
                if (solid(cell.x, cell.y, level) && !solid(cell.x, cell.y, level + 1)) return true;
            }
            return false;
        }

        /// <summary>One landing-row cell (source <c>liftLandingRows</c>, one cell per plan column).</summary>
        static Vector2Int LandingCell(int x, int y, int size, int rotation, int level, bool back, int lane) {
            float half = size * .5f;
            float cx = x + half, cy = y + half;
            float front = back ? half + .5f : -(half + .5f);
            float i = lane - (size - 1) * .5f;
            var offset = RotateLocal(rotation, i, front);
            return new Vector2Int(Mathf.RoundToInt(cx + offset.x - .5f), Mathf.RoundToInt(cy + offset.y - .5f));
        }

        static Vector3 LandingAnchor(VerticalModuleRequest request, int size, int rotation, int level, bool back) {
            var cell = LandingCell(request.X, request.Y, size, rotation, level, back, 0);
            return new Vector3(cell.x + .5f, cell.y + .5f, level + 1f);
        }

        static Vector2 RotateLocal(int rotation, float i, float j) {
            switch (((rotation % 4) + 4) % 4) {
                case 1: return new Vector2(-j, i);
                case 2: return new Vector2(-i, -j);
                case 3: return new Vector2(j, -i);
                default: return new Vector2(i, j);
            }
        }

        static List<double> ReadNumbers(Config config, string key) {
            var result = new List<double>();
            var token = config.Token(key);
            if (token is JArray array) {
                foreach (var item in array) {
                    if (item.Type == JTokenType.Integer || item.Type == JTokenType.Float) result.Add((double)item);
                }
            }
            return result;
        }
    }

    /// <summary>
    /// Shared GPU-instanced renderer for every escalator and moving-walkway step band in one
    /// station world. Replaces ~100 per-step <see cref="MeshRenderer"/>s and ~100 step
    /// <see cref="GameObject"/>s per escalator with batched <see cref="Graphics.DrawMeshInstanced"/>
    /// calls grouped by <c>(mesh, submesh, material, layer, sectionPlane)</c> and chunked to
    /// <see cref="MaxInstancesPerDraw"/> (1023) matrices per draw call.
    ///
    /// Visibility (<c>Base</c> / <c>Ghost</c> / <c>Clear</c> / <c>Hidden</c>) and section
    /// clipping are driven transparently by each band's single zero-triangle proxy
    /// <see cref="MeshRenderer"/> under its <see cref="StationVisibilityTarget"/>.
    /// </summary>
    [ExecuteAlways]
    public sealed class EscalatorStepInstancedDrawer : MonoBehaviour {
        public const int MaxInstancesPerDraw = 1023;

        static readonly int SectionClipId = Shader.PropertyToID("_SectionClip");
        static readonly int SectionPlaneId = Shader.PropertyToID("_SectionPlane");

        public struct DrawBucketSnapshot {
            public Mesh Mesh;
            public int SubmeshIndex;
            public Material Material;
            public int Layer;
            public bool HasSection;
            public Vector4 SectionPlane;
            public int Count;
        }

        sealed class DrawBucket {
            public Mesh Mesh;
            public int SubmeshIndex;
            public Material Material;
            public int Layer;
            public bool HasSection;
            public Vector4 SectionPlane;
            public Matrix4x4[] Buffer = new Matrix4x4[256];
            public int Count;

            public void Reset(Mesh mesh, int submeshIndex, Material material, int layer, bool hasSection, Vector4 sectionPlane) {
                Mesh = mesh;
                SubmeshIndex = submeshIndex;
                Material = material;
                Layer = layer;
                HasSection = hasSection;
                SectionPlane = sectionPlane;
                Count = 0;
            }

            public void Append(Matrix4x4[] source, int count) {
                if (count <= 0) return;
                int needed = Count + count;
                if (needed > Buffer.Length) {
                    int nextCap = Buffer.Length;
                    while (nextCap < needed) nextCap *= 2;
                    Array.Resize(ref Buffer, nextCap);
                }
                Array.Copy(source, 0, Buffer, Count, count);
                Count = needed;
            }
        }

        readonly List<VerticalModuleView> bands = new List<VerticalModuleView>(64);
        readonly HashSet<VerticalModuleView> bandSet = new HashSet<VerticalModuleView>();
        readonly List<DrawBucket> buckets = new List<DrawBucket>(16);
        readonly List<Material> scratchMaterials = new List<Material>(4);
        readonly Plane[] frustumPlanes = new Plane[6];
        readonly Matrix4x4[] submitChunk = new Matrix4x4[MaxInstancesPerDraw];
        MaterialPropertyBlock scratchBlock;
        MaterialPropertyBlock submitBlock;
        int activeBucketCount;

        static readonly List<EscalatorStepInstancedDrawer> ActiveDrawerList = new List<EscalatorStepInstancedDrawer>(4);
        public static IReadOnlyList<EscalatorStepInstancedDrawer> ActiveDrawers => ActiveDrawerList;
        readonly Dictionary<VerticalModuleView, int> globalSubmitFrameByBand = new Dictionary<VerticalModuleView, int>(64);

        void OnEnable() {
            if (!ActiveDrawerList.Contains(this)) ActiveDrawerList.Add(this);
        }

        void OnDisable() {
            ActiveDrawerList.Remove(this);
        }

        public bool PauseDuringExplodedView = true;
        public int RegisteredBandCount => bands.Count;
        public int ActiveBucketCount => activeBucketCount;
        public int LastDrawCallCount { get; private set; }
        public int LastTreadInstanceCount { get; private set; }
        public int LastRiserInstanceCount { get; private set; }
        public int LastVisibleBandCount { get; private set; }
        public int LastCulledBandCount { get; private set; }

        public static EscalatorStepInstancedDrawer EnsureFor(Transform root) {
            if (root == null) return null;
            return root.GetComponent<EscalatorStepInstancedDrawer>() ??
                root.gameObject.AddComponent<EscalatorStepInstancedDrawer>();
        }

        public void Register(VerticalModuleView view) {
            if (view == null || view.Band == null) return;
            if (view.RegisteredDrawer != null && !ReferenceEquals(view.RegisteredDrawer, this)) {
                view.RegisteredDrawer.Unregister(view);
            }
            if (bandSet.Add(view)) {
                bands.Add(view);
                view.RegisteredDrawer = this;
            }
        }

        public void Unregister(VerticalModuleView view) {
            if (view == null) return;
            if (bandSet.Remove(view)) {
                bands.Remove(view);
            }
            if (ReferenceEquals(view.RegisteredDrawer, this)) {
                view.RegisteredDrawer = null;
            }
        }

        public void Clear() {
            for (int i = 0; i < bands.Count; i++) {
                var view = bands[i];
                if (view != null && ReferenceEquals(view.RegisteredDrawer, this)) {
                    view.RegisteredDrawer = null;
                }
            }
            bands.Clear();
            bandSet.Clear();
            globalSubmitFrameByBand.Clear();
            activeBucketCount = 0;
            LastDrawCallCount = 0;
            LastTreadInstanceCount = 0;
            LastRiserInstanceCount = 0;
            LastVisibleBandCount = 0;
            LastCulledBandCount = 0;
        }

        void OnDestroy() => Clear();

        void LateUpdate() {
            if (!Application.isPlaying) return;
            if (PauseDuringExplodedView && StationExplodedView.IsStandaloneActive) return;
            long escT0 = StationBenchmarkRecorder.IsBreakdownProfiling ? System.Diagnostics.Stopwatch.GetTimestamp() : 0;
            var cam = StationViewFeature.Active?.viewCamera ?? Camera.main;
            Submit(cam, submitToGpu: true);
            if (escT0 != 0) StationBenchmarkRecorder.RecordEscalatorTicks(System.Diagnostics.Stopwatch.GetTimestamp() - escT0);
        }

        /// <summary>Build the per-material draw buckets without submitting GPU draw calls (for deterministic tests).</summary>
        public void CollectDrawBuckets(Camera cullCamera = null) => Submit(cullCamera, submitToGpu: false);

        /// <summary>Build and immediately submit GPU draw calls.</summary>
        public void SubmitNow(Camera cullCamera = null, bool restrictToCamera = false, bool skipGlobalSubmittedThisFrame = false) =>
            Submit(cullCamera, submitToGpu: true, restrictToCamera: restrictToCamera, skipGlobalSubmittedThisFrame: skipGlobalSubmittedThisFrame);

        public bool TryGetBucket(int index, out DrawBucketSnapshot snapshot) {
            if (index < 0 || index >= activeBucketCount) {
                snapshot = default;
                return false;
            }
            var b = buckets[index];
            snapshot = new DrawBucketSnapshot {
                Mesh = b.Mesh,
                SubmeshIndex = b.SubmeshIndex,
                Material = b.Material,
                Layer = b.Layer,
                HasSection = b.HasSection,
                SectionPlane = b.SectionPlane,
                Count = b.Count,
            };
            return true;
        }

        public int CopyBucketMatrices(int index, Matrix4x4[] destination) {
            if (index < 0 || index >= activeBucketCount || destination == null) return 0;
            var b = buckets[index];
            int count = Math.Min(b.Count, destination.Length);
            if (count > 0) Array.Copy(b.Buffer, 0, destination, 0, count);
            return count;
        }

        void Submit(Camera cullCamera, bool submitToGpu, bool restrictToCamera = false, bool skipGlobalSubmittedThisFrame = false) {
            Camera drawCamera = restrictToCamera ? cullCamera : null;
            int currentFrame = Time.frameCount;
            activeBucketCount = 0;
            if (!skipGlobalSubmittedThisFrame) {
                LastDrawCallCount = 0;
                LastTreadInstanceCount = 0;
                LastRiserInstanceCount = 0;
                LastVisibleBandCount = 0;
                LastCulledBandCount = 0;
            }
            if (bands.Count == 0) return;

            bool hasFrustum = cullCamera != null;
            if (hasFrustum) GeometryUtility.CalculateFrustumPlanes(cullCamera, frustumPlanes);

            for (int i = bands.Count - 1; i >= 0; i--) {
                var view = bands[i];
                if (view == null || view.Band == null || view.BandGroup == null || view.BandProxyRenderer == null) {
                    if (view != null) {
                        bandSet.Remove(view);
                        globalSubmitFrameByBand.Remove(view);
                        if (ReferenceEquals(view.RegisteredDrawer, this)) view.RegisteredDrawer = null;
                    }
                    bands.RemoveAt(i);
                    continue;
                }

                if (skipGlobalSubmittedThisFrame &&
                    globalSubmitFrameByBand.TryGetValue(view, out int submittedFrame) &&
                    submittedFrame == currentFrame) {
                    continue;
                }

                var proxyRenderer = view.BandProxyRenderer;
                var groupGo = view.BandGroup.gameObject;
                if (!groupGo.activeInHierarchy || !proxyRenderer.enabled) continue;

                if (!view.EnsureBandWorldBounds(out var worldBounds)) continue;
                if (hasFrustum && !GeometryUtility.TestPlanesAABB(frustumPlanes, worldBounds)) {
                    if (!skipGlobalSubmittedThisFrame) LastCulledBandCount++;
                    continue;
                }

                if (submitToGpu && !restrictToCamera) globalSubmitFrameByBand[view] = currentFrame;
                if (!skipGlobalSubmittedThisFrame) LastVisibleBandCount++;
                view.EnsureBandWorldMatrices();
                if (view.WorldTreadCount <= 0 && view.WorldRiserCount <= 0) continue;

                scratchMaterials.Clear();
                proxyRenderer.GetSharedMaterials(scratchMaterials);
                Material steelMat = scratchMaterials.Count > 0 ? scratchMaterials[0] : view.BandRiserMaterial;
                Material warmMat = scratchMaterials.Count > 1 ? scratchMaterials[1] : steelMat;
                if (steelMat == null && warmMat == null) continue;

                bool hasSection = false;
                Vector4 sectionPlane = Vector4.zero;
                bool supportsSection = (steelMat != null && steelMat.HasProperty(SectionClipId)) ||
                    (warmMat != null && warmMat.HasProperty(SectionClipId));
                if (supportsSection && proxyRenderer.HasPropertyBlock()) {
                    scratchBlock ??= new MaterialPropertyBlock();
                    proxyRenderer.GetPropertyBlock(scratchBlock);
                    if (scratchBlock.GetFloat(SectionClipId) > 0.5f) {
                        hasSection = true;
                        sectionPlane = scratchBlock.GetVector(SectionPlaneId);
                    }
                }

                int layer = groupGo.layer;
                var treadMesh = view.BandTreadMesh;
                if (view.WorldTreadCount > 0 && treadMesh != null) {
                    if (steelMat != null) {
                        AppendToBucket(treadMesh, 0, steelMat, layer, hasSection, sectionPlane, view.WorldTreadMatrices, view.WorldTreadCount);
                    }
                    if (treadMesh.subMeshCount > 1 && warmMat != null) {
                        AppendToBucket(treadMesh, 1, warmMat, layer, hasSection, sectionPlane, view.WorldTreadMatrices, view.WorldTreadCount);
                    }
                    LastTreadInstanceCount += view.WorldTreadCount;
                }

                var riserMesh = view.BandRiserMesh;
                if (view.WorldRiserCount > 0 && riserMesh != null && steelMat != null) {
                    AppendToBucket(riserMesh, 0, steelMat, layer, hasSection, sectionPlane, view.WorldRiserMatrices, view.WorldRiserCount);
                    LastRiserInstanceCount += view.WorldRiserCount;
                }
            }

            if (!submitToGpu || activeBucketCount == 0) return;

            bool supportsInstancing = SystemInfo.supportsInstancing;
            const UnityEngine.Rendering.ShadowCastingMode shadowMode = UnityEngine.Rendering.ShadowCastingMode.Off;

            for (int b = 0; b < activeBucketCount; b++) {
                var bucket = buckets[b];
                if (bucket.Count <= 0 || bucket.Mesh == null || bucket.Material == null) continue;
                var mat = bucket.Material;
                if (!mat.enableInstancing) mat.enableInstancing = true;

                MaterialPropertyBlock block = null;
                if (bucket.HasSection) {
                    submitBlock ??= new MaterialPropertyBlock();
                    submitBlock.Clear();
                    submitBlock.SetVector(SectionPlaneId, bucket.SectionPlane);
                    submitBlock.SetFloat(SectionClipId, 1f);
                    block = submitBlock;
                }

                if (supportsInstancing) {
                    if (bucket.Count <= MaxInstancesPerDraw) {
                        Graphics.DrawMeshInstanced(bucket.Mesh, bucket.SubmeshIndex, mat,
                            bucket.Buffer, bucket.Count, block, shadowMode, true, bucket.Layer, drawCamera);
                        LastDrawCallCount++;
                    } else {
                        for (int offset = 0; offset < bucket.Count; offset += MaxInstancesPerDraw) {
                            int len = Math.Min(MaxInstancesPerDraw, bucket.Count - offset);
                            Array.Copy(bucket.Buffer, offset, submitChunk, 0, len);
                            Graphics.DrawMeshInstanced(bucket.Mesh, bucket.SubmeshIndex, mat,
                                submitChunk, len, block, shadowMode, true, bucket.Layer, drawCamera);
                            LastDrawCallCount++;
                        }
                    }
                } else {
                    for (int k = 0; k < bucket.Count; k++) {
                        Graphics.DrawMesh(bucket.Mesh, bucket.Buffer[k], mat, bucket.Layer,
                            drawCamera, bucket.SubmeshIndex, block, shadowMode, true);
                        LastDrawCallCount++;
                    }
                }
            }
        }

        void AppendToBucket(Mesh mesh, int submeshIndex, Material material, int layer,
            bool hasSection, Vector4 sectionPlane, Matrix4x4[] matrices, int count) {
            for (int i = 0; i < activeBucketCount; i++) {
                var existing = buckets[i];
                if (ReferenceEquals(existing.Mesh, mesh) &&
                    existing.SubmeshIndex == submeshIndex &&
                    ReferenceEquals(existing.Material, material) &&
                    existing.Layer == layer &&
                    existing.HasSection == hasSection &&
                    (!hasSection || existing.SectionPlane == sectionPlane)) {
                    existing.Append(matrices, count);
                    return;
                }
            }
            DrawBucket bucket;
            if (activeBucketCount < buckets.Count) {
                bucket = buckets[activeBucketCount];
            } else {
                bucket = new DrawBucket();
                buckets.Add(bucket);
            }
            activeBucketCount++;
            bucket.Reset(mesh, submeshIndex, material, layer, hasSection, sectionPlane);
            bucket.Append(matrices, count);
        }
    }

    /// <summary>
    /// The station-world renderer for stairs, escalators, walkways and lifts
    /// (<see cref="IStationViewRenderer"/>). It loops the committed document's four
    /// vertical types, resolves each through <c>ModuleViews.Resolve</c> /
    /// <c>RuntimeCatalogue</c>, builds the view with <see cref="VerticalModuleViews.TryBuild"/>
    /// and registers one record per module by stable id. Records it cannot build are
    /// reported, never replaced with a box.
    ///
    /// The host is expected to reuse renderer singletons across staged worlds (the old
    /// world's <c>Release()</c> runs after the new world's <c>Build()</c>), so every
    /// built view is owned by the <see cref="StationWorldView"/> that produced it and a
    /// release only drops worlds that are already disposed.
    ///
    /// The role is <c>vertical</c>: the lead's generic module renderer already claims
    /// <c>modules</c> and <see cref="StationRenderers"/> keeps one renderer per role.
    /// </summary>
    public sealed class VerticalModuleRenderer : IStationViewRenderer, IStationLocalViewRenderer {
        public const string RoleName = "vertical";

        sealed class WorldState {
            public StationWorldView World;
            public readonly List<VerticalModuleView> Views = new List<VerticalModuleView>();
            public readonly Dictionary<string, VerticalModuleView> ById = new Dictionary<string, VerticalModuleView>(StringComparer.Ordinal);
            public readonly Dictionary<string, HashSet<StationCellKey>> ReadCellsById =
                new Dictionary<string, HashSet<StationCellKey>>(StringComparer.Ordinal);
            public EscalatorStepInstancedDrawer Drawer;
            public VerticalModuleViews.BandStepMeshPool StepMeshPool;
            public Material[] Materials;
            public Func<int, Material> MaterialFor;
            /// <summary>
            /// The station finish library, acquired on first need: a 楼梯块 wears its saved /
            /// supporting-floor finish (plan 22 §3), which is the same library the cell mesher
            /// draws. Owned by this world, so a staged candidate never shares it with the
            /// outgoing station.
            /// </summary>
            public StationFinishLibrary Finishes;
            public Func<string, Material> FinishFor;
            public double ClockOrigin = double.NaN;

            public void EnsureStepMeshPool() {
                if (StepMeshPool == null) StepMeshPool = new VerticalModuleViews.BandStepMeshPool();
            }

            public void EnsureFinishes(Shader shader) {
                if (Finishes != null || shader == null) return;
                Finishes = StationCellRenderer.AcquireLibrary(shader);
                if (Finishes != null) FinishFor = id => Finishes.For(id);
            }

            public void EnsureMaterials(Shader shader) {
                if (shader == null || Materials != null) return;
                Materials = new Material[VerticalModuleViews.Palette.Length];
                for (int i = 0; i < Materials.Length; i++) {
                    Materials[i] = VerticalModuleViews.CreatePaletteMaterial(shader, i, "Vertical " + i);
                }
                MaterialFor = palette => Materials[Mathf.Clamp(palette, 0, Materials.Length - 1)];
            }

            public void Add(VerticalModuleView view, HashSet<StationCellKey> readCells) {
                Views.Add(view);
                ById[view.ModuleId] = view;
                if (readCells != null) ReadCellsById[view.ModuleId] = readCells;
                if (view.Band != null && Drawer != null) Drawer.Register(view);
            }

            public void Reset() {
                if (Drawer != null) Drawer.Clear();
                for (int i = 0; i < Views.Count; i++) {
                    var view = Views[i];
                    if (view == null) continue;
                    if (view.Root) VerticalModuleViews.DestroyObject(view.Root.gameObject);
                    view.Dispose();
                }
                Views.Clear();
                ById.Clear();
                ReadCellsById.Clear();
                ClockOrigin = double.NaN;
            }

            public void Dispose() {
                Reset();
                Drawer = null;
                if (StepMeshPool != null) {
                    StepMeshPool.Dispose();
                    StepMeshPool = null;
                }
                if (Materials != null) {
                    for (int i = 0; i < Materials.Length; i++) VerticalModuleViews.DestroyObject(Materials[i]);
                    Materials = null;
                    MaterialFor = null;
                }
                if (Finishes != null) {
                    Finishes.Dispose();
                    Finishes = null;
                }
                FinishFor = null;
            }
        }

        sealed class StagedVerticalDelta : IStationLocalRendererStage {
            readonly WorldState state;
            readonly HashSet<string> retiredIds;
            readonly List<(VerticalModuleView View, HashSet<StationCellKey> ReadCells)> staged;
            bool committed;

            public StagedVerticalDelta(
                WorldState state,
                HashSet<string> retiredIds,
                List<(VerticalModuleView View, HashSet<StationCellKey> ReadCells)> staged) {
                this.state = state;
                this.retiredIds = retiredIds;
                this.staged = staged;
            }

            public void Commit(StationWorldView world, StationLocalViewCommit commit) {
                committed = true;
                if (retiredIds.Count > 0) {
                    world.RetireRecordsWhere(rec => rec.Role == RoleName && retiredIds.Contains(rec.ModuleId), commit);
                    for (int i = state.Views.Count - 1; i >= 0; i--) {
                        var oldView = state.Views[i];
                        if (oldView == null || !retiredIds.Contains(oldView.ModuleId)) continue;
                        state.Views.RemoveAt(i);
                        state.ById.Remove(oldView.ModuleId);
                        state.ReadCellsById.Remove(oldView.ModuleId);
                        if (state.Drawer != null) state.Drawer.Unregister(oldView);
                        if (oldView.Root != null) commit.RetiredViews.Add(oldView.Root.gameObject);
                        oldView.Dispose();
                    }
                }

                var roleRoot = world.RoleRoot(RoleName);
                if (state.Drawer == null && roleRoot != null) {
                    state.Drawer = EscalatorStepInstancedDrawer.EnsureFor(roleRoot);
                }
                for (int i = 0; i < staged.Count; i++) {
                    var (view, readCells) = staged[i];
                    view.Root.SetParent(roleRoot, false);
                    state.Add(view, readCells);
                    world.AddLocalRecord(new StationViewRecord {
                        Role = RoleName,
                        ModuleId = view.ModuleId,
                        View = view.Root.gameObject,
                        Bounds = new StationBox(view.DocumentBounds.X0, view.DocumentBounds.Y0, view.DocumentBounds.Z0,
                            view.DocumentBounds.X1, view.DocumentBounds.Y1, view.DocumentBounds.Z1),
                        HasBounds = true,
                        LevelMin = view.LevelMin,
                        LevelMax = view.LevelMax,
                    }, commit);
                }
            }

            public void Dispose() {
                if (committed) return;
                for (int i = 0; i < staged.Count; i++) {
                    var view = staged[i].View;
                    if (view == null) continue;
                    if (view.Root != null) VerticalModuleViews.DestroyObject(view.Root.gameObject);
                    view.Dispose();
                }
                staged.Clear();
            }
        }

        readonly List<WorldState> worlds = new List<WorldState>();

        public string Role => RoleName;
        /// <summary>The most recently built world that is still live (for frame sinks and commands).</summary>
        public static VerticalModuleRenderer Current { get; private set; }
        public EscalatorStepInstancedDrawer ActiveDrawer => ActiveState()?.Drawer;
        public IReadOnlyList<VerticalModuleView> Views {
            get {
                var state = ActiveState();
                return state != null ? (IReadOnlyList<VerticalModuleView>)state.Views : Array.Empty<VerticalModuleView>();
            }
        }

        public void Build(StationViewBuildContext context) {
            if (context == null) throw new ArgumentNullException(nameof(context));
            DropDisposedWorlds();
            var state = StateOf(context.World);
            if (state == null) {
                state = new WorldState { World = context.World };
                worlds.Add(state);
            }
            state.Reset();
            state.EnsureMaterials(context.Shader);
            state.EnsureStepMeshPool();
            Current = this;
            var document = context.Document;
            if (document == null) return;
            var index = context.Index;
            var catalogue = context.Catalogue;
            var modules = document.Modules;
            var verticalNeighbours = new List<ModuleFacts>(64);
            for (int i = 0; i < modules.Count; i++) {
                var m = modules[i];
                if (m != null && (IsVerticalType(m.Type) ||
                                  string.Equals(m.Type, "exit", StringComparison.Ordinal) ||
                                  IsFenceWithPillar(m))) {
                    verticalNeighbours.Add(m.Facts);
                }
            }

            HashSet<StationCellKey> fallbackSolids = null;
            HashSet<StationCellKey> fallbackAuthored = null;
            Dictionary<StationCellKey, string> fallbackTops = null;
            if (index == null) {
                fallbackSolids = new HashSet<StationCellKey>();
                fallbackAuthored = new HashSet<StationCellKey>();
                fallbackTops = new Dictionary<StationCellKey, string>();
                for (int i = 0; i < document.Cells.Count; i++) {
                    var cell = document.Cells[i];
                    fallbackAuthored.Add(cell.Key);
                    if (cell.IsSolid) fallbackSolids.Add(cell.Key);
                    if (cell.FinishTop.Length > 0) fallbackTops[cell.Key] = cell.FinishTop;
                }
            }

            try { state.EnsureFinishes(context.Shader); } catch (Exception) { /* a missing finish export falls back to the palette */ }
            var roleRoot = context.RoleRoot(RoleName);
            state.Drawer = EscalatorStepInstancedDrawer.EnsureFor(roleRoot);
            for (int i = 0; i < modules.Count; i++) {
                var module = modules[i];
                if (module == null || !IsVerticalType(module.Type)) continue;
                var readCells = new HashSet<StationCellKey>();
                Func<int, int, int, bool> solid = (x, y, z) => {
                    var key = new StationCellKey(x, y, z);
                    readCells.Add(key);
                    if (index != null) return StationFootprints.IsSolidAt(index, x, y, z);
                    return fallbackSolids.Contains(key) || (z == 0 && !fallbackAuthored.Contains(key));
                };
                Func<int, int, int, string> cellFinish = (x, y, z) => {
                    var key = new StationCellKey(x, y, z);
                    readCells.Add(key);
                    if (index != null) {
                        var cell = index.GetCell(x, y, z);
                        return cell != null && cell.FinishTop.Length > 0 ? cell.FinishTop : null;
                    }
                    return fallbackTops.TryGetValue(key, out var finish) ? finish : null;
                };
                GameObject prefab = null;
                string prefabKey = null;
                if (catalogue != null) {
                    var visual = ModuleViews.Resolve(module.Facts, Array.Empty<ModuleFacts>(), catalogue);
                    if (visual.HasModel && catalogue.TryGet(visual.Key, out var entry) && entry != null) {
                        prefab = entry.prefab;
                        prefabKey = visual.Key;
                    } else {
                        context.ReportUnresolved("vertical-key", module.Type, module.Id,
                            visual.Key.Length > 0 ? "catalogue entry missing: " + visual.Key : visual.Detail);
                    }
                }
                var request = VerticalModuleRequest.FromFacts(module.Facts, prefab, prefabKey, solid, state.MaterialFor,
                    state.FinishFor, cellFinish, verticalNeighbours);
                request.HasExitLiftBay = module.Type == "lift" && StationExitSnapping.LiftBayHeight(module) > 0 &&
                    StationExitSnapping.ExitForLift(context.Index, module) != null;
                if (!VerticalModuleViews.TryBuild(request, roleRoot, out var view, state.StepMeshPool)) {
                    context.ReportUnresolved("vertical-build", module.Type, module.Id, "the authored record could not be built");
                    continue;
                }
                view.Root.name = module.Id;
                context.World.RegisterModule(RoleName, module.Id, view.Root.gameObject, "",
                    new StationBox(view.DocumentBounds.X0, view.DocumentBounds.Y0, view.DocumentBounds.Z0,
                        view.DocumentBounds.X1, view.DocumentBounds.Y1, view.DocumentBounds.Z1),
                    view.LevelMin, view.LevelMax);
                state.Add(view, readCells);
            }
        }

        static StationBox VerticalSearchEnvelope(StationModuleRecord module) {
            double x0 = module.X, x1 = module.X + Math.Max(1, module.Width);
            double y0 = module.Y, y1 = module.Y + Math.Max(1, module.Depth);
            double z0 = module.Z, z1 = module.Z + 5;
            if (module.From.HasValue) {
                var f = module.From.Value;
                x0 = Math.Min(x0, f.X); x1 = Math.Max(x1, f.X + 1);
                y0 = Math.Min(y0, f.Y); y1 = Math.Max(y1, f.Y + 1);
                z0 = Math.Min(z0, f.Z); z1 = Math.Max(z1, f.Z + 1);
            }
            if (module.To.HasValue) {
                var t = module.To.Value;
                x0 = Math.Min(x0, t.X); x1 = Math.Max(x1, t.X + 1);
                y0 = Math.Min(y0, t.Y); y1 = Math.Max(y1, t.Y + 1);
                z0 = Math.Min(z0, t.Z); z1 = Math.Max(z1, t.Z + 1);
            }
            if (string.Equals(module.Type, "stair", StringComparison.Ordinal) && !module.Config.Bool("block") && module.Facts != null) {
                var flights = StationRunGeometry.StairFlights(module.Facts);
                for (int i = 0; i < flights.Count; i++) {
                    var ff = flights[i].From;
                    var ft = flights[i].To;
                    x0 = Math.Min(x0, Math.Min(ff.X, ft.X)); x1 = Math.Max(x1, Math.Max(ff.X, ft.X) + 1);
                    y0 = Math.Min(y0, Math.Min(ff.Y, ft.Y)); y1 = Math.Max(y1, Math.Max(ff.Y, ft.Y) + 1);
                    z0 = Math.Min(z0, Math.Min(ff.Z, ft.Z)); z1 = Math.Max(z1, Math.Max(ff.Z, ft.Z) + 1);
                }
            }
            return new StationBox(x0 - 4, y0 - 4, z0 - 6, x1 + 4, y1 + 4, z1 + 6);
        }

        static StationBox ExitSearchEnvelope(StationModuleRecord module) {
            var b = StationFootprints.ExitFloorBounds(module);
            return new StationBox(b.X0 - 2, b.Y0 - 2, b.Z0 - 6, b.X1 + 2, b.Y1 + 2, b.Z1 + 6);
        }

        static bool IsFenceWithPillar(StationModuleRecord module) =>
            module != null &&
            string.Equals(module.Type, "fence", StringComparison.Ordinal) &&
            !OutdoorModuleViews.IsNoiseBarrier(module.Config.Text("variant"));

        static StationBox FenceSearchEnvelope(StationModuleRecord module) =>
            new StationBox(module.X - 0.25, module.Y - 0.25, module.Z - 0.5, module.X + 1.25, module.Y + 1.25, module.Z + 2.5);

        static bool BoxesOverlap(in StationBox a, double bx0, double by0, double bz0, double bx1, double by1, double bz1) =>
            a.X0 <= bx1 && a.X1 >= bx0 && a.Y0 <= by1 && a.Y1 >= by0 && a.Z0 <= bz1 && a.Z1 >= bz0;

        static bool CellTouchesVerticalView(VerticalModuleView view, HashSet<StationCellKey> readCells, StationCellKey key) {
            if (readCells != null && readCells.Contains(key)) return true;
            var b = view.DocumentBounds;
            return key.X + 1 >= b.X0 - 1 && key.X <= b.X1 + 1 &&
                   key.Y + 1 >= b.Y0 - 1 && key.Y <= b.Y1 + 1 &&
                   key.Z + 1 >= b.Z0 - 2 && key.Z <= b.Z1 + 2;
        }

        public bool TryStageLocalDelta(
            StationLocalDeltaContext context,
            out IStationLocalRendererStage stage,
            out string fallbackReason) {
            stage = null;
            fallbackReason = null;
            var state = StateOf(context.World);
            if (state == null) {
                fallbackReason = "no-vertical-state";
                return false;
            }

            var removedIds = new HashSet<string>(StringComparer.Ordinal);
            var dirtyIds = new HashSet<string>(StringComparer.Ordinal);
            List<StationBox> rampEnvelopes = null;
            List<StationBox> fenceEnvelopes = null;

            var delta = context.Delta;
            for (int i = 0; i < delta.RemovedModules.Count; i++) {
                var id = delta.RemovedModules[i];
                if (!context.PrevIndex.TryGetModule(id, out var oldMod) || oldMod == null) continue;
                if (IsVerticalType(oldMod.Type)) {
                    removedIds.Add(id);
                    (rampEnvelopes ??= new List<StationBox>()).Add(VerticalSearchEnvelope(oldMod));
                } else if (string.Equals(oldMod.Type, "exit", StringComparison.Ordinal)) {
                    (rampEnvelopes ??= new List<StationBox>()).Add(ExitSearchEnvelope(oldMod));
                } else if (IsFenceWithPillar(oldMod)) {
                    (fenceEnvelopes ??= new List<StationBox>()).Add(FenceSearchEnvelope(oldMod));
                }
            }
            for (int i = 0; i < delta.ChangedModules.Count; i++) {
                var mod = delta.ChangedModules[i];
                if (mod == null) continue;
                if (IsVerticalType(mod.Type)) {
                    dirtyIds.Add(mod.Id);
                    (rampEnvelopes ??= new List<StationBox>()).Add(VerticalSearchEnvelope(mod));
                    if (context.PrevIndex.TryGetModule(mod.Id, out var prevMod) && prevMod != null) {
                        rampEnvelopes.Add(VerticalSearchEnvelope(prevMod));
                    }
                } else if (string.Equals(mod.Type, "exit", StringComparison.Ordinal)) {
                    (rampEnvelopes ??= new List<StationBox>()).Add(ExitSearchEnvelope(mod));
                    if (context.PrevIndex.TryGetModule(mod.Id, out var prevMod) && prevMod != null &&
                        string.Equals(prevMod.Type, "exit", StringComparison.Ordinal)) {
                        rampEnvelopes.Add(ExitSearchEnvelope(prevMod));
                    }
                } else if (IsFenceWithPillar(mod)) {
                    (fenceEnvelopes ??= new List<StationBox>()).Add(FenceSearchEnvelope(mod));
                    if (context.PrevIndex.TryGetModule(mod.Id, out var prevMod) && IsFenceWithPillar(prevMod)) {
                        fenceEnvelopes.Add(FenceSearchEnvelope(prevMod));
                    }
                } else if (context.PrevIndex.TryGetModule(mod.Id, out var prevFence) && IsFenceWithPillar(prevFence)) {
                    (fenceEnvelopes ??= new List<StationBox>()).Add(FenceSearchEnvelope(prevFence));
                }
            }
            if (context.CityChanged || context.NameChanged) {
                var exits = context.NextIndex.ModulesOfType("exit");
                for (int i = 0; i < exits.Count; i++) {
                    var ex = exits[i];
                    if (ex != null && !removedIds.Contains(ex.Id)) dirtyIds.Add(ex.Id);
                }
            }

            if (rampEnvelopes != null) {
                for (int i = 0; i < state.Views.Count; i++) {
                    var view = state.Views[i];
                    if (view == null || removedIds.Contains(view.ModuleId) || dirtyIds.Contains(view.ModuleId)) continue;
                    var vb = view.DocumentBounds;
                    for (int e = 0; e < rampEnvelopes.Count; e++) {
                        if (BoxesOverlap(rampEnvelopes[e], vb.X0, vb.Y0, vb.Z0, vb.X1, vb.Y1, vb.Z1)) {
                            dirtyIds.Add(view.ModuleId);
                            break;
                        }
                    }
                }
            }
            if (fenceEnvelopes != null) {
                for (int i = 0; i < state.Views.Count; i++) {
                    var view = state.Views[i];
                    if (view == null || removedIds.Contains(view.ModuleId) || dirtyIds.Contains(view.ModuleId)) continue;
                    if (view.Kind != VerticalModuleKind.Escalator &&
                        view.Kind != VerticalModuleKind.Walkway &&
                        view.Kind != VerticalModuleKind.Stair) continue;
                    var vb = view.DocumentBounds;
                    for (int e = 0; e < fenceEnvelopes.Count; e++) {
                        if (BoxesOverlap(fenceEnvelopes[e], vb.X0, vb.Y0, vb.Z0, vb.X1, vb.Y1, vb.Z1)) {
                            dirtyIds.Add(view.ModuleId);
                            break;
                        }
                    }
                }
            }

            if (context.CellsChanged && state.Views.Count > 0) {
                for (int i = 0; i < state.Views.Count; i++) {
                    var view = state.Views[i];
                    if (view == null || removedIds.Contains(view.ModuleId) || dirtyIds.Contains(view.ModuleId)) continue;
                    state.ReadCellsById.TryGetValue(view.ModuleId, out var readCells);
                    bool hit = false;
                    for (int r = 0; r < delta.RemovedCells.Count; r++) {
                        if (CellTouchesVerticalView(view, readCells, delta.RemovedCells[r])) { hit = true; break; }
                    }
                    if (!hit) {
                        for (int c = 0; c < delta.ChangedCells.Count; c++) {
                            if (CellTouchesVerticalView(view, readCells, delta.ChangedCells[c].Key)) { hit = true; break; }
                        }
                    }
                    if (hit) dirtyIds.Add(view.ModuleId);
                }
            }

            if (removedIds.Count == 0 && dirtyIds.Count == 0) return true;

            state.EnsureMaterials(context.World.Shader);
            state.EnsureStepMeshPool();
            try { state.EnsureFinishes(context.World.Shader); } catch (Exception) { }

            var rampAndExitFacts = dirtyIds.Count > 0
                ? context.GetNextFactsOfTypes("stair", "escalator", "walkway", "lift", "exit", "fence")
                : Array.Empty<ModuleFacts>();
            var nextIndex = context.NextIndex;
            var catalogue = context.World.Catalogue;
            var retiredIds = new HashSet<string>(removedIds, StringComparer.Ordinal);
            var stagedViews = new List<(VerticalModuleView View, HashSet<StationCellKey> ReadCells)>(dirtyIds.Count);

            try {
                foreach (var id in dirtyIds) {
                    retiredIds.Add(id);
                    if (!nextIndex.TryGetModule(id, out var module) || module == null || !IsVerticalType(module.Type)) continue;
                    var readCells = new HashSet<StationCellKey>();
                    Func<int, int, int, bool> solid = (x, y, z) => {
                        readCells.Add(new StationCellKey(x, y, z));
                        return StationFootprints.IsSolidAt(nextIndex, x, y, z);
                    };
                    Func<int, int, int, string> cellFinish = (x, y, z) => {
                        readCells.Add(new StationCellKey(x, y, z));
                        var cell = nextIndex.GetCell(x, y, z);
                        return cell != null && cell.FinishTop.Length > 0 ? cell.FinishTop : null;
                    };
                    GameObject prefab = null;
                    string prefabKey = null;
                    if (catalogue != null) {
                        var visual = ModuleViews.Resolve(module.Facts, Array.Empty<ModuleFacts>(), catalogue);
                        if (visual.HasModel && catalogue.TryGet(visual.Key, out var entry) && entry != null) {
                            prefab = entry.prefab;
                            prefabKey = visual.Key;
                        } else {
                            context.ReportUnresolved("vertical-key", module.Type, module.Id,
                                visual.Key.Length > 0 ? "catalogue entry missing: " + visual.Key : visual.Detail);
                        }
                    }
                    var request = VerticalModuleRequest.FromFacts(module.Facts, prefab, prefabKey, solid, state.MaterialFor,
                        state.FinishFor, cellFinish, rampAndExitFacts);
                    request.HasExitLiftBay = module.Type == "lift" && StationExitSnapping.LiftBayHeight(module) > 0 &&
                        StationExitSnapping.ExitForLift(nextIndex, module) != null;
                    if (!VerticalModuleViews.TryBuild(request, context.StagingRoot, out var view, state.StepMeshPool)) {
                        context.ReportUnresolved("vertical-build", module.Type, module.Id, "the authored record could not be built");
                        continue;
                    }
                    view.Root.name = module.Id;
                    StationEditTrace.AddInstantiatedPrefab();
                    stagedViews.Add((view, readCells));
                }
                stage = new StagedVerticalDelta(state, retiredIds, stagedViews);
                return true;
            } catch {
                for (int i = 0; i < stagedViews.Count; i++) {
                    if (stagedViews[i].View?.Root != null) VerticalModuleViews.DestroyObject(stagedViews[i].View.Root.gameObject);
                    stagedViews[i].View?.Dispose();
                }
                throw;
            }
        }

        /// <summary>Apply one module state to the matching view of the live world.</summary>
        public bool Apply(ModuleMotionState state) {
            var world = ActiveState();
            if (world == null || string.IsNullOrEmpty(state.ModuleId)) return false;
            return world.ById.TryGetValue(state.ModuleId, out var view) && view != null && view.Apply(state);
        }

        /// <summary>
        /// Drive every band from the station clock. Lifts stay parked (the source parks
        /// an uncalled car and packet C publishes no cabin height yet); use
        /// <see cref="Apply"/> with a lift snapshot to move a called car.
        /// </summary>
        public int ApplyAll(double simTimeSeconds, bool running, bool bandsOnly = false) {
            var world = ActiveState();
            if (world == null) return 0;
            if (double.IsNaN(world.ClockOrigin)) world.ClockOrigin = simTimeSeconds;
            int applied = 0;
            for (int i = 0; i < world.Views.Count; i++) {
                var view = world.Views[i];
                if (view == null) continue;
                if (bandsOnly && view.Band == null) continue;
                var state = new ModuleMotionState {
                    ModuleId = view.ModuleId, Seconds = simTimeSeconds, Running = running, DirectionSign = 1,
                    CabinFraction = float.NaN, DoorFraction = float.NaN, PhaseMeters = double.NaN, CabinHeight = double.NaN,
                };
                if (view.Band != null) {
                    if ((view.Root != null && !view.Root.gameObject.activeInHierarchy) ||
                        (!StationExplodedView.IsStandaloneActive &&
                         view.BandProxyRenderer != null && !view.BandProxyRenderer.enabled)) {
                        view.BandDirty = true;
                        continue;
                    }
                    // Accumulate from the load, exactly as `rollEscalator` does; the
                    // station clock may start at 06:30 rather than zero.
                    double metres = view.Band.TravelSign * VerticalModuleViews.EscalatorSpeed * (simTimeSeconds - world.ClockOrigin);
                    double phase = VerticalModuleViews.Wrap(metres, view.Band.ChainLength);
                    if (!view.BandDirty && !double.IsNaN(view.LastAppliedBandPhase) &&
                        Math.Abs(phase - view.LastAppliedBandPhase) < 1e-5) {
                        continue;
                    }
                    state.PhaseMeters = phase;
                    if (view.Apply(state)) {
                        view.LastAppliedBandPhase = phase;
                        view.BandDirty = false;
                        applied++;
                    }
                    continue;
                }
                if (view.Kind == VerticalModuleKind.Lift) {
                    state.CabinFraction = 0f;
                    state.DoorFraction = 0f;
                }
                if (view.Apply(state)) applied++;
            }
            return applied;
        }

        /// <summary>Drop the views and materials of one world (tests and explicit teardown).</summary>
        public void ReleaseWorld(StationWorldView world) {
            for (int i = worlds.Count - 1; i >= 0; i--) {
                if (!ReferenceEquals(worlds[i].World, world)) continue;
                worlds[i].Dispose();
                worlds.RemoveAt(i);
            }
            if (worlds.Count == 0 && ReferenceEquals(Current, this)) Current = null;
        }

        public void Release() => DropDisposedWorlds();

        void DropDisposedWorlds() {
            for (int i = worlds.Count - 1; i >= 0; i--) {
                var state = worlds[i];
                if (state.World != null && !state.World.IsDisposed) continue;
                state.Dispose();
                worlds.RemoveAt(i);
            }
            if (worlds.Count == 0 && ReferenceEquals(Current, this)) Current = null;
        }

        WorldState StateOf(StationWorldView world) {
            for (int i = 0; i < worlds.Count; i++) if (ReferenceEquals(worlds[i].World, world)) return worlds[i];
            return null;
        }

        WorldState ActiveState() {
            for (int i = worlds.Count - 1; i >= 0; i--) if (worlds[i].World != null && !worlds[i].World.IsDisposed && worlds[i].World.IsActivated) return worlds[i];
            for (int i = worlds.Count - 1; i >= 0; i--) if (worlds[i].World != null && !worlds[i].World.IsDisposed) return worlds[i];
            return null;
        }

        static bool IsVerticalType(string type) =>
            type == "stair" || type == "escalator" || type == "walkway" || type == "lift";
    }

    /// <summary>
    /// Per-frame half of the vertical family: the host ticks frame sinks with the
    /// committed station's presentation clock, so the bands roll continuously between
    /// 1 Hz simulation ticks instead of stepping once a second (RCA 14 §5.1). A paused
    /// clock is a frozen presentation instant, which holds the pose; lifts stay parked.
    /// </summary>
    sealed class VerticalFrameSink : IStationFrameSink, IStationActiveDuringExplodedView {
        public void Tick(StationDocument document, StationIndex index, StationFrameClock clock) {
            var renderer = VerticalModuleRenderer.Current;
            if (renderer != null) renderer.ApplyAll(clock.PresentationSeconds, clock.Playing, bandsOnly: true);
        }
    }

    /// <summary>Process-wide registration of the vertical renderer and its clock sink.</summary>
    public static class VerticalModuleFeature {
        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.BeforeSceneLoad)]
        static void Register() => RegisterNow();

        /// <summary>Idempotent registration seam for an explicit host or a PlayMode test.</summary>
        public static void RegisterNow() {
            StationRenderers.Add(new VerticalModuleRenderer());
            StationFrameSinks.Add(new VerticalFrameSink());
        }
    }
}














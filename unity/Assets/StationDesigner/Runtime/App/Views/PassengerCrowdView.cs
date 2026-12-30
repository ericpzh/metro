using System;
using System.Collections.Generic;
using Metro.App;
using Metro.Build;
using Metro.Sim;
using Metro.View;
using UnityEngine;

namespace Metro.App.Views {
    /// <summary>
    /// One plain actor sample published for the crowd view: a stable simulation ID,
    /// a position in **document axes** (x plan, y plan, z elevation), a heading, the
    /// activity and its own phase. The view converts to Unity only here; nothing in
    /// this struct is a scene object and nothing here is a Unity type.
    /// </summary>
    public struct PassengerPose {
        /// <summary>Stable simulation identity; selects the recipe and the gait profile.</summary>
        public int SimId;
        /// <summary>Document plan x of the feet.</summary>
        public double X;
        /// <summary>Document plan y of the feet.</summary>
        public double Y;
        /// <summary>Document elevation of the feet (the walking plane).</summary>
        public double Z;
        /// <summary>
        /// Presentation-only shift applied to <see cref="X"/>, <see cref="Y"/>, <see cref="Z"/>
        /// relative to source document coordinates (for example, exploded-view tray packing +
        /// manual drag). Zero in the normal editor. Keeps <see cref="RidePath"/> contact math
        /// anchored on the shifted tray instead of pulling riders back to unshifted coordinates.
        /// </summary>
        public double PresentationOffsetX, PresentationOffsetY, PresentationOffsetZ;
        /// <summary>Heading in document axes: <c>atan2(dy, dx)</c> radians.</summary>
        public double Heading;
        public PassengerActivity Activity;
        /// <summary>Seconds into the activity's own duration (the source's activity clock).</summary>
        public double ActivitySeconds;
        public StationRidePath RidePath;
        public double RideProgress, RideColumn, RideSeconds;
        public bool RideReverse;
        public int RailVariant;
        // Presentation metadata survives gate admission (when ServerId is cleared).
        public string InteractionId;
        public int GateDirection, LiftButton, LiftButtonCount;
        /// <summary>Cumulative walked metres since spawn (the source's travel-driven gait).</summary>
        public double WalkDistance;
        /// <summary>Gait phase at spawn, 0–1; walk distance advances it.</summary>
        public double WalkPhase;
        /// <summary>
        /// Idle→walk blend weight, 0–1 (the source's <c>gaitWeights</c>). Zero means
        /// "not published": the activity decides, so a plain frame carrying only
        /// identity/position/activity/phase still walks.
        /// </summary>
        public double WalkWeight;
        public bool HasWalkWeight;
        public PassengerDetail Detail;
        /// <summary>0 default, 1 right hand, 2 left hand (the source's preferred mode).</summary>
        public int PreferredHand;
        /// <summary>Simulation service state (Walking, Queuing, Riding, Boarding, Alighting).</summary>
        public StationPassengerState State;
        /// <summary>Bound service key (`line:...`, `lift:...`, `ride:...`, `gate:...`), if any.</summary>
        public string ServerId;
        /// <summary>False keeps the actor out of this frame without forgetting it.</summary>
        public bool Visible;
    }

    /// <summary>
    /// Packet C's actor frame source. <see cref="TryRead"/> fills the **complete**
    /// current actor set and returns false while no crowd is published (the view
    /// then keeps its last frame, so pause and replay do not blink). This is the
    /// seam the integration layer binds to C's session; the view never invents an
    /// actor when the feed is absent.
    /// </summary>
    public interface IPassengerPoseFeed {
        bool TryRead(List<PassengerPose> poses);
    }

    /// <summary>Convenience feed over a delegate (tests and the C adapter).</summary>
    public sealed class DelegatePassengerPoseFeed : IPassengerPoseFeed {
        readonly Func<List<PassengerPose>, bool> read;
        public DelegatePassengerPoseFeed(Func<List<PassengerPose>, bool> read) {
            this.read = read ?? throw new ArgumentNullException(nameof(read));
        }
        public bool TryRead(List<PassengerPose> poses) => read(poses);
    }

    /// <summary>Process-wide actor feed binding. The lead wires C's crowd here.</summary>
    public static class PassengerPoseFeeds {
        public static IPassengerPoseFeed Source { get; private set; }
        public static void SetSource(IPassengerPoseFeed feed) => Source = feed;
        public static void Clear() => Source = null;
    }

    /// <summary>
    /// Resolves a presented passenger pose's storey band, grade ownership and service
    /// eligibility from the committed station geometry, tracks and entrance footprints.
    /// </summary>
    public sealed class PassengerSupportResolver {
        readonly struct SupportCellKey : IEquatable<SupportCellKey> {
            public readonly int Fx;
            public readonly int Fy;
            public readonly int SupportZ;
            public readonly int RawCellZ;

            public SupportCellKey(int fx, int fy, int supportZ, int rawCellZ) {
                Fx = fx;
                Fy = fy;
                SupportZ = supportZ;
                RawCellZ = rawCellZ;
            }

            public bool Equals(SupportCellKey other) =>
                Fx == other.Fx && Fy == other.Fy && SupportZ == other.SupportZ && RawCellZ == other.RawCellZ;

            public override bool Equals(object obj) => obj is SupportCellKey other && Equals(other);

            public override int GetHashCode() {
                unchecked {
                    int h = Fx * 397 ^ Fy;
                    h = h * 397 ^ SupportZ;
                    h = h * 397 ^ RawCellZ;
                    return h;
                }
            }
        }

        readonly StationDocument document;
        readonly HashSet<(int x, int y, int z)> exitDecks = new();
        public float DeckTop(double x, double y, double z) {
            int cell = (int)Math.Floor(z + .001);
            return exitDecks.Contains(((int)Math.Floor(x), (int)Math.Floor(y), cell - 1))
                ? (float)(cell + StationExitOpenings.BaseHeight) : (float)z;
        }

        internal StationIndex Index => index;
        public StationModuleRecord Interaction(string id) {
            if (string.IsNullOrEmpty(id)) return null;
            if (index != null) return index.TryGetModule(id, out var m) ? m : null;
            if (document != null) foreach (var module in document.Modules) if (module.Id == id) return module;
            return null;
        }
        readonly StationIndex index;
        readonly Dictionary<string, StationModuleRecord> tracksById;
        readonly HashSet<(int x, int y)> exitGroundCells;
        readonly HashSet<(int x, int y)> nonGradeGroundCells;
        readonly HashSet<(int x, int y)> fallbackCellNonGradeGroundCells;
        readonly HashSet<(int x, int y, int z)> explicitGradeCells;
        readonly List<(int x0, int y0, int x1, int y1, int zLo, int zHi)> rampVolumes;
        readonly HashSet<int> trackZs;
        readonly Dictionary<SupportCellKey, (int band, bool gradeOwned)> staticSupportCache =
            new Dictionary<SupportCellKey, (int band, bool gradeOwned)>();
        readonly Dictionary<string, (string trainKey, string trackId)> lineServerCache =
            new Dictionary<string, (string trainKey, string trackId)>(StringComparer.Ordinal);
        int cachedGridLevelBase = int.MinValue;
        int cachedGridStoreyHeight = int.MinValue;
        IReadOnlyList<StationFloorDef> cachedGridFloors;

        PassengerSupportResolver(
            StationDocument doc,
            StationIndex stationIndex,
            PassengerSupportResolver reuseModulesFrom) {
            document = doc;
            index = stationIndex;
            tracksById = reuseModulesFrom.tracksById;
            trackZs = reuseModulesFrom.trackZs;
            exitGroundCells = reuseModulesFrom.exitGroundCells;
            exitDecks = reuseModulesFrom.exitDecks;
            nonGradeGroundCells = reuseModulesFrom.nonGradeGroundCells;
            explicitGradeCells = reuseModulesFrom.explicitGradeCells;
            rampVolumes = reuseModulesFrom.rampVolumes;
            fallbackCellNonGradeGroundCells = stationIndex == null ? BuildFallbackCellSet(doc, explicitGradeCells, exitGroundCells) : null;
        }

        static readonly string[] SupportModuleTypes = {
            "track", "exit", "stair", "escalator", "walkway", "lift", "sidewalk", "lawn", "road",
        };

        static bool SameSupportModules(StationIndex prev, StationIndex next) {
            if (prev == null || next == null) return false;
            if (ReferenceEquals(prev, next)) return true;
            for (int i = 0; i < SupportModuleTypes.Length; i++) {
                string t = SupportModuleTypes[i];
                if (!ReferenceEquals(prev.ModulesOfType(t), next.ModulesOfType(t))) return false;
            }
            return true;
        }

        public PassengerSupportResolver WithDocument(StationDocument nextDocument, StationIndex nextIndex) {
            if (nextDocument == null) return new PassengerSupportResolver(null, nextIndex);
            if (document != null &&
                (ReferenceEquals(document.ModulePages, nextDocument.ModulePages) ||
                 SameSupportModules(index, nextIndex))) {
                if (ReferenceEquals(index, nextIndex) && (nextIndex != null || ReferenceEquals(document.CellPages, nextDocument.CellPages))) {
                    return this;
                }
                return new PassengerSupportResolver(nextDocument, nextIndex, this);
            }
            return new PassengerSupportResolver(nextDocument, nextIndex);
        }

        public PassengerSupportResolver(StationDocument document, StationIndex stationIndex) {
            this.document = document;
            index = stationIndex;
            tracksById = new Dictionary<string, StationModuleRecord>(StringComparer.Ordinal);
            trackZs = new HashSet<int>();
            exitGroundCells = new HashSet<(int x, int y)>();
            nonGradeGroundCells = new HashSet<(int x, int y)>();
            explicitGradeCells = new HashSet<(int x, int y, int z)>();
            rampVolumes = new List<(int x0, int y0, int x1, int y1, int zLo, int zHi)>();
            if (document == null) return;
            void ProcessModule(StationModuleRecord module) {
                if (module == null) return;
                switch (module.Type) {
                    case "track":
                        if (!string.IsNullOrEmpty(module.Id)) tracksById[module.Id] = module;
                        trackZs.Add(module.Z);
                        if (module.Z == StationViewFeature.GroundZ) {
                            foreach (var cell in StationFootprints.TrackCells(module)) {
                                nonGradeGroundCells.Add(((int)Math.Floor(cell.X), (int)Math.Floor(cell.Y)));
                            }
                        }
                        break;
                    case "exit":
                        if (module.Config.Text("style") != "virtual" && module.Config.Text("style") != "doorway") {
                            foreach (var cell in StationFootprints.ExitFootprint(module))
                                exitDecks.Add(((int)Math.Floor(cell.X), (int)Math.Floor(cell.Y), module.Z));
                        }
                        if (module.Z == StationViewFeature.GroundZ) {
                            foreach (var cell in StationFootprints.ExitFootprint(module)) {
                                int cx = (int)Math.Floor(cell.X);
                                int cy = (int)Math.Floor(cell.Y);
                                exitGroundCells.Add((cx, cy));
                                nonGradeGroundCells.Add((cx, cy));
                            }
                        }
                        break;
                    case "stair":
                    case "escalator":
                    case "walkway":
                    case "lift": {
                        int z0 = module.From.HasValue ? (int)Math.Round(module.From.Value.Z) : module.Z;
                        int z1 = module.To.HasValue ? (int)Math.Round(module.To.Value.Z) : module.Z;
                        int zLo = Mathf.Min(z0, z1);
                        int zHi = Mathf.Max(z0, z1);
                        int x0 = module.X, x1 = module.X + Mathf.Max(1, module.Width) - 1;
                        int y0 = module.Y, y1 = module.Y + Mathf.Max(1, module.Depth) - 1;
                        if (module.From.HasValue) {
                            int fx0 = (int)Math.Floor(module.From.Value.X);
                            int fy0 = (int)Math.Floor(module.From.Value.Y);
                            x0 = Mathf.Min(x0, fx0); x1 = Mathf.Max(x1, fx0);
                            y0 = Mathf.Min(y0, fy0); y1 = Mathf.Max(y1, fy0);
                        }
                        if (module.To.HasValue) {
                            int tx0 = (int)Math.Floor(module.To.Value.X);
                            int ty0 = (int)Math.Floor(module.To.Value.Y);
                            x0 = Mathf.Min(x0, tx0); x1 = Mathf.Max(x1, tx0);
                            y0 = Mathf.Min(y0, ty0); y1 = Mathf.Max(y1, ty0);
                        }
                        rampVolumes.Add((x0 - 1, y0 - 1, x1 + 1, y1 + 1, zLo, zHi));
                        if (z0 == StationViewFeature.GroundZ || z1 == StationViewFeature.GroundZ || module.Z == StationViewFeature.GroundZ) {
                            for (int x = x0; x <= x1; x++) {
                                for (int y = y0; y <= y1; y++) nonGradeGroundCells.Add((x, y));
                            }
                        }
                        break;
                    }
                    case "sidewalk":
                    case "lawn":
                    case "road": {
                        int w = Mathf.Max(1, module.Width);
                        int d = Mathf.Max(1, module.Depth);
                        for (int dx = 0; dx < w; dx++) {
                            for (int dy = 0; dy < d; dy++) {
                                explicitGradeCells.Add((module.X + dx, module.Y + dy, module.Z));
                            }
                        }
                        break;
                    }
                }
            }
            if (stationIndex != null) {
                for (int t = 0; t < SupportModuleTypes.Length; t++) {
                    var bucket = stationIndex.ModulesOfType(SupportModuleTypes[t]);
                    for (int i = 0; i < bucket.Count; i++) ProcessModule(bucket[i]);
                }
            } else {
                for (int i = 0; i < document.Modules.Count; i++) ProcessModule(document.Modules[i]);
            }

            if (stationIndex == null) {
                fallbackCellNonGradeGroundCells = BuildFallbackCellSet(document, explicitGradeCells, exitGroundCells);
            }
        }

        static HashSet<(int x, int y)> BuildFallbackCellSet(
            StationDocument doc,
            HashSet<(int x, int y, int z)> explicitGradeCells,
            HashSet<(int x, int y)> exitGroundCells) {
            var set = new HashSet<(int x, int y)>();
            if (doc == null) return set;
            for (int i = 0; i < doc.Cells.Count; i++) {
                var cell = doc.Cells[i];
                if (cell == null || !cell.IsSolid || cell.Z != StationViewFeature.GroundZ) continue;
                if (cell.HasTag("painted-ground")) continue;
                if (explicitGradeCells.Contains((cell.X, cell.Y, StationViewFeature.GroundZ)) &&
                    !exitGroundCells.Contains((cell.X, cell.Y))) {
                    continue;
                }
                set.Add((cell.X, cell.Y));
            }
            return set;
        }

        bool IsNonGradeGroundAt(int fx, int fy) {
            if (nonGradeGroundCells.Contains((fx, fy))) return true;
            if (index != null) {
                if (!index.TryGetCell(new StationCellKey(fx, fy, StationViewFeature.GroundZ), out var cell) ||
                    cell == null || !cell.IsSolid || cell.HasTag("painted-ground")) {
                    return false;
                }
                if (explicitGradeCells.Contains((fx, fy, StationViewFeature.GroundZ)) &&
                    !exitGroundCells.Contains((fx, fy))) {
                    return false;
                }
                return true;
            }
            return fallbackCellNonGradeGroundCells != null && fallbackCellNonGradeGroundCells.Contains((fx, fy));
        }

        public bool Resolve(in PassengerPose pose, StationLevelGrid grid, TrainConsistRenderer trainRenderer,
            out int band, out bool gradeOwned) =>
            Resolve(in pose, grid, trainRenderer, out band, out _, out gradeOwned);

        public bool Resolve(in PassengerPose pose, StationLevelGrid grid, TrainConsistRenderer trainRenderer,
            out int band, out int secondBand, out bool gradeOwned) {
            band = 0;
            secondBand = 0;
            gradeOwned = false;
            if (!pose.Visible) return false;

            var serverId = pose.ServerId;
            if (!string.IsNullOrEmpty(serverId) && serverId[0] == 'l') {
                if (serverId.StartsWith("line:", StringComparison.Ordinal)) {
                    if (!lineServerCache.TryGetValue(serverId, out var parsed)) {
                        string tk = serverId.Substring(5);
                        int pipe = tk.IndexOf('|');
                        string trk = pipe >= 0 && pipe + 1 < tk.Length ? tk.Substring(pipe + 1) : null;
                        parsed = (tk, trk);
                        lineServerCache[serverId] = parsed;
                    }
                    string trainKey = parsed.trainKey;
                    if (trainRenderer != null && trainRenderer.TryGetConsist(trainKey, out var consist) && consist != null) {
                        if (!consist.Visible) return false;
                        if (consist.Berth != null && consist.Berth.Track != null) {
                            var trackBands = StationModuleLevels.Of(consist.Berth.Track, grid);
                            band = trackBands.Length > 0 ? trackBands[0] : StationModuleLevels.Band(grid, consist.Berth.Track.Z);
                        } else if (consist.LevelBands != null && consist.LevelBands.Length > 0) {
                            band = consist.LevelBands[0];
                        } else {
                            band = StationModuleLevels.Band(grid, Math.Floor(pose.Z - 1.0 + 1e-3));
                        }
                        secondBand = band;
                        gradeOwned = false;
                        return true;
                    }
                    string trackId = parsed.trackId;
                    if (trackId != null && tracksById.TryGetValue(trackId, out var track) && track != null) {
                        var trackBands = StationModuleLevels.Of(track, grid);
                        band = trackBands.Length > 0 ? trackBands[0] : StationModuleLevels.Band(grid, track.Z);
                        secondBand = band;
                        gradeOwned = false;
                        return true;
                    }
                } else if (serverId.StartsWith("lift:", StringComparison.Ordinal)) {
                    band = StationModuleLevels.Band(grid, Math.Floor(pose.Z + 1e-3));
                    secondBand = band;
                    gradeOwned = false;
                    return true;
                }
            }

            // A passenger riding an escalator, stair or walkway spans the same storey bands as
            // the ramp module itself (StationModuleLevels.Of), so riders remain visible for the
            // full length of a visible ramp instead of popping in mid-ride.
            if (pose.State == StationPassengerState.Riding && pose.RidePath != null) {
                int b0 = StationModuleLevels.Band(grid, Math.Floor(pose.RidePath.StartZ - 1.0 + 1e-3));
                int b1 = StationModuleLevels.Band(grid, Math.Floor(pose.RidePath.EndZ - 1.0 + 1e-3));
                band = b0 <= b1 ? b0 : b1;
                secondBand = b0 <= b1 ? b1 : b0;
                gradeOwned = false;
                return true;
            }

            int fx = (int)Math.Floor(pose.X);
            int fy = (int)Math.Floor(pose.Y);
            int supportZ = (int)Math.Floor(pose.Z - 1.0 + 1e-3);
            int rawCellZ = (int)Math.Floor(pose.Z + 1e-3);
            ResolveStatic(fx, fy, supportZ, rawCellZ, in grid, out band, out gradeOwned);
            secondBand = band;
            return true;
        }

        internal void ResolveStatic(int fx, int fy, int supportZ, int rawCellZ, in StationLevelGrid grid,
            out int band, out bool gradeOwned) {
            if (cachedGridLevelBase != grid.LevelBase || cachedGridStoreyHeight != grid.StoreyHeight ||
                !StationFloors.SequenceEqual(cachedGridFloors, grid.Floors)) {
                staticSupportCache.Clear();
                cachedGridLevelBase = grid.LevelBase;
                cachedGridStoreyHeight = grid.StoreyHeight;
                cachedGridFloors = grid.Floors;
            }
            var cacheKey = new SupportCellKey(fx, fy, supportZ, rawCellZ);
            if (staticSupportCache.TryGetValue(cacheKey, out var cached)) {
                band = cached.band;
                gradeOwned = cached.gradeOwned;
                return;
            }
            if (!HasSupportAt(fx, fy, supportZ)) {
                if (HasSupportAt(fx, fy, rawCellZ)) supportZ = rawCellZ;
            }

            band = StationModuleLevels.Band(grid, supportZ);
            if (supportZ == StationViewFeature.GroundZ) {
                gradeOwned = !IsNonGradeGroundAt(fx, fy);
            } else {
                gradeOwned = explicitGradeCells.Contains((fx, fy, supportZ));
            }
            staticSupportCache[cacheKey] = (band, gradeOwned);
        }

        bool HasSupportAt(int x, int y, int z) {
            if (z == StationViewFeature.GroundZ) return true;
            if (index != null && index.TryGetCell(new StationCellKey(x, y, z), out var cell) && cell != null && cell.IsSolid) {
                return true;
            }
            if (explicitGradeCells.Contains((x, y, z))) return true;
            if (trackZs.Contains(z)) return true;
            for (int i = 0; i < rampVolumes.Count; i++) {
                var r = rampVolumes[i];
                if (x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1 && z >= r.zLo && z <= r.zHi) return true;
            }
            return false;
        }
    }

    /// <summary>
    /// One instantiated anime passenger actor. Public so an EditMode/PlayMode test can
    /// assert the actual rig, clip and transform the renderer selected instead of
    /// trusting a counter.
    /// </summary>
    public sealed class PassengerCrowdActor {
        public int SimId;
        public string Recipe = "";
        public GameObject Root;
        /// <summary>The rig root that carries the legacy <see cref="Animation"/>.</summary>
        public GameObject Rig;
        public Animation LegacyAnimation;
        public SkinnedMeshRenderer Skin;
        public StationVisibilityTarget Target;
        public PassengerLook Look;
        public bool IsAnime;
        public AnimePersonSpec AnimeSpec;
        public SkinnedMeshRenderer HairSkin;
        public SkinnedMeshRenderer BagSkin;
        internal Transform[] AnimeBones;
        internal AnimeContactRig ContactRig;
        /// <summary>Stride scale baked into this actor's rig (1 for adults, smaller for children).</summary>
        public float StrideScale => ContactRig != null ? ContactRig.StrideScale : 1f;
        internal AnimeContact.Kind LastContact;
        internal double SampleDistance;
        internal double SampleActivity;
        internal string PoolKey = "";
        public readonly Dictionary<string, AnimationClip> Clips =
            new Dictionary<string, AnimationClip>(StringComparer.Ordinal);
        public string ClipName = "";
        public float ClipTime;
        public bool Sampled;
        public bool Visible;
        /// <summary>True once the host has been told about this actor (first pose).</summary>
        public bool Registered;
        /// <summary>True when the actor was outside the active camera frustum on the last rendered frame.</summary>
        public bool FrustumCulled { get; internal set; }

        internal readonly int[] BandSlot = new int[1];
        internal readonly int[] BandPair = new int[2];
        internal int LastBand = int.MinValue;
        internal int LastSecondBand = int.MinValue;
        internal bool LastGradeOwned;
        internal bool TargetBound;
        internal bool ActiveInFrame;
        internal bool InInactivePool;
        internal bool ScaleApplied;
        internal bool AnimationDirty = true;
        internal Vector3 LastPosition = new Vector3(float.NaN, float.NaN, float.NaN);
        internal double LastHeading = double.NaN;
        internal double PlayWalkPhase;
        internal bool HasPlayWalkPhase;
        internal float SmoothedSpeed;
        internal float SmoothedYawRate;
        internal float LastTurnLead;
        internal StationDrawMode LastToneMode = (StationDrawMode)(-1);
        internal bool LastToneSectionShader;
        internal Material[] OriginalMaterials = Array.Empty<Material>();
        internal Material[] FullMaterials = Array.Empty<Material>();
        internal Mesh FullMesh;
        internal Mesh AppliedMesh;
        internal int MeshTier = -1;
        internal ModelDetailTier AppliedLodTier = (ModelDetailTier)(-1);
        internal bool IsFarLod;
        internal bool LastOtherLevelLod;
        internal PassengerDetail LastPoseDetail;
        internal bool HasCachedLook;
        internal PassengerDetail CachedLookDetail;
        internal bool HasLodCache;
        internal Transform RootTransform;
        internal bool RootActive;
        internal bool ForceRenderingOff;
        internal bool HasPendingTransform;
        internal Vector3 PendingPosition = new Vector3(float.NaN, float.NaN, float.NaN);
        internal double PendingHeading = double.NaN;
        internal float ShadowScaleX = 0.72f;
        internal float ShadowScaleZ = 0.72f;
        internal string LastClipName;
        internal AnimationClip LastClip;
        internal float LastClipLength;
        internal PassengerSupportResolver CachedSupportResolver;
        internal int CachedSupportGridBase = int.MinValue;
        internal int CachedSupportGridHeight = int.MinValue;
        internal IReadOnlyList<StationFloorDef> CachedSupportGridFloors;
        internal int CachedSupportFx;
        internal int CachedSupportFy;
        internal int CachedSupportZ;
        internal int CachedSupportRawZ;
        internal int CachedSupportBand;
        internal bool CachedSupportGradeOwned;

        public Vector3 Position => RootTransform != null ? RootTransform.position : (Root != null ? Root.transform.position : Vector3.zero);
        public Quaternion Rotation => RootTransform != null ? RootTransform.rotation : (Root != null ? Root.transform.rotation : Quaternion.identity);
        public Vector3 Scale => RootTransform != null ? RootTransform.localScale : (Root != null ? Root.transform.localScale : Vector3.one);
    }

    /// <summary>
    /// Renders modular anime passenger actors from <see cref="AnimePeopleCatalogue"/>.
    /// Every actor is instantiated at the document position, scaled by (width, height, depth)
    /// about its feet pivot and posed by sampling a clip from its body rig at the source's
    /// stride/phase.
    /// </summary>
    public sealed class PassengerCrowdView : MonoBehaviour {
        public sealed class Diagnostic {
            public string Code = "";
            public int SimId;
            public string Detail = "";
            public override string ToString() => Code + " #" + SimId + ": " + Detail;
        }

        static readonly List<PassengerCrowdView> ActiveViewList = new List<PassengerCrowdView>(2);
        public static IReadOnlyList<PassengerCrowdView> ActiveViews => ActiveViewList;

        void OnEnable() {
            if (!ActiveViewList.Contains(this)) ActiveViewList.Add(this);
        }

        void OnDisable() {
            ActiveViewList.Remove(this);
        }

        static readonly int GltfBaseProp = Shader.PropertyToID("baseColorFactor");
        static readonly int BaseColorProp = Shader.PropertyToID("_BaseColor");
        static readonly int ColorProp = Shader.PropertyToID("_Color");
        static readonly int AtlasProp = Shader.PropertyToID("_Atlas");
        static readonly int TintColorProp = Shader.PropertyToID("_TintColor");
        static readonly int ToneProp = Shader.PropertyToID("_Tone");
        const string IdleClipName = "Idle";
        static readonly string[,] ActivityClipNames = BuildActivityClipNames();

        const float FrustumBoundsCenterY = 0.9f;
        const float FrustumBoundsExtentXZ = 1.1f;
        const float FrustumBoundsExtentY = 1.3f;

        static string[,] BuildActivityClipNames() {
            var names = new string[PassengerAppearance.ActivityNames.Length, 3];
            for (int a = 0; a < PassengerAppearance.ActivityNames.Length; a++) {
                var act = (PassengerActivity)a;
                if (act == PassengerActivity.Walk) continue;
                for (int h = 0; h < 3; h++) {
                    names[a, h] = PassengerAppearance.ClipName(act, 0, h);
                }
            }
            return names;
        }

        static string CachedActivityClipName(PassengerActivity activity, int walkProfile, int handMode) {
            int a = (int)activity;
            if (a > 0 && a < ActivityClipNames.GetLength(0) && (uint)handMode < 3u) {
                var cached = ActivityClipNames[a, handMode];
                if (cached != null) return cached;
            }
            return PassengerAppearance.ClipName(activity, walkProfile, handMode);
        }

        static Matrix4x4 ContactShadowMatrix(in Vector3 pos, float sx, float sz) {
            var m = default(Matrix4x4);
            m.m00 = sx;
            m.m11 = 1f;
            m.m22 = sz;
            m.m33 = 1f;
            m.m03 = pos.x;
            m.m13 = pos.y + StationContactShadowAssets.PassengerLiftY;
            m.m23 = pos.z;
            return m;
        }

        readonly struct LodCameraParams {
            public readonly bool HasCamera;
            public readonly Vector3 Position;
            public readonly bool Orthographic;
            public readonly float OrthoHeight;
            public readonly float NearClip;
            public readonly float TwoTanHalfFov;
            public readonly int Profile;

            public LodCameraParams(Camera camera) {
                int baseProfile = (int)ModelDetailTiers.Active;
                if (camera == null) {
                    Profile = baseProfile;
                    HasCamera = false;
                    Position = Vector3.zero;
                    Orthographic = false;
                    OrthoHeight = 0f;
                    NearClip = 0.01f;
                    TwoTanHalfFov = 1f;
                    return;
                }
                HasCamera = true;
                Position = camera.transform.position;
                Orthographic = camera.orthographic;
                Profile = baseProfile ^ (1 << 20) ^ (Orthographic ? (1 << 21) : 0);
                OrthoHeight = 2f * camera.orthographicSize;
                NearClip = camera.nearClipPlane;
                TwoTanHalfFov = 2f * Mathf.Tan(camera.fieldOfView * Mathf.Deg2Rad * 0.5f);
            }

            public float ViewScale => Orthographic ? OrthoHeight : TwoTanHalfFov;
        }

        readonly Dictionary<int, PassengerCrowdActor> actors = new Dictionary<int, PassengerCrowdActor>();
        readonly Dictionary<string, List<PassengerCrowdActor>> inactiveByRecipe =
            new Dictionary<string, List<PassengerCrowdActor>>(StringComparer.Ordinal);
        readonly HashSet<int> seen = new HashSet<int>();
        readonly List<int> goneScratch = new List<int>();
        readonly List<Diagnostic> diagnostics = new List<Diagnostic>();
        readonly HashSet<string> reported = new HashSet<string>(StringComparer.Ordinal);
        readonly Plane[] frustumPlanes = new Plane[6];
        readonly Vector3[] frustumNormals = new Vector3[6];
        readonly float[] frustumEffectiveDistances = new float[6];
        const int MaxSteadyAnimationSamplesPerFrame = 320;
        const int MaxInitialAnimationSamplesPerFrame = 128;
        const int MaxLodMeshSwapsPerFrame = 48;
        const int MaxNewSpawnsPerFrame = 24;
        static int globalSamplesFrame = -1;
        static int globalSteadySamplesBudgetLeft;
        static int globalLodSwapsBudgetLeft;
        static int globalNewSpawnsBudgetLeft;
        int animationRoundRobinOffset;
        readonly List<Matrix4x4> contactShadowMatrices = new List<Matrix4x4>();
        Matrix4x4[] contactShadowSlice;
        Material contactShadowMaterial;
        MaterialPropertyBlock toneBlock;
        bool posing;

        /// <summary>Active crowd contact-shadow blobs queued for this frame's instanced draw.</summary>
        public int ContactShadowCount => contactShadowMatrices.Count;
        /// <summary>
        /// Optional camera override for deterministic frustum culling and LOD tests in EditMode.
        /// Null in production (uses the active view/exploded camera while playing).
        /// </summary>
        public Camera FrustumCameraOverride { get; set; }
        /// <summary>
        /// Optional per-frame animation sample budget override for deterministic EditMode tests.
        /// Null uses <see cref="MaxSteadyAnimationSamplesPerFrame"/> in PlayMode and unlimited in EditMode.
        /// </summary>
        public int? AnimationSampleBudgetOverride { get; set; }
        /// <summary>
        /// Optional per-frame LOD mesh swap budget override for deterministic EditMode tests.
        /// Null uses <see cref="MaxLodMeshSwapsPerFrame"/> in PlayMode and unlimited in EditMode.
        /// </summary>
        public int? LodSwapBudgetOverride { get; set; }
        /// <summary>
        /// Optional per-frame cold prefab instantiation budget override for deterministic tests.
        /// Null uses <see cref="MaxNewSpawnsPerFrame"/> in PlayMode and unlimited in EditMode.
        /// </summary>
        public int? NewSpawnBudgetOverride { get; set; }
        AnimePeopleCatalogue animeCatalogue;
        ModelDetailTier lastActiveDetailTier = (ModelDetailTier)(-1);
        Shader animeShader;
        readonly Dictionary<Texture2D, Material> animeHairMaterials = new Dictionary<Texture2D, Material>();
        Material animeFallbackHairMaterial;
        Material animeBagMaterial;
        readonly Dictionary<Texture2D, Material> animeOutfitMaterials = new Dictionary<Texture2D, Material>();
        MaterialPropertyBlock animePropBlock;
        StationWorldView world;
        PassengerSupportResolver supportResolver;
        Action<PassengerCrowdActor, PassengerPose> spawned;
        Action<Diagnostic> reportedTo;

        public bool IsAnimeMode => animeCatalogue != null;
        public AnimePeopleCatalogue AnimeCatalogue => animeCatalogue;

        public int Spawned => actors.Count;
        public int VisibleActors { get; private set; }
        public int PosedThisFrame { get; private set; }
        public int SampledThisFrame { get; private set; }
        public int LodSwapsThisFrame { get; private set; }
        public int SkippedHiddenAnimationThisFrame { get; private set; }
        public int SkippedUnchangedAnimationThisFrame { get; private set; }
        public int FrustumCulledThisFrame { get; private set; }
        public double LastSimTime { get; private set; }
        public IReadOnlyList<Diagnostic> Diagnostics => diagnostics;

        public static PassengerCrowdView Build(Transform parent, AnimePeopleCatalogue animeCatalogue,
            Action<PassengerCrowdActor, PassengerPose> spawned = null, Action<Diagnostic> diagnostic = null) {
            if (parent == null) throw new ArgumentNullException(nameof(parent));
            if (animeCatalogue == null) throw new ArgumentNullException(nameof(animeCatalogue));
            var view = parent.gameObject.AddComponent<PassengerCrowdView>();
            view.animeCatalogue = animeCatalogue;
            view.spawned = spawned;
            view.reportedTo = diagnostic;
            return view;
        }

        static void SetActorForceRenderingOff(PassengerCrowdActor actor, bool off) {
            if (actor == null) return;
            actor.ForceRenderingOff = off;
            if (actor.Skin != null) actor.Skin.forceRenderingOff = off;
            if (actor.HairSkin != null) actor.HairSkin.forceRenderingOff = off;
            if (actor.BagSkin != null) actor.BagSkin.forceRenderingOff = off || actor.AppliedLodTier == ModelDetailTier.Low;
            if (actor.ContactRig?.PaymentRenderer != null) actor.ContactRig.PaymentRenderer.forceRenderingOff = off;
        }

        Shader ResolveAnimeShader() {
            if (animeShader == null) {
                animeShader = Shader.Find(AnimePeopleCatalogue.ShaderName)
                    ?? Shader.Find("Universal Render Pipeline/Lit")
                    ?? Shader.Find("Unlit/Texture");
            }
            return animeShader;
        }

        Material GetAnimeOutfitMaterial(Texture2D atlas) {
            if (atlas != null && animeOutfitMaterials.TryGetValue(atlas, out var cached) && cached != null) return cached;
            var mat = new Material(ResolveAnimeShader()) {
                name = "anime-outfit-" + (atlas != null ? atlas.name : "blank"),
                enableInstancing = false,
            };
            if (atlas != null && mat.HasProperty(AtlasProp)) mat.SetTexture(AtlasProp, atlas);
            if (mat.HasProperty(BaseColorProp)) mat.SetColor(BaseColorProp, Color.white);
            if (mat.HasProperty(TintColorProp)) mat.SetColor(TintColorProp, Color.white);
            if (mat.HasProperty(ToneProp)) mat.SetFloat(ToneProp, 1f);
            if (atlas != null) animeOutfitMaterials[atlas] = mat;
            return mat;
        }

        Material GetAnimeHairMaterial(AnimePersonBody body, int cutIndex) {
            Texture2D atlas = null;
            animeCatalogue?.TryGetHairAtlas(body, cutIndex, out atlas);
            if (atlas != null && animeHairMaterials.TryGetValue(atlas, out var cached) && cached != null) return cached;
            if (atlas == null && animeFallbackHairMaterial != null) return animeFallbackHairMaterial;
            var mat = new Material(ResolveAnimeShader()) {
                name = "anime-hair-" + (atlas != null ? atlas.name : "shared"),
                enableInstancing = false,
            };
            if (atlas != null && mat.HasProperty(AtlasProp)) {
                mat.SetTexture(AtlasProp, atlas);
            }
            if (mat.HasProperty(BaseColorProp)) mat.SetColor(BaseColorProp, Color.white);
            if (mat.HasProperty(TintColorProp)) mat.SetColor(TintColorProp, Color.white);
            if (mat.HasProperty(ToneProp)) mat.SetFloat(ToneProp, 1f);
            if (atlas != null) animeHairMaterials[atlas] = mat;
            else animeFallbackHairMaterial = mat;
            return mat;
        }

        Material GetAnimeBagMaterial() {
            if (animeBagMaterial != null) return animeBagMaterial;
            animeBagMaterial = new Material(ResolveAnimeShader()) {
                name = "anime-bag-shared",
                enableInstancing = false,
            };
            if (animeCatalogue?.bagAtlas != null && animeBagMaterial.HasProperty(AtlasProp)) {
                animeBagMaterial.SetTexture(AtlasProp, animeCatalogue.bagAtlas);
            }
            if (animeBagMaterial.HasProperty(BaseColorProp)) animeBagMaterial.SetColor(BaseColorProp, Color.white);
            if (animeBagMaterial.HasProperty(TintColorProp)) animeBagMaterial.SetColor(TintColorProp, Color.white);
            if (animeBagMaterial.HasProperty(ToneProp)) animeBagMaterial.SetFloat(ToneProp, 1f);
            return animeBagMaterial;
        }

        void DisposeAnimeMaterials() {
            if (animeFallbackHairMaterial != null) { DestroyNow(animeFallbackHairMaterial); animeFallbackHairMaterial = null; }
            foreach (var mat in animeHairMaterials.Values) {
                if (mat != null) DestroyNow(mat);
            }
            animeHairMaterials.Clear();
            if (animeBagMaterial != null) { DestroyNow(animeBagMaterial); animeBagMaterial = null; }
            foreach (var mat in animeOutfitMaterials.Values) {
                if (mat != null) DestroyNow(mat);
            }
            animeOutfitMaterials.Clear();
        }

        public void BindWorld(StationWorldView stationWorld, PassengerSupportResolver resolver = null) {
            if (!ReferenceEquals(world, stationWorld)) {
                if (world != null) world.VisibilityApplied -= RefreshVisibleCount;
                world = stationWorld;
                if (world != null) world.VisibilityApplied += RefreshVisibleCount;
            }
            supportResolver = resolver ?? (stationWorld != null && stationWorld.Document != null
                ? new PassengerSupportResolver(stationWorld.Document, stationWorld.Index)
                : null);
        }

        public void SetSupportResolver(PassengerSupportResolver resolver) {
            supportResolver = resolver;
        }

        public bool TryGetActor(int simId, out PassengerCrowdActor actor) => actors.TryGetValue(simId, out actor);

        public bool TryPick(Ray ray, float blocker, out int id, StationPickContext context = default) =>
            TryPick(ray, blocker, out id, out _, context);

        public bool TryPick(Ray ray, float blocker, out int id, out float hitDistance, StationPickContext context = default) {
            id = 0;
            hitDistance = float.PositiveInfinity;
            blocker = Mathf.Min(blocker, context.MaxDistance);
            foreach (var pair in actors) {
                var actor = pair.Value;
                if (!actor.Visible || !actor.ActiveInFrame || actor.FrustumCulled || actor.Skin == null || !actor.Skin.enabled) continue;
                if ((context.CullingMask & (1 << actor.Skin.gameObject.layer)) == 0 ||
                    !actor.Skin.bounds.IntersectRay(ray, out float distance) ||
                    distance < context.MinDistance || distance >= blocker) continue;
                var point = StationCoordinates.WorldToDocument(ray.GetPoint(distance));
                if (world?.Visibility != null && !world.Visibility.IsPointKept(point)) continue;
                id = pair.Key;
                blocker = distance;
                hitDistance = distance;
            }
            return id != 0;
        }

        /// <summary>All instantiated actors, for diagnostics and tests.</summary>
        public IEnumerable<PassengerCrowdActor> Actors => actors.Values;

        readonly Plane[] captureFrustumPlanes = new Plane[6];

        /// <summary>
        /// Temporarily un-cull sampled passengers inside a secondary CCTV capture camera's frustum
        /// without touching their <see cref="PassengerCrowdActor.ForceRenderingOff"/> state; call
        /// <see cref="RestoreAfterCapture"/> immediately after rendering the capture camera.
        /// </summary>
        public void PrepareForCaptureCamera(Camera camera, float maxDistance, List<PassengerCrowdActor> unhidden) {
            if (camera == null || unhidden == null || actors.Count == 0) return;
            GeometryUtility.CalculateFrustumPlanes(camera, captureFrustumPlanes);
            var eye = camera.transform.position;
            float maxDistSq = maxDistance * maxDistance;
            int followId = world?.Visibility != null ? world.Visibility.State.FollowPassenger : -1;

            foreach (var actor in actors.Values) {
                if (actor == null || !actor.ForceRenderingOff || !actor.Sampled || actor.Skin == null) continue;
                if (actor.SimId == followId || !actor.RootActive || actor.RootTransform == null) continue;
                if (actor.Target != null && actor.Target.LastMode == StationDrawMode.Hidden) continue;
                var pos = actor.HasPendingTransform && !float.IsNaN(actor.PendingPosition.x)
                    ? actor.PendingPosition
                    : actor.LastPosition;
                if (float.IsNaN(pos.x)) continue;
                if ((pos - eye).sqrMagnitude > maxDistSq) continue;
                var bounds = new Bounds(pos + new Vector3(0f, FrustumBoundsCenterY, 0f),
                    new Vector3(FrustumBoundsExtentXZ * 2f, FrustumBoundsExtentY * 2f, FrustumBoundsExtentXZ * 2f));
                if (!StationInstancedSurfaceDrawer.IntersectsFrustum(captureFrustumPlanes, in bounds, 0.5f)) continue;
                if (actor.HasPendingTransform && !float.IsNaN(actor.PendingPosition.x)) {
                    actor.RootTransform.position = actor.PendingPosition;
                    if (!double.IsNaN(actor.PendingHeading)) {
                        actor.RootTransform.rotation = Quaternion.Euler(0f, (float)(90.0 - actor.PendingHeading * (180.0 / Math.PI)), 0f);
                    }
                    actor.HasPendingTransform = false;
                }
                actor.Skin.forceRenderingOff = false;
                if (actor.HairSkin != null) actor.HairSkin.forceRenderingOff = false;
                if (actor.BagSkin != null) actor.BagSkin.forceRenderingOff = false;
                if (actor.ContactRig?.PaymentRenderer != null) actor.ContactRig.PaymentRenderer.forceRenderingOff = false;
                unhidden.Add(actor);
            }
        }

        public static void RestoreAfterCapture(List<PassengerCrowdActor> unhidden) {
            if (unhidden == null) return;
            for (int i = 0; i < unhidden.Count; i++) {
                var actor = unhidden[i];
                if (actor != null && actor.ForceRenderingOff) {
                    if (actor.Skin != null) actor.Skin.forceRenderingOff = true;
                    if (actor.HairSkin != null) actor.HairSkin.forceRenderingOff = true;
                    if (actor.BagSkin != null) actor.BagSkin.forceRenderingOff = true;
                    if (actor.ContactRig?.PaymentRenderer != null) actor.ContactRig.PaymentRenderer.forceRenderingOff = true;
                }
            }
        }

        void PrepareFrustumPlanes(Camera camera) {
            GeometryUtility.CalculateFrustumPlanes(camera, frustumPlanes);
            for (int i = 0; i < 6; i++) {
                var n = frustumPlanes[i].normal;
                frustumNormals[i] = n;
                frustumEffectiveDistances[i] =
                    n.y * FrustumBoundsCenterY +
                    Mathf.Abs(n.x) * FrustumBoundsExtentXZ +
                    Mathf.Abs(n.y) * FrustumBoundsExtentY +
                    Mathf.Abs(n.z) * FrustumBoundsExtentXZ +
                    frustumPlanes[i].distance;
            }
        }

        bool IsPassengerInFrustum(in Vector3 worldPos) {
            for (int i = 0; i < 6; i++) {
                var n = frustumNormals[i];
                if (n.x * worldPos.x + n.y * worldPos.y + n.z * worldPos.z + frustumEffectiveDistances[i] < 0f) {
                    return false;
                }
            }
            return true;
        }

        /// <summary>
        /// Pose the complete actor set for one simulation frame. No wall clock is
        /// read: the same poses always produce the same clips and the same times.
        /// </summary>
        public void Render(IReadOnlyList<PassengerPose> poses, double simTimeSeconds = 0, bool checkGone = true) {
            LastSimTime = simTimeSeconds;
            if (checkGone) seen.Clear();
            PosedThisFrame = 0;
            SampledThisFrame = 0;
            LodSwapsThisFrame = 0;
            SkippedHiddenAnimationThisFrame = 0;
            SkippedUnchangedAnimationThisFrame = 0;
            FrustumCulledThisFrame = 0;
            var rig = StationViewFeature.Active;
            var cam = rig != null && rig.viewCamera != null ? rig.viewCamera : Camera.main;
            var overrideCam = FrustumCameraOverride;
            var lodCamera = overrideCam != null
                ? overrideCam
                : (StationExplodedView.IsStandaloneActive
                    ? StationViewFeature.ActiveExploded?.ViewerCamera : cam);
            bool hasCam = (Application.isPlaying || overrideCam != null) && lodCamera != null;
            Vector3 camPos = hasCam ? lodCamera.transform.position : Vector3.zero;
            var lodParams = new LodCameraParams(lodCamera);
            bool hasFrustum = (Application.isPlaying || overrideCam != null) && lodCamera != null;
            if (hasFrustum) PrepareFrustumPlanes(lodCamera);
            int frameNow = Time.frameCount;
            if (!Application.isPlaying || AnimationSampleBudgetOverride.HasValue || LodSwapBudgetOverride.HasValue || NewSpawnBudgetOverride.HasValue || globalSamplesFrame != frameNow) {
                globalSamplesFrame = frameNow;
                globalSteadySamplesBudgetLeft = AnimationSampleBudgetOverride ?? (Application.isPlaying ? MaxSteadyAnimationSamplesPerFrame : int.MaxValue);
                globalLodSwapsBudgetLeft = LodSwapBudgetOverride ?? (Application.isPlaying ? MaxLodMeshSwapsPerFrame : int.MaxValue);
                globalNewSpawnsBudgetLeft = NewSpawnBudgetOverride ?? (Application.isPlaying ? MaxNewSpawnsPerFrame : int.MaxValue);
            }
            var activeDetailTier = ModelDetailTiers.Active;
            if (lastActiveDetailTier != activeDetailTier) {
                lastActiveDetailTier = activeDetailTier;
                animeCatalogue?.ReleaseUnusedLodTiers(activeDetailTier);
            }
            var vis = world != null ? world.Visibility : null;
            int followId = rig?.Visibility != null ? rig.Visibility.State.FollowPassenger : 0;
            int shadowFollowId = vis != null ? vis.State.FollowPassenger : -1;
            bool everyStorey = vis == null || vis.State.HideUi || vis.State.Cutaway;
            int activeLevel = vis != null ? vis.State.ActiveLevel : 0;
            bool hideGround = vis != null && vis.State.HideGround;
            bool sectionClip = vis != null && vis.SectionClipping;
            var grid = vis != null ? vis.State.Grid : (world != null
                ? StationLevelGrid.FromDocument(world.Document)
                : default);
            var trainRenderer = TrainConsistRenderer.Current;

            contactShadowMatrices.Clear();
            int visibleCount = 0;
            if (poses != null) {
                int poseCount = poses.Count;
                int startOffset = (Application.isPlaying && poseCount > 0) ? (animationRoundRobinOffset % poseCount) : 0;
                if (Application.isPlaying && poseCount > 0) {
                    animationRoundRobinOffset = (animationRoundRobinOffset + MaxSteadyAnimationSamplesPerFrame) % poseCount;
                }
                posing = true;
                try {
                    for (int n = 0; n < poseCount; n++) {
                        int i = startOffset + n;
                        if (i >= poseCount) i -= poseCount;
                        var pose = poses[i];
                        if (!pose.Visible) { Hide(pose.SimId); continue; }
                        var actor = GetOrSpawn(pose);
                        if (actor == null) continue;
                        Pose(actor, in pose, hasCam, camPos, hasFrustum, followId, in lodParams, checkGone, in grid, sectionClip, trainRenderer);
                        if (actor.Visible && actor.ActiveInFrame) {
                            if (actor.FrustumCulled) {
                                if (world == null || actor.Target == null || actor.Target.LastMode != StationDrawMode.Hidden) {
                                    visibleCount++;
                                }
                            } else if (world == null || actor.Target == null || actor.Target.LastMode != StationDrawMode.Hidden) {
                                visibleCount++;
                                if (!actor.ForceRenderingOff &&
                                    actor.SimId != shadowFollowId &&
                                    !(hideGround && actor.LastGradeOwned) &&
                                    (vis == null || StationVisibilityRules.ContactShadowVisible(actor.LastBand, activeLevel, everyStorey, grid))) {
                                    var pos = actor.LastPosition;
                                    if (!float.IsNaN(pos.x) && (!sectionClip || vis.IsPointKept(StationCoordinates.WorldToDocument(pos)))) {
                                        contactShadowMatrices.Add(ContactShadowMatrix(in pos, actor.ShadowScaleX, actor.ShadowScaleZ));
                                    }
                                }
                            }
                        }
                    }
                } finally {
                    posing = false;
                }
            }
            if (checkGone) {
                // The feed publishes a complete frame: an actor that left the frame is
                // removed from view this frame (replay must not leave stale bodies).
                goneScratch.Clear();
                foreach (var pair in actors) {
                    if (!seen.Contains(pair.Key)) goneScratch.Add(pair.Key);
                }
                for (int i = 0; i < goneScratch.Count; i++) Hide(goneScratch[i]);
            }
            VisibleActors = visibleCount;
        }

        void LateUpdate() {
            DrawContactShadows();
        }

        /// <summary>Submit queued passenger contact shadows immediately (used before manual <c>Camera.Render</c>).</summary>
        public void DrawContactShadowsNow() {
            DrawContactShadows();
        }

        void RebuildContactShadows() {
            contactShadowMatrices.Clear();
            var activeDetailTier = ModelDetailTiers.Active;
            if (lastActiveDetailTier != activeDetailTier) {
                lastActiveDetailTier = activeDetailTier;
                animeCatalogue?.ReleaseUnusedLodTiers(activeDetailTier);
            }
            var vis = world != null ? world.Visibility : null;
            int followId = vis != null ? vis.State.FollowPassenger : -1;
            bool everyStorey = vis == null || vis.State.HideUi || vis.State.Cutaway;
            int activeLevel = vis != null ? vis.State.ActiveLevel : 0;
            bool hideGround = vis != null && vis.State.HideGround;
            bool sectionClip = vis != null && vis.SectionClipping;
            var grid = vis != null ? vis.State.Grid : default;

            foreach (var actor in actors.Values) {
                if (actor == null || !actor.Visible || !actor.ActiveInFrame || actor.FrustumCulled || actor.Root == null || !actor.Root.activeSelf) continue;
                if (actor.SimId == followId) continue;
                if (hideGround && actor.LastGradeOwned) continue;
                if (vis != null && !StationVisibilityRules.ContactShadowVisible(actor.LastBand, activeLevel, everyStorey, grid)) continue;
                var pos = actor.LastPosition;
                if (float.IsNaN(pos.x)) pos = actor.Position;
                if (sectionClip && !vis.IsPointKept(StationCoordinates.WorldToDocument(pos))) continue;
                contactShadowMatrices.Add(ContactShadowMatrix(in pos, actor.ShadowScaleX, actor.ShadowScaleZ));
            }
        }

        void DrawContactShadows() {
            int total = contactShadowMatrices.Count;
            if (total == 0 || !gameObject.activeInHierarchy) return;
            if (contactShadowMaterial == null) {
                contactShadowMaterial = StationContactShadowAssets.CreateMaterial(
                    StationContactShadowAssets.PassengerTexture(), "passenger contact shadows");
                if (contactShadowMaterial == null) return;
            }
            var activeDetailTier = ModelDetailTiers.Active;
            if (lastActiveDetailTier != activeDetailTier) {
                lastActiveDetailTier = activeDetailTier;
                animeCatalogue?.ReleaseUnusedLodTiers(activeDetailTier);
            }
            var vis = world != null ? world.Visibility : null;
            if (vis != null && contactShadowMaterial.HasProperty("_SectionPlane")) {
                var normal = StationCoordinates.Direction(vis.Section.Normal);
                var point = StationCoordinates.Point(vis.Section.Point);
                contactShadowMaterial.SetVector("_SectionPlane",
                    new Vector4(normal.x, normal.y, normal.z, -Vector3.Dot(normal, point)));
                contactShadowMaterial.SetFloat("_SectionClip", vis.SectionClipping ? 1f : 0f);
            }
            var mesh = StationContactShadowAssets.QuadMesh();
            const int maxPerDraw = 1023;
            if (contactShadowSlice == null || contactShadowSlice.Length != maxPerDraw) {
                contactShadowSlice = new Matrix4x4[maxPerDraw];
            }
            for (int offset = 0; offset < total; offset += maxPerDraw) {
                int count = Mathf.Min(maxPerDraw, total - offset);
                contactShadowMatrices.CopyTo(offset, contactShadowSlice, 0, count);
                Graphics.DrawMeshInstanced(mesh, 0, contactShadowMaterial, contactShadowSlice, count,
                    null, UnityEngine.Rendering.ShadowCastingMode.Off, false, gameObject.layer);
            }
        }

        static void UpdateShadowScales(PassengerCrowdActor actor) {
            actor.ShadowScaleX = Mathf.Max(.2f, (float)actor.Look.Width * .72f);
            actor.ShadowScaleZ = Mathf.Max(.2f, (float)actor.Look.Depth * .72f);
        }

        PassengerLook BuildAnimeLook(in AnimePersonSpec spec, PassengerDetail detail) {
            var localScale = AnimePeopleGenerator.LocalScaleForPassenger(spec.Seed);
            double vs = PassengerAppearance.VisualScale;
            int profile = PassengerAppearance.WalkProfile(spec.Seed);
            var walkSpec = animeCatalogue.WalkProfile(spec.Body, profile);
            double rawDepth = localScale.z / vs;
            return new PassengerLook {
                SimId = spec.Seed,
                Detail = detail,
                IsChild = spec.IsChild,
                Age = spec.IsChild ? PassengerAge.Child : PassengerAge.Adult,
                Width = localScale.x,
                Height = localScale.y,
                Depth = localScale.z,
                Tone = 1.0,
                RawWidth = localScale.x / vs,
                RawHeight = localScale.y / vs,
                RawDepth = rawDepth,
                WalkProfile = profile,
                WalkStride = walkSpec.stride,
                WalkCycleSeconds = walkSpec.cycleSeconds,
                WalkFirstFrame = walkSpec.firstFrame,
                WalkSpeed = walkSpec.speed * rawDepth,
                OutfitIndex = spec.Outfit != null ? (spec.Outfit.Kind == AnimeOutfitKind.Daywear ? spec.Outfit.DaywearIndex : 100 + (int)spec.Outfit.StreetwearLook) : 0,
                Recipe = spec.RecipeKey,
            };
        }

        void ApplyAnimeAppearance(PassengerCrowdActor actor, in AnimePersonSpec spec, AnimeOutfitAsset outfitAsset) {
            actor.AnimeSpec = spec;
            actor.Recipe = spec.RecipeKey;
            actor.AppliedLodTier = (ModelDetailTier)(-1);
            actor.IsFarLod = false;
            var bodyMat = GetAnimeOutfitMaterial(outfitAsset.atlas);
            var bodyMats = new[] { bodyMat };
            actor.OriginalMaterials = bodyMats;
            actor.FullMaterials = bodyMats;
            actor.FullMesh = outfitAsset.mesh;
            actor.AppliedMesh = outfitAsset.mesh;
            actor.Skin.sharedMesh = outfitAsset.mesh;
            if (actor.Target != null) {
                actor.Target.SetBaseMaterials(actor.Skin, bodyMats, applyToRenderer: true);
            }
            if (world == null || actor.Target == null) {
                actor.Skin.sharedMaterials = bodyMats;
            }

            if (actor.HairSkin != null) {
                bool hasHair = animeCatalogue.TryGetHair(spec.Body, spec.HairCut, spec.WearsHat, out var hairMesh);
                actor.HairSkin.sharedMesh = hasHair ? hairMesh : null;
                actor.HairSkin.gameObject.SetActive(hasHair);
                var hairMats = new[] { GetAnimeHairMaterial(spec.Body, spec.HairCut) };
                if (actor.Target != null) {
                    actor.Target.SetBaseMaterials(actor.HairSkin, hairMats, applyToRenderer: true);
                }
                if (world == null || actor.Target == null) {
                    actor.HairSkin.sharedMaterials = hairMats;
                }
            }

            if (actor.BagSkin != null) {
                Mesh bagMesh = null;
                bool hasBag = spec.HasModularBag && animeCatalogue.TryGetBag(spec.Body, spec.BagId, out bagMesh);
                actor.BagSkin.sharedMesh = hasBag ? bagMesh : null;
                actor.BagSkin.gameObject.SetActive(hasBag);
                if (hasBag) {
                    var bagMats = new[] { GetAnimeBagMaterial() };
                    if (actor.Target != null) {
                        actor.Target.SetBaseMaterials(actor.BagSkin, bagMats, applyToRenderer: true);
                    }
                    if (world == null || actor.Target == null) {
                        actor.BagSkin.sharedMaterials = bagMats;
                    }
                }
            }

            SyncAnimePropertyBlocks(actor);
        }

        void SelectAnimeActorLod(
            PassengerCrowdActor actor,
            in LodCameraParams lodParams,
            in Vector3 worldPos,
            bool isFollowed,
            bool isOtherLevel) {
            if (actor == null || !actor.IsAnime || animeCatalogue == null) return;
            var activeTier = ModelDetailTiers.Active;
            bool isFar = HumanLodPolicy.UseFarLod(
                activeTier,
                lodParams.HasCamera,
                in lodParams.Position,
                lodParams.Orthographic,
                lodParams.ViewScale,
                in worldPos,
                isOtherLevel,
                actor.IsFarLod,
                isFollowed);
            var desiredTier = HumanLodPolicy.ResolveTier(activeTier, isFar);
            if (actor.AppliedLodTier == desiredTier) {
                actor.IsFarLod = isFar;
                return;
            }
            bool initialApply = actor.AppliedLodTier == (ModelDetailTier)(-1);
            if (!initialApply && !isFollowed && globalLodSwapsBudgetLeft <= 0) return;
            if (!initialApply) {
                globalLodSwapsBudgetLeft--;
                LodSwapsThisFrame++;
            }

            actor.IsFarLod = isFar;
            actor.AppliedLodTier = desiredTier;
            var spec = actor.AnimeSpec;
            var skinQuality = HumanLodPolicy.SkinQualityFor(desiredTier);

            if (actor.Skin != null && spec.Outfit != null &&
                animeCatalogue.TryGetOutfitMesh(spec.Body, spec.Outfit.Id, desiredTier, out var bodyMesh)) {
                if (!ReferenceEquals(actor.Skin.sharedMesh, bodyMesh)) {
                    actor.Skin.sharedMesh = bodyMesh;
                    actor.AppliedMesh = bodyMesh;
                }
                actor.Skin.quality = skinQuality;
            }
            if (actor.HairSkin != null && actor.HairSkin.gameObject.activeSelf &&
                animeCatalogue.TryGetHairMesh(spec.Body, spec.HairCut, spec.WearsHat, desiredTier, out var hairMesh)) {
                if (!ReferenceEquals(actor.HairSkin.sharedMesh, hairMesh)) {
                    actor.HairSkin.sharedMesh = hairMesh;
                }
                actor.HairSkin.quality = skinQuality;
            }
            if (actor.BagSkin != null && actor.BagSkin.gameObject.activeSelf) {
                bool dropBag = desiredTier == ModelDetailTier.Low;
                actor.BagSkin.forceRenderingOff = actor.ForceRenderingOff || dropBag;
                if (!dropBag && spec.HasModularBag &&
                    animeCatalogue.TryGetBagMesh(spec.Body, spec.BagId, desiredTier, out var bagMesh)) {
                    if (!ReferenceEquals(actor.BagSkin.sharedMesh, bagMesh)) {
                        actor.BagSkin.sharedMesh = bagMesh;
                    }
                    actor.BagSkin.quality = skinQuality;
                }
            }
        }

        void SyncAnimePropertyBlocks(PassengerCrowdActor actor) {
            if (actor == null || !actor.IsAnime) return;
            bool hasSection = actor.Target != null && actor.Target.SectionShaderActive;
            var spec = actor.AnimeSpec;
            animePropBlock ??= new MaterialPropertyBlock();

            void ApplyHairDye(SkinnedMeshRenderer r) {
                if (r == null) return;
                if (spec.IsDyedHair) {
                    animePropBlock.Clear();
                    if (hasSection) r.GetPropertyBlock(animePropBlock);
                    AnimeHairPalette.ApplyToPropertyBlock(animePropBlock, spec.HairColor);
                    r.SetPropertyBlock(animePropBlock);
                } else if (hasSection) {
                    animePropBlock.Clear();
                    r.GetPropertyBlock(animePropBlock);
                    animePropBlock.SetFloat(AnimeHairPalette.RareHairProp, 0f);
                    r.SetPropertyBlock(animePropBlock);
                } else {
                    r.SetPropertyBlock(null);
                }
            }

            ApplyHairDye(actor.Skin);
            ApplyHairDye(actor.HairSkin);

            if (actor.BagSkin != null && actor.BagSkin.gameObject.activeSelf && spec.Outfit != null) {
                animePropBlock.Clear();
                if (hasSection) actor.BagSkin.GetPropertyBlock(animePropBlock);
                animePropBlock.SetColor(TintColorProp, StationStaffUniforms.HexColor(spec.Outfit.BagColorHex));
                actor.BagSkin.SetPropertyBlock(animePropBlock);
            }
        }

        static Transform[] ResolveRuntimeBones(Transform rigRoot, string[] boneNames) {
            var map = new Dictionary<string, Transform>(boneNames.Length, StringComparer.Ordinal);
            foreach (var t in rigRoot.GetComponentsInChildren<Transform>(true)) {
                if (!map.ContainsKey(t.name)) map[t.name] = t;
            }
            var bones = new Transform[boneNames.Length];
            for (int i = 0; i < boneNames.Length; i++) {
                map.TryGetValue(boneNames[i], out bones[i]);
            }
            return bones;
        }

        static SkinnedMeshRenderer CreateAnimeSubRenderer(GameObject parent, string name, Transform[] bones, Bounds localBounds) {
            var child = new GameObject(name);
            child.transform.SetParent(parent.transform, false);
            var smr = child.AddComponent<SkinnedMeshRenderer>();
            smr.bones = bones;
            smr.rootBone = bones != null && bones.Length > 0 ? bones[0] : parent.transform;
            smr.quality = ModelDetailTiers.IsHigh() ? SkinQuality.Bone4 : SkinQuality.Bone2;
            smr.updateWhenOffscreen = false;
            smr.skinnedMotionVectors = false;
            smr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            if (Application.isPlaying && !Application.isEditor) smr.receiveShadows = false;
            smr.localBounds = localBounds;
            return smr;
        }

        PassengerCrowdActor GetOrSpawnAnime(PassengerPose pose) {
            if (actors.TryGetValue(pose.SimId, out var existing)) {
                RemoveFromInactivePool(existing);
                return existing;
            }

            var spec = AnimePeopleGenerator.GeneratePassenger(pose.SimId);
            if (!animeCatalogue.TryGetBody(spec.Body, out var bodyRig) ||
                spec.Outfit == null ||
                !animeCatalogue.TryGetOutfit(spec.Body, spec.Outfit.Id, out var outfitAsset)) {
                Diagnose("passenger-recipe-missing", pose.SimId,
                    $"anime catalogue missing body/outfit for {spec.RecipeKey}");
                return null;
            }

            string poolKey = "anime-body-" + (int)spec.Body;
            if (TryTakeInactive(poolKey, out var pooled)) {
                actors.Remove(pooled.SimId);
                pooled.SimId = pose.SimId;
                pooled.PoolKey = poolKey;
                pooled.Look = BuildAnimeLook(in spec, pose.Detail);
                UpdateShadowScales(pooled);
                pooled.HasCachedLook = true;
                pooled.CachedLookDetail = pose.Detail;
                pooled.ScaleApplied = false;
                pooled.Sampled = false;
                pooled.AnimationDirty = true;
                pooled.FrustumCulled = false;
                pooled.HasPendingTransform = false;
                pooled.PendingPosition = new Vector3(float.NaN, float.NaN, float.NaN);
                pooled.PendingHeading = double.NaN;
                SetActorForceRenderingOff(pooled, false);
                pooled.LastPosition = new Vector3(float.NaN, float.NaN, float.NaN);
                pooled.LastHeading = double.NaN;
                pooled.PlayWalkPhase = 0.0;
                pooled.HasPlayWalkPhase = false;
                pooled.SmoothedSpeed = 0f;
                pooled.SmoothedYawRate = 0f;
                pooled.LastTurnLead = 0f;
                pooled.Registered = false;
                pooled.LastBand = int.MinValue;
                pooled.LastSecondBand = int.MinValue;
                pooled.LastGradeOwned = false;
                pooled.LastToneMode = (StationDrawMode)(-1);
                pooled.LastToneSectionShader = false;
                pooled.LastOtherLevelLod = false;
                pooled.MeshTier = -1;
                pooled.HasLodCache = false;
                pooled.LastClipName = null;
                pooled.LastClip = null;
                pooled.LastClipLength = 0f;
                pooled.CachedSupportResolver = null;
                ApplyAnimeAppearance(pooled, in spec, outfitAsset);
                if (pooled.Root != null) pooled.Root.name = "passenger " + pose.SimId + " " + spec.RecipeKey;
                actors[pose.SimId] = pooled;
                return pooled;
            }

            if (globalNewSpawnsBudgetLeft <= 0) return null;
            if (globalNewSpawnsBudgetLeft < int.MaxValue) globalNewSpawnsBudgetLeft--;

            var root = Instantiate(bodyRig.rigPrefab, transform);
            root.name = "passenger " + pose.SimId + " " + spec.RecipeKey;
            var animation = root.GetComponentInChildren<Animation>(true) ?? root.AddComponent<Animation>();
            animation.enabled = false;

            var bones = ResolveRuntimeBones(root.transform, bodyRig.boneNames);
            var localBounds = new Bounds(new Vector3(0f, 0.9f, 0f), new Vector3(1.4f, 2.2f, 1.4f));
            var bodySkin = CreateAnimeSubRenderer(root, "Body", bones, localBounds);
            var hairSkin = CreateAnimeSubRenderer(root, "Hair", bones, localBounds);
            var bagSkin = CreateAnimeSubRenderer(root, "Bag", bones, localBounds);

            bodySkin.sharedMesh = outfitAsset.mesh;
            bodySkin.sharedMaterials = new[] { GetAnimeOutfitMaterial(outfitAsset.atlas) };
            hairSkin.sharedMaterials = new[] { GetAnimeHairMaterial(spec.Body, spec.HairCut) };
            bagSkin.sharedMaterials = new[] { GetAnimeBagMaterial() };

            var target = root.GetComponent<StationVisibilityTarget>() ?? root.AddComponent<StationVisibilityTarget>();
            target.Configure(StationPartRole.Actor, Array.Empty<int>(), isParked: true);
            target.Refresh();
            target.Apply(StationDrawMode.Hidden, null);

            var actor = new PassengerCrowdActor {
                SimId = pose.SimId,
                Recipe = spec.RecipeKey,
                PoolKey = poolKey,
                IsAnime = true,
                AnimeSpec = spec,
                Root = root,
                RootTransform = root.transform,
                Rig = animation.gameObject,
                LegacyAnimation = animation,
                Skin = bodySkin,
                HairSkin = hairSkin,
                BagSkin = bagSkin,
                AnimeBones = bones,
                ContactRig = new AnimeContactRig(root.transform, bones),
                Target = target,
                Look = BuildAnimeLook(in spec, pose.Detail),
                HasCachedLook = true,
                CachedLookDetail = pose.Detail,
                FullMesh = outfitAsset.mesh,
                AppliedMesh = outfitAsset.mesh,
            };
            UpdateShadowScales(actor);
            if (bodyRig.clips != null && bodyRig.clipNames != null) {
                int n = Math.Min(bodyRig.clips.Length, bodyRig.clipNames.Length);
                for (int i = 0; i < n; i++) {
                    if (bodyRig.clips[i] != null && !string.IsNullOrEmpty(bodyRig.clipNames[i])) {
                        actor.Clips[bodyRig.clipNames[i]] = bodyRig.clips[i];
                    }
                }
            }
            if (actor.Clips.Count == 0) {
                Diagnose("passenger-clip-missing", pose.SimId, spec.RecipeKey + " resolved zero anime clips");
                DestroyNow(root);
                return null;
            }
            ApplyAnimeAppearance(actor, in spec, outfitAsset);
            target.ModeApplied += mode => OnActorModeApplied(actor, mode);
            actors[pose.SimId] = actor;
            actor.Root.SetActive(false);
            actor.RootActive = false;
            return actor;
        }

        PassengerCrowdActor GetOrSpawn(PassengerPose pose) {
            return animeCatalogue != null ? GetOrSpawnAnime(pose) : null;
        }

        static AnimationClip ResolveClip(PassengerCrowdActor actor, string clipName, out float clipLength) {
            if (ReferenceEquals(clipName, actor.LastClipName)) {
                clipLength = actor.LastClipLength;
                return actor.LastClip;
            }
            if (actor.Clips.TryGetValue(clipName, out var found) && found != null) {
                actor.LastClipName = clipName;
                actor.LastClip = found;
                actor.LastClipLength = found.length;
                clipLength = actor.LastClipLength;
                return found;
            }
            clipLength = 0f;
            return null;
        }

        void Pose(PassengerCrowdActor actor, in PassengerPose source, bool hasCam, Vector3 camPos, bool hasFrustum, int followId, in LodCameraParams lodParams, bool trackSeen, in StationLevelGrid grid, bool sectionClip, TrainConsistRenderer trainRenderer) {
            if (trackSeen) seen.Add(actor.SimId);
            var pose = source;
            var contact = actor.IsAnime ? AnimeContact.Resolve(ref pose, in actor.AnimeSpec, supportResolver) : default;
            actor.LastPoseDetail = pose.Detail;

            int band = 0;
            int secondBand = 0;
            bool gradeOwned = false;
            if (world != null) {
                if (supportResolver != null) {
                    var serverId = pose.ServerId;
                    bool isStaticSupport = (string.IsNullOrEmpty(serverId) || serverId[0] != 'l') &&
                        (pose.State != StationPassengerState.Riding || pose.RidePath == null);
                    if (isStaticSupport) {
                        int fx = (int)Math.Floor(pose.X);
                        int fy = (int)Math.Floor(pose.Y);
                        int supportZ = (int)Math.Floor(pose.Z - 1.0 + 1e-3);
                        int rawCellZ = (int)Math.Floor(pose.Z + 1e-3);
                        if (ReferenceEquals(actor.CachedSupportResolver, supportResolver) &&
                            actor.CachedSupportGridBase == grid.LevelBase &&
                            actor.CachedSupportGridHeight == grid.StoreyHeight &&
                            ReferenceEquals(actor.CachedSupportGridFloors, grid.Floors) &&
                            actor.CachedSupportFx == fx &&
                            actor.CachedSupportFy == fy &&
                            actor.CachedSupportZ == supportZ &&
                            actor.CachedSupportRawZ == rawCellZ) {
                            band = actor.CachedSupportBand;
                            secondBand = band;
                            gradeOwned = actor.CachedSupportGradeOwned;
                        } else {
                            supportResolver.ResolveStatic(fx, fy, supportZ, rawCellZ, in grid, out band, out gradeOwned);
                            secondBand = band;
                            actor.CachedSupportResolver = supportResolver;
                            actor.CachedSupportGridBase = grid.LevelBase;
                            actor.CachedSupportGridHeight = grid.StoreyHeight;
                            actor.CachedSupportGridFloors = grid.Floors;
                            actor.CachedSupportFx = fx;
                            actor.CachedSupportFy = fy;
                            actor.CachedSupportZ = supportZ;
                            actor.CachedSupportRawZ = rawCellZ;
                            actor.CachedSupportBand = band;
                            actor.CachedSupportGradeOwned = gradeOwned;
                        }
                    } else if (!supportResolver.Resolve(in pose, grid, trainRenderer, out band, out secondBand, out gradeOwned)) {
                        HideActor(actor);
                        return;
                    }
                } else {
                    band = StationModuleLevels.Band(grid, Math.Floor(pose.Z - 1.0 + 1e-3));
                    secondBand = band;
                    gradeOwned = Math.Floor(pose.Z - 1.0 + 1e-3) == StationViewFeature.GroundZ;
                }
            }

            var worldPos = StationCoordinates.Point(new Vector3((float)pose.X, (float)pose.Y, (float)pose.Z));
            Vector3 prevPos = actor.LastPosition;
            bool hadPrevPos = !float.IsNaN(prevPos.x);

            // Cutaway section clipping classifies live target WorldBounds inside ApplyRuntimeTarget,
            // so when sectionClip is active ensure transform position/scale are synced before Apply.
            if (sectionClip) {
                if (!hadPrevPos || (worldPos - prevPos).sqrMagnitude > 1e-8f) {
                    actor.RootTransform.position = worldPos;
                    actor.LastPosition = worldPos;
                }
                if (!actor.ScaleApplied) {
                    actor.RootTransform.localScale = PassengerAppearance.LocalScale(actor.Look);
                    actor.ScaleApplied = true;
                }
            }

            if (world != null && actor.Target != null) {
                bool wasActive = actor.ActiveInFrame;
                actor.ActiveInFrame = true;
                bool dirty = !actor.TargetBound || !wasActive || actor.Target.Parked ||
                    actor.LastBand != band || actor.LastSecondBand != secondBand || actor.LastGradeOwned != gradeOwned ||
                    sectionClip;
                if (secondBand != band) {
                    actor.BandPair[0] = band;
                    actor.BandPair[1] = secondBand;
                    actor.Target.levels = actor.BandPair;
                } else {
                    actor.BandSlot[0] = band;
                    actor.Target.levels = actor.BandSlot;
                }
                actor.Target.gradeOwned = gradeOwned;
                actor.Target.parked = false;
                actor.LastBand = band;
                actor.LastSecondBand = secondBand;
                actor.LastGradeOwned = gradeOwned;
                if (!actor.TargetBound) {
                    actor.TargetBound = true;
                    world.BindRuntimeTarget(actor.Target);
                } else if (dirty) {
                    world.ApplyRuntimeTarget(actor.Target);
                } else {
                    actor.Visible = actor.Target.LastMode != StationDrawMode.Hidden;
                }
            } else {
                bool wasActive = actor.ActiveInFrame;
                actor.ActiveInFrame = true;
                if (actor.Target != null) {
                    if (!wasActive || actor.Target.Parked || actor.Target.LastMode != StationDrawMode.Base) {
                        actor.Target.parked = false;
                        actor.Target.Apply(StationDrawMode.Base, null);
                    }
                } else if (actor.Skin != null && !actor.Skin.enabled) {
                    actor.Skin.enabled = true;
                }
                actor.Visible = true;
            }

            if (!actor.Visible) {
                actor.PendingPosition = worldPos;
                actor.PendingHeading = pose.Heading;
                actor.HasPendingTransform = true;
                SkippedHiddenAnimationThisFrame++;
                PosedThisFrame++;
                if (!actor.Registered) {
                    actor.Registered = true;
                    spawned?.Invoke(actor, pose);
                }
                return;
            }

            bool isFollowed = actor.SimId == followId;
            if (hasFrustum && !isFollowed && !IsPassengerInFrustum(in worldPos) &&
                !(world?.Glazing.KeepsNearbyPassenger(worldPos) ?? false)) {
                actor.PendingPosition = worldPos;
                actor.PendingHeading = pose.Heading;
                actor.HasPendingTransform = true;
                if (!actor.FrustumCulled) {
                    actor.FrustumCulled = true;
                    if (!actor.ForceRenderingOff && actor.Skin != null) {
                        SetActorForceRenderingOff(actor, true);
                    }
                }
                SkippedHiddenAnimationThisFrame++;
                FrustumCulledThisFrame++;
                PosedThisFrame++;
                if (!actor.Registered) {
                    actor.Registered = true;
                    spawned?.Invoke(actor, pose);
                }
                return;
            }

            if (actor.FrustumCulled) {
                actor.FrustumCulled = false;
            }
            actor.HasPendingTransform = false;
            actor.PendingPosition = worldPos;
            actor.PendingHeading = pose.Heading;

            float distSq = hasCam ? (worldPos - camPos).sqrMagnitude : 0f;
            float posThresholdSq = (Application.isPlaying && hasCam && !isFollowed && distSq > 400f) ? 1e-4f : 1e-8f;
            Vector3 frameDelta = hadPrevPos ? (worldPos - prevPos) : Vector3.zero;
            float planarStepSq = frameDelta.x * frameDelta.x + frameDelta.z * frameDelta.z;
            float planarStep = planarStepSq > 1e-10f && planarStepSq < 1.5f * 1.5f ? Mathf.Sqrt(planarStepSq) : 0f;
            bool posMoved = !hadPrevPos || (worldPos - prevPos).sqrMagnitude > posThresholdSq;
            bool posDirty = float.IsNaN(actor.LastPosition.x) || (worldPos - actor.LastPosition).sqrMagnitude > posThresholdSq;

            bool contacting = contact.Mode != AnimeContact.Kind.None;
            bool onFootFree = Application.isPlaying && !isFollowed && !contacting && pose.RidePath == null &&
                (pose.State == StationPassengerState.Walking || pose.State == StationPassengerState.Queuing);
            float dt = Application.isPlaying ? Mathf.Clamp(Time.deltaTime, 0f, 0.05f) : 0f;
            if (onFootFree && dt > 1e-4f) {
                float instSpeed = planarStep / dt;
                float speedAlpha = 1f - Mathf.Exp(-dt * 12f);
                actor.SmoothedSpeed += (instSpeed - actor.SmoothedSpeed) * speedAlpha;
            } else if (!Application.isPlaying || !onFootFree) {
                actor.SmoothedSpeed = 0f;
            }

            double displayHeading = pose.Heading;
            float turnLeadRad = 0f;
            float yawStepAbs = 0f;
            if (onFootFree && !double.IsNaN(actor.LastHeading) && dt > 1e-4f) {
                // Aim the actor directly along its actual rendered floor velocity whenever moving,
                // so bodies never crab-walk or slide sideways relative to their facing direction.
                double targetHeading = (planarStep > 0.002f && actor.SmoothedSpeed > 0.14f)
                    ? Math.Atan2(frameDelta.z, frameDelta.x)
                    : pose.Heading;
                double delta = targetHeading - actor.LastHeading;
                while (delta > Math.PI) delta -= Math.PI * 2.0;
                while (delta < -Math.PI) delta += Math.PI * 2.0;
                if (Math.Abs(delta) > 1e-4) {
                    double t = 1.0 - Math.Exp(-dt * 11.0);
                    double maxStep = 5.5 * dt;
                    double step = delta * t;
                    if (step > maxStep) step = maxStep;
                    else if (step < -maxStep) step = -maxStep;
                    displayHeading = actor.LastHeading + step;
                    double rem = targetHeading - displayHeading;
                    while (rem > Math.PI) rem -= Math.PI * 2.0;
                    while (rem < -Math.PI) rem += Math.PI * 2.0;
                    turnLeadRad = (float)rem;
                    yawStepAbs = (float)Math.Abs(step);
                    float instRate = (float)(step / dt);
                    actor.SmoothedYawRate += (instRate - actor.SmoothedYawRate) * (1f - Mathf.Exp(-dt * 12f));
                } else {
                    actor.SmoothedYawRate *= Mathf.Exp(-dt * 14f);
                }
            } else {
                actor.SmoothedYawRate = 0f;
            }
            bool rotDirty = double.IsNaN(actor.LastHeading) || Math.Abs(displayHeading - actor.LastHeading) > 1e-5;
            if (posDirty && rotDirty) {
                actor.RootTransform.SetPositionAndRotation(worldPos, PassengerAppearance.Rotation(displayHeading));
                actor.LastPosition = worldPos;
                actor.LastHeading = displayHeading;
            } else if (posDirty) {
                actor.RootTransform.position = worldPos;
                actor.LastPosition = worldPos;
            } else if (rotDirty) {
                actor.RootTransform.rotation = PassengerAppearance.Rotation(displayHeading);
                actor.LastHeading = displayHeading;
            }
            if (!actor.ScaleApplied) {
                actor.RootTransform.localScale = PassengerAppearance.LocalScale(actor.Look);
                actor.ScaleApplied = true;
            }
            if (!actor.RootActive) {
                actor.Root.SetActive(true);
                actor.RootActive = true;
            }
            if (actor.ForceRenderingOff != isFollowed && actor.Skin != null && (actor.Sampled || isFollowed)) {
                SetActorForceRenderingOff(actor, isFollowed);
            }

            var currentMode = (world != null && actor.Target != null) ? actor.Target.LastMode : StationDrawMode.Base;
            bool isOtherLevel = currentMode == StationDrawMode.Ghost || currentMode == StationDrawMode.Clear;
            SelectAnimeActorLod(actor, in lodParams, in worldPos, isFollowed, isOtherLevel);
            bool currentSectionShader = actor.Target != null && actor.Target.SectionShaderActive;
            if (actor.LastToneMode != currentMode || actor.LastToneSectionShader != currentSectionShader) {
                SyncActorTone(actor, currentMode);
            }

            bool payment = actor.IsAnime && (pose.Activity == PassengerActivity.Card || pose.Activity == PassengerActivity.Qr);
            bool simWalking = (payment || pose.Activity == PassengerActivity.Walk) &&
                !(pose.WalkWeight <= .5 && (pose.HasWalkWeight || pose.WalkWeight > 1e-6));
            bool turnStepping = onFootFree &&
                (pose.Activity == PassengerActivity.Walk || payment || pose.Activity == PassengerActivity.Wait || pose.Activity == PassengerActivity.Queue) &&
                (Mathf.Abs(turnLeadRad) > 0.20f || Mathf.Abs(actor.SmoothedYawRate) > 1.25f);
            bool movingOnFoot = onFootFree && actor.SmoothedSpeed > 0.10f &&
                (pose.Activity == PassengerActivity.Walk || payment || pose.Activity == PassengerActivity.Wait || pose.Activity == PassengerActivity.Queue);
            bool walking = simWalking || turnStepping || movingOnFoot;
            // Reserve close/mid-range movement even on busy frames so visible legs stay locked to root motion.
            // The explicit test/benchmark cap stays authoritative.
            bool priority = actor.IsAnime && !AnimationSampleBudgetOverride.HasValue && hasCam && distSq < 40 * 40 &&
                (walking || contacting || actor.LastContact != contact.Mode);
            // Fast path: once this frame's animation sample budget is exhausted, skip clip/gait
            // math for already-sampled non-followed actors (the rig retains its last valid pose).
            if (actor.Sampled && !actor.AnimationDirty && !isFollowed && !priority && globalSteadySamplesBudgetLeft <= 0) {
                SkippedUnchangedAnimationThisFrame++;
                PosedThisFrame++;
                if (!actor.Registered) {
                    actor.Registered = true;
                    spawned?.Invoke(actor, pose);
                }
                return;
            }

            // During large train-alighting bursts in PlayMode, cap initial unsampled bursts per frame
            // and keep deferred unsampled actors hidden for 1 frame so zero T-poses ever render.
            if (!actor.Sampled && !isFollowed && Application.isPlaying && !AnimationSampleBudgetOverride.HasValue &&
                SampledThisFrame >= MaxInitialAnimationSamplesPerFrame) {
                if (!actor.ForceRenderingOff && actor.Skin != null) {
                    SetActorForceRenderingOff(actor, true);
                }
                SkippedUnchangedAnimationThisFrame++;
                PosedThisFrame++;
                if (!actor.Registered) {
                    actor.Registered = true;
                    spawned?.Invoke(actor, pose);
                }
                return;
            }

            double activityTime = pose.ActivitySeconds;
            var activity = pose.Activity;
            if (activity == PassengerActivity.Escalator || activity == PassengerActivity.EscalatorLeft) {
                if (pose.RideSeconds > 0)
                    activityTime = PassengerAppearance.RailTimeline(pose.RideProgress * pose.RideSeconds, pose.RideSeconds, pose.RailVariant);
                activity = AnimePeopleGenerator.DisplayedActivity(activity, in actor.AnimeSpec, activityTime);
            }
            string clipName;
            float time;
            AnimationClip chosen;
            if (activity == PassengerActivity.Walk || payment || contacting || turnStepping || movingOnFoot) {
                bool stand = !walking;
                if (stand) {
                    clipName = IdleClipName;
                    time = 0f;
                    chosen = ResolveClip(actor, clipName, out _);
                } else {
                    // WalkDistance already includes the simulation multiplier. Account for
                    // the stride actually baked for each skeleton, especially children.
                    // In PlayMode, integrate stride phase incrementally from actual rendered root
                    // travel + turn pivot arc so switching between WalkSlow and Walk/WalkFast
                    // never pops phase and feet stay locked 1:1 to floor displacement.
                    int walkProfile = actor.Look.WalkProfile;
                    if (Application.isPlaying && onFootFree &&
                        (turnStepping || (actor.SmoothedSpeed > 0.01f && actor.SmoothedSpeed < 0.78f))) {
                        walkProfile = 0;
                    }
                    clipName = PassengerAppearance.WalkClipName(walkProfile);
                    chosen = ResolveClip(actor, clipName, out float walkClipLength);
                    float cycleLen = walkClipLength > 0f ? walkClipLength : 1.12f;
                    if (contact.Mode == AnimeContact.Kind.Stairs) {
                        time = AnimeContactRig.StairWalkTime(in contact, cycleLen);
                        actor.HasPlayWalkPhase = false;
                    } else if (Application.isPlaying && onFootFree) {
                        if (!actor.HasPlayWalkPhase) {
                            double initDist = pose.WalkDistance / actor.ContactRig.StrideScale;
                            var initGait = PassengerAppearance.Gait(in actor.Look, walkProfile, initDist, pose.WalkPhase, pose.WalkWeight);
                            actor.PlayWalkPhase = initGait.Frame / PassengerAppearance.WalkFrames;
                            actor.HasPlayWalkPhase = true;
                        } else {
                            double moved = posMoved ? planarStep : 0.0;
                            double turnArc = turnStepping ? yawStepAbs * 0.24 : 0.0;
                            double stepMeters = moved > turnArc ? moved : turnArc;
                            if (stepMeters > 1e-6) {
                                double profileStride = walkProfile == actor.Look.WalkProfile && actor.Look.WalkStride > 0
                                    ? actor.Look.WalkStride
                                    : PassengerAppearance.DefaultWalkProfiles[walkProfile].stride;
                                double depth = actor.Look.Depth > 0 ? actor.Look.Depth : 1.0;
                                double strideMeters = profileStride * depth * actor.ContactRig.StrideScale;
                                if (strideMeters > 1e-4) {
                                    actor.PlayWalkPhase = (actor.PlayWalkPhase + stepMeters / strideMeters) % 1.0;
                                }
                            }
                        }
                        time = (float)(actor.PlayWalkPhase * cycleLen);
                    } else {
                        double distance = pose.WalkDistance / actor.ContactRig.StrideScale;
                        var gait = PassengerAppearance.Gait(in actor.Look, walkProfile, distance, pose.WalkPhase, pose.WalkWeight);
                        time = (float)gait.SampleTime;
                    }
                }
            } else {
                int hand = AnimePeopleGenerator.ActionMode(in actor.AnimeSpec, activity, pose.PreferredHand);
                clipName = CachedActivityClipName(activity, actor.Look.WalkProfile, hand);
                chosen = ResolveClip(actor, clipName, out float clipLength);
                time = (float)PassengerAppearance.ActivitySampleTime(activity, activityTime, chosen != null ? clipLength : 0f);
            }
            if (chosen == null) {
                Diagnose("passenger-clip-missing", pose.SimId, actor.Recipe + " has no clip " + clipName);
                HideActor(actor);
                return;
            }

            bool sameClip = actor.Sampled && !actor.AnimationDirty &&
                (ReferenceEquals(actor.ClipName, clipName) || string.Equals(actor.ClipName, clipName, StringComparison.Ordinal));
            float minDelta = 1e-4f;
            if (sameClip && hasCam && !isFollowed) {
                if (distSq > 75f * 75f) minDelta = walking ? 0.055f : 0.125f;
                else if (distSq > 35f * 35f) minDelta = walking ? 0.033f : 0.066f;
                else if (Application.isPlaying) minDelta = walking ? 0.016f : 0.033f;
            }
            // Never-sampled actors and the followed passenger always sample immediately so no
            // passenger renders in T-pose. Already-sampled actors re-entering the frustum or
            // transitioning clips share the bounded per-frame budget so fast camera sweeps
            // cannot trigger hundreds of synchronous SampleAnimation calls on one frame.
            bool mustSample = !actor.Sampled || isFollowed;
            double effectiveWalkDistance = Application.isPlaying && onFootFree ? actor.PlayWalkPhase : pose.WalkDistance;
            bool turnChanged = onFootFree && Mathf.Abs(turnLeadRad - actor.LastTurnLead) > 0.03f;
            bool contactChange = actor.LastContact != contact.Mode || contacting &&
                (posMoved || rotDirty || actor.SampleActivity != pose.ActivitySeconds || actor.SampleDistance != effectiveWalkDistance);
            bool advanced = actor.IsAnime && walking && (Application.isPlaying && onFootFree
                ? (posMoved && planarStep > 0.005f) || (turnStepping && yawStepAbs > 0.02f)
                : System.Math.Abs(effectiveWalkDistance - actor.SampleDistance) > .04);
            bool wantsSample = !sameClip || contactChange || advanced || turnChanged || Mathf.Abs(actor.ClipTime - time) >= minDelta;
            bool nearOrClipChange = walking || !sameClip || !hasCam || distSq <= 35f * 35f;
            bool budgetAllows = nearOrClipChange
                ? globalSteadySamplesBudgetLeft > 0
                : globalSteadySamplesBudgetLeft > 24;
            if (mustSample || (wantsSample && (priority || budgetAllows))) {
                if (!mustSample && globalSteadySamplesBudgetLeft > 0 && globalSteadySamplesBudgetLeft < int.MaxValue) globalSteadySamplesBudgetLeft--;
                chosen.SampleAnimation(actor.Rig, Mathf.Min(time, Mathf.Max(0f, actor.LastClipLength - 0.00001f)));
                if (actor.IsAnime) {
                    bool waiting = !contacting && (activity == PassengerActivity.Wait || activity == PassengerActivity.Queue);
                    if (waiting && !walking) actor.ContactRig.LookAround(activity == PassengerActivity.Queue, time);
                    actor.ContactRig.Apply(in contact, waiting || walking || clipName == IdleClipName, actor.AnimeSpec.BagId);
                    if (onFootFree && (Mathf.Abs(turnLeadRad) > 1e-3f || Mathf.Abs(actor.SmoothedYawRate) > 0.05f)) {
                        actor.ContactRig.ApplyTurn(turnLeadRad, actor.SmoothedYawRate, actor.SmoothedSpeed);
                    }
                    AnimeSkirtDrape.Apply(actor.Skin, actor.AnimeBones, clipName, actor.AnimeSpec.BagId);
                    actor.ContactRig.ApplySeatedBag(actor.AnimeSpec.BagId, clipName);
                    actor.ContactRig.ApplyWashPose(actor.AnimeSpec.BagId, clipName);
                    if (actor.ContactRig.PaymentRenderer != null) actor.ContactRig.PaymentRenderer.forceRenderingOff = actor.ForceRenderingOff;
                    actor.LastContact = contact.Mode;
                    actor.SampleActivity = pose.ActivitySeconds;
                    actor.SampleDistance = effectiveWalkDistance;
                    actor.LastTurnLead = turnLeadRad;
                }
                actor.ClipName = clipName;
                actor.ClipTime = time;
                actor.Sampled = true;
                actor.AnimationDirty = false;
                if (actor.ForceRenderingOff != isFollowed && actor.Skin != null) {
                    SetActorForceRenderingOff(actor, isFollowed);
                }
                SampledThisFrame++;
            } else {
                SkippedUnchangedAnimationThisFrame++;
            }
            PosedThisFrame++;

            if (!actor.Registered) {
                actor.Registered = true;
                spawned?.Invoke(actor, pose);
            }
        }

        void OnActorModeApplied(PassengerCrowdActor actor, StationDrawMode mode) {
            if (actor == null) return;
            actor.Visible = actor.ActiveInFrame && mode != StationDrawMode.Hidden;
            if (posing) {
                bool hasSection = actor.Target != null && actor.Target.SectionShaderActive;
                if (actor.LastToneMode != mode || actor.LastToneSectionShader != hasSection) {
                    actor.LastToneMode = (StationDrawMode)(-1);
                }
                return;
            }
            if (!actor.Visible) {
                actor.AnimationDirty = true;
                return;
            }
            if (actor.FrustumCulled) {
                bool hasSection = actor.Target != null && actor.Target.SectionShaderActive;
                if (actor.LastToneMode != mode || actor.LastToneSectionShader != hasSection) {
                    actor.LastToneMode = (StationDrawMode)(-1);
                }
                actor.HasLodCache = false;
                return;
            }
            if (actor.HasPendingTransform) {
                actor.HasPendingTransform = false;
                var pendingPos = actor.PendingPosition;
                if (!float.IsNaN(pendingPos.x) &&
                    (float.IsNaN(actor.LastPosition.x) || (pendingPos - actor.LastPosition).sqrMagnitude > 1e-8f)) {
                    actor.RootTransform.position = pendingPos;
                    actor.LastPosition = pendingPos;
                }
                if (!double.IsNaN(actor.PendingHeading) &&
                    (double.IsNaN(actor.LastHeading) || Math.Abs(actor.PendingHeading - actor.LastHeading) > 1e-5)) {
                    actor.RootTransform.rotation = PassengerAppearance.Rotation(actor.PendingHeading);
                    actor.LastHeading = actor.PendingHeading;
                }
                if (!actor.ScaleApplied) {
                    actor.RootTransform.localScale = PassengerAppearance.LocalScale(actor.Look);
                    actor.ScaleApplied = true;
                }
                if (!actor.RootActive && actor.Root != null) {
                    actor.Root.SetActive(true);
                    actor.RootActive = true;
                }
            }
            SyncActorTone(actor, mode);
        }

        public void RefreshVisibleCount() {
            int visible = 0;
            foreach (var actor in actors.Values) {
                if (actor == null || !actor.ActiveInFrame) continue;
                if (world != null && actor.Target != null) {
                    actor.Visible = actor.Target.LastMode != StationDrawMode.Hidden &&
                        actor.Skin != null && actor.Skin.enabled;
                }
                if (actor.Visible) visible++;
            }
            VisibleActors = visible;
            RebuildContactShadows();
        }

        void Hide(int simId) {
            if (actors.TryGetValue(simId, out var actor)) HideActor(actor);
        }

        void HideActor(PassengerCrowdActor actor) {
            if (actor == null) return;
            actor.Visible = false;
            actor.ActiveInFrame = false;
            actor.FrustumCulled = false;
            actor.HasPendingTransform = false;
            actor.PendingPosition = new Vector3(float.NaN, float.NaN, float.NaN);
            actor.PendingHeading = double.NaN;
            actor.PlayWalkPhase = 0.0;
            actor.HasPlayWalkPhase = false;
            actor.SmoothedSpeed = 0f;
            actor.SmoothedYawRate = 0f;
            actor.LastTurnLead = 0f;
            actor.AnimationDirty = true;
            if (actor.ForceRenderingOff && actor.Skin != null) {
                SetActorForceRenderingOff(actor, false);
            }
            actor.LastBand = int.MinValue;
            actor.LastSecondBand = int.MinValue;
            actor.LastGradeOwned = false;
            actor.LastToneMode = (StationDrawMode)(-1);
            actor.LastToneSectionShader = false;
            actor.HasLodCache = false;
            actor.CachedSupportResolver = null;
            if (actor.TargetBound) {
                actor.TargetBound = false;
                world?.UnbindRuntimeTarget(actor.Target);
            } else if (actor.Target != null) {
                actor.Target.parked = true;
                actor.Target.levels = Array.Empty<int>();
                actor.Target.gradeOwned = false;
                actor.Target.Apply(StationDrawMode.Hidden, null);
            }
            if (actor.Root != null && (actor.RootActive || actor.Root.activeSelf)) {
                actor.Root.SetActive(false);
                actor.RootActive = false;
            }
            AddToInactivePool(actor);
        }

        public void HideAll() {
            foreach (var actor in actors.Values) HideActor(actor);
            contactShadowMatrices.Clear();
            VisibleActors = 0;
            FrustumCulledThisFrame = 0;
        }

        void AddToInactivePool(PassengerCrowdActor actor) {
            string key = !string.IsNullOrEmpty(actor?.PoolKey) ? actor.PoolKey : actor?.Recipe;
            if (actor == null || actor.InInactivePool || string.IsNullOrEmpty(key)) return;
            if (!inactiveByRecipe.TryGetValue(key, out var pool)) {
                pool = new List<PassengerCrowdActor>();
                inactiveByRecipe[key] = pool;
            }
            actor.InInactivePool = true;
            pool.Add(actor);
        }

        void RemoveFromInactivePool(PassengerCrowdActor actor) {
            string key = !string.IsNullOrEmpty(actor?.PoolKey) ? actor.PoolKey : actor?.Recipe;
            if (actor == null || !actor.InInactivePool) return;
            actor.InInactivePool = false;
            if (!string.IsNullOrEmpty(key) && inactiveByRecipe.TryGetValue(key, out var pool)) {
                pool.Remove(actor);
            }
        }

        bool TryTakeInactive(string recipe, out PassengerCrowdActor actor) {
            actor = null;
            if (string.IsNullOrEmpty(recipe) || !inactiveByRecipe.TryGetValue(recipe, out var pool)) return false;
            while (pool.Count > 0) {
                int last = pool.Count - 1;
                var candidate = pool[last];
                pool.RemoveAt(last);
                if (candidate == null || candidate.Root == null) continue;
                candidate.InInactivePool = false;
                actor = candidate;
                return true;
            }
            return false;
        }

        void SyncActorTone(PassengerCrowdActor actor, StationDrawMode mode) {
            if (actor == null || actor.Skin == null || mode == StationDrawMode.Hidden) return;
            bool sec = actor.Target != null && actor.Target.SectionShaderActive;
            SyncAnimePropertyBlocks(actor);
            actor.LastToneMode = mode;
            actor.LastToneSectionShader = sec;
        }

        void Diagnose(string code, int simId, string detail) {
            string key = code + "|" + simId + "|" + detail;
            if (!reported.Add(key)) return;
            var diagnostic = new Diagnostic { Code = code, SimId = simId, Detail = detail };
            diagnostics.Add(diagnostic);
            reportedTo?.Invoke(diagnostic);
        }

        public void Release() {
            if (world != null) {
                world.VisibilityApplied -= RefreshVisibleCount;
            }
            foreach (var actor in actors.Values) {
                if (actor.TargetBound) {
                    actor.TargetBound = false;
                    world?.UnbindRuntimeTarget(actor.Target);
                }
                if (actor.Root != null) DestroyNow(actor.Root);
            }
            world = null;
            supportResolver = null;
            actors.Clear();
            inactiveByRecipe.Clear();
            seen.Clear();
            contactShadowMatrices.Clear();
            if (contactShadowMaterial != null) { DestroyNow(contactShadowMaterial); contactShadowMaterial = null; }
            DisposeAnimeMaterials();
            diagnostics.Clear();
            reported.Clear();
            VisibleActors = 0;
            PosedThisFrame = 0;
            FrustumCulledThisFrame = 0;
        }

        // The actor instances are children of this view, so hierarchy teardown
        // destroys them. Release() (called by the renderer while the world is alive)
        // is the path that destroys them explicitly.
        void OnDestroy() {
            if (world != null) {
                world.VisibilityApplied -= RefreshVisibleCount;
                world = null;
            }
            supportResolver = null;
            actors.Clear();
            inactiveByRecipe.Clear();
            seen.Clear();
            contactShadowMatrices.Clear();
            if (contactShadowMaterial != null) { DestroyNow(contactShadowMaterial); contactShadowMaterial = null; }
            DisposeAnimeMaterials();
            diagnostics.Clear();
            reported.Clear();
        }

        static void DestroyNow(UnityEngine.Object value) {
            if (!value) return;
            if (Application.isPlaying) Destroy(value); else DestroyImmediate(value);
        }
    }

    /// <summary>
    /// Station-world crowd renderer. It owns the per-world crowd view, role
    /// <c>actors</c>, and reads the plain pose feed once per committed simulation
    /// frame. Renders the modular anime people catalogue
    /// (<see cref="AnimePeopleCatalogueAnchor.Resolve"/>); without it reports
    /// <c>passenger-catalogue-missing</c> and draws nothing.
    ///
    /// The host snapshots one renderer instance into every staged world, so all
    /// state is keyed by <see cref="StationWorldView"/>: a replaced world's
    /// <c>Release()</c> must not clear the candidate the host is about to commit.
    /// </summary>
    public sealed class PassengerCrowdRenderer : IStationViewRenderer, IStationLocalViewRenderer {
        public bool TryStageLocalDelta(
            StationLocalDeltaContext context,
            out IStationLocalRendererStage stage,
            out string fallbackReason) {
            stage = null;
            fallbackReason = null;
            return true;
        }

        sealed class State {
            public StationWorldView World;
            public PassengerCrowdView View;
            public StationViewBuildContext Context;
            public StationDocument CachedDocument;
            public PassengerSupportResolver Support;
            public int LastPoseSamples;
            public int LastPresentedPoses;
            public int Serial;
            public bool MissingCatalogue;
            public LineRenderer RouteLine;
            public Material RouteMaterial;
            public int RouteId;
            public long RouteTick = long.MinValue;
            public readonly List<(double X, double Y, double Z)> RoutePoints = new List<(double, double, double)>();
        }

        struct PausedPresentationKey : IEquatable<PausedPresentationKey> {
            public StationDocument Document;
            public PassengerSupportResolver Support;
            public int ActiveLevel;
            public bool ShowLevels, HideGround, HideUi, Cutaway, SectionClip;
            public int FollowId;
            public int GraphicsProfile;
            public Vector3 CamPos;
            public Vector3 CamForward;
            public float CamViewScale;
            public Vector3 SectionNormal;
            public Vector3 SectionPoint;

            public bool Equals(PausedPresentationKey other) =>
                ReferenceEquals(Document, other.Document) &&
                ReferenceEquals(Support, other.Support) &&
                ActiveLevel == other.ActiveLevel &&
                ShowLevels == other.ShowLevels &&
                HideGround == other.HideGround &&
                HideUi == other.HideUi &&
                Cutaway == other.Cutaway &&
                SectionClip == other.SectionClip &&
                FollowId == other.FollowId &&
                GraphicsProfile == other.GraphicsProfile &&
                (CamPos - other.CamPos).sqrMagnitude < 1e-6f &&
                (CamForward - other.CamForward).sqrMagnitude < 1e-6f &&
                Mathf.Abs(CamViewScale - other.CamViewScale) < 1e-5f &&
                (SectionNormal - other.SectionNormal).sqrMagnitude < 1e-6f &&
                (SectionPoint - other.SectionPoint).sqrMagnitude < 1e-6f;
        }

        readonly Dictionary<StationWorldView, State> states = new Dictionary<StationWorldView, State>();
        List<PassengerPose> poses = new List<PassengerPose>();
        List<PassengerPose> priorTickPoses = new List<PassengerPose>();
        List<PassengerPose> readScratch = new List<PassengerPose>();
        readonly List<PassengerPose> presented = new List<PassengerPose>();
        readonly List<int> alignedPriorIndex = new List<int>();
        readonly Dictionary<int, int> previousPoseIndices = new Dictionary<int, int>();
        List<PassengerPose> activePresented;
        long tickSpan = 1;
        bool currentPosesSorted;
        bool priorPosesSorted;
        bool previousPoseIndicesBuilt;
        bool hasAnyAdjacentPrior;
        IPassengerPoseFeed lastFeed;
        State lastTickState;
        long lastTick = long.MinValue;
        long lastEpoch = long.MinValue;
        double lastPresentedAlpha = double.NaN;
        bool hasTick;
        bool hasPresented;
        bool hasLastReadSession;
        StationSimulationSession lastReadSession;
        PausedPresentationKey lastPausedKey;
        State newest;
        int serial;

        public PassengerCrowdRenderer() {
            activePresented = presented;
        }

        State ActiveState() {
            foreach (var pair in states) {
                if (pair.Key != null && !pair.Key.IsDisposed && pair.Key.IsActivated) return pair.Value;
            }
            return newest;
        }

        public string Role => "actors";
        public PassengerCrowdView View => ActiveState()?.View;
        public int VisibleActors { get { var s = ActiveState(); return s?.View != null ? s.View.VisibleActors : 0; } }
        public int Spawned { get { var s = ActiveState(); return s?.View != null ? s.View.Spawned : 0; } }
        /// <summary>Poses the bound feed published at the last tick (before eligibility).</summary>
        public int LastPoseSamples { get { var s = ActiveState(); return s != null ? s.LastPoseSamples : 0; } }
        /// <summary>Visible poses handed to the view after interpolation and eligibility filtering.</summary>
        public int LastPresentedPoses { get { var s = ActiveState(); return s != null ? s.LastPresentedPoses : 0; } }
        /// <summary>Read-only view of the poses handed to <see cref="PassengerCrowdView.Render"/> on the last tick.</summary>
        public IReadOnlyList<PassengerPose> LastPresentedSnapshot => activePresented;
        public bool CatalogueBound { get { var s = ActiveState(); return s != null && !s.MissingCatalogue; } }
        public bool IsAnime { get { var s = ActiveState(); return s?.View != null && s.View.IsAnimeMode; } }
        /// <summary>The renderer of the active built world; the frame sink uses it.</summary>
        public static PassengerCrowdRenderer Current { get; private set; }

        public bool TryGetEyePose(int id, out Vector3 position, out float heading) {
            position = default;
            heading = 0;
            var active = ActiveState();
            if (active?.View == null || !active.View.TryGetActor(id, out var actor)) return false;
            var list = activePresented;
            if (list == null) return false;
            for (int i = 0; i < list.Count; i++) {
                var pose = list[i];
                if (pose.SimId != id || !pose.Visible) continue;
                // Follow the same adjusted lane, raised deck and panel turn as the body.
                if (actor.IsAnime) AnimeContact.Resolve(ref pose, in actor.AnimeSpec, active.Support);
                double eyeHeight = actor.IsAnime
                    ? AnimeHairCatalog.EyeHeightMetres(actor.AnimeSpec.Body) * actor.Look.Height
                    : 1.48 * actor.Look.Height;
                position = StationCoordinates.Point(new Vector3((float)pose.X, (float)pose.Y,
                    (float)(pose.Z + eyeHeight)));
                heading = (float)pose.Heading;
                return true;
            }
            return false;
        }

        public bool TryPick(StationWorldView world, Ray ray, float blocker, in StationPickContext context, out int id) =>
            TryPick(world, ray, blocker, in context, out id, out _);

        public bool TryPick(StationWorldView world, Ray ray, float blocker, in StationPickContext context, out int id, out float hitDistance) {
            id = 0;
            hitDistance = float.PositiveInfinity;
            return world != null && states.TryGetValue(world, out var state) &&
                state.View != null && state.View.TryPick(ray, blocker, out id, out hitDistance, context);
        }

        public void Build(StationViewBuildContext context) {
            var state = new State {
                World = context.World,
                Context = context,
                CachedDocument = context.Document,
                Support = context.Document != null ? new PassengerSupportResolver(context.Document, context.Index) : null,
                Serial = ++serial,
            };
            states[context.World] = state;
            newest = state;
            Current = this;
            var animeCatalogue = AnimePeopleCatalogueAnchor.Resolve();
            if (animeCatalogue == null) {
                state.MissingCatalogue = true;
                context.ReportUnresolved("passenger-catalogue-missing", "renderer", Role,
                    "No AnimePeopleCatalogue is bound; the anime crowd is not installed (no stand-in is selected).");
                return;
            }
            var animeReport = animeCatalogue.Verify();
            for (int i = 0; i < animeReport.Problems.Length; i++)
                context.ReportUnresolved("anime-catalogue-invalid", "catalogue", animeReport.Problems[i], animeReport.Problems[i]);
            state.View = PassengerCrowdView.Build(context.RoleRoot(Role), animeCatalogue,
                null,
                diagnostic => context.ReportUnresolved(diagnostic.Code, "actor", "passenger:" + diagnostic.SimId, diagnostic.Detail));
            state.View.BindWorld(context.World, state.Support);
        }

        /// <summary>
        /// One committed simulation frame. The clock is packet C's; the actors are
        /// whatever the bound feed publishes. A missing feed keeps the last frame
        /// (pause/replay must not blink) and a feed that has no crowd publishes an
        /// empty list, which hides the actors.
        ///
        /// The feed publishes one pose per passenger per fixed tick. A rendered frame
        /// inside the tick interval samples the adjacent pair at the scheduler fraction.
        /// Continuous ramp poses sample the same curve as the simulation. New identities
        /// and discontinuous train transfers use the current frame.
        /// </summary>
        public void Tick(StationDocument document, StationIndex index, StationFrameClock clock) {
            long crowdT0 = StationBenchmarkRecorder.IsBreakdownProfiling ? System.Diagnostics.Stopwatch.GetTimestamp() : 0;
            var state = ActiveState();
            var view = state?.View;
            if (state != null && document != null && !ReferenceEquals(state.CachedDocument, document)) {
                state.CachedDocument = document;
                state.Support = state.Support != null
                    ? state.Support.WithDocument(document, index)
                    : new PassengerSupportResolver(document, index);
                view?.SetSupportResolver(state.Support);
            }
            if (view == null && state != null && state.Context != null &&
                (state.World == null || !state.World.IsDisposed)) {
                var animeCatalogue = AnimePeopleCatalogueAnchor.Resolve();
                if (animeCatalogue != null) {
                    state.MissingCatalogue = false;
                    state.CachedDocument = document ?? state.Context.Document;
                    state.Support = state.CachedDocument != null
                        ? new PassengerSupportResolver(state.CachedDocument, index ?? state.Context.Index)
                        : null;
                    view = state.View = PassengerCrowdView.Build(state.Context.RoleRoot(Role), animeCatalogue,
                        null,
                        diagnostic => state.Context.ReportUnresolved(diagnostic.Code, "actor",
                            "passenger:" + diagnostic.SimId, diagnostic.Detail));
                    view.BindWorld(state.World, state.Support);
                }
            }
            if (view == null) return;
            var feed = PassengerPoseFeeds.Source;
            if (feed == null) return;
            var sessionFeed = feed as SessionPassengerFeed;
            var liveSession = sessionFeed != null ? sessionFeed.Session : null;
            if (sessionFeed != null && liveSession == null) return;

            bool reset = !hasTick || clock.Epoch != lastEpoch || !ReferenceEquals(feed, lastFeed) ||
                !ReferenceEquals(state, lastTickState) ||
                (sessionFeed != null && (!hasLastReadSession || !ReferenceEquals(liveSession, lastReadSession)));
            bool tickChanged = reset || clock.Tick != lastTick;

            if (!clock.Playing && !tickChanged && hasPresented && sessionFeed != null &&
                Math.Abs(clock.Fraction - lastPresentedAlpha) < 1e-6) {
                var key = CapturePausedKey(state, document);
                if (key.Equals(lastPausedKey)) {
                    UpdateSelectedRoute(state, sessionFeed, clock.Tick);
                    return;
                }
            }

            bool posesRefreshed = false;
            if (tickChanged || sessionFeed == null) {
                readScratch.Clear();
                bool published;
                try {
                    published = feed.TryRead(readScratch);
                } catch (Exception error) {
                    state.Context?.ReportUnresolved("passenger-feed-failed", "actor", "feed", error.Message);
                    return;
                }
                if (!published) return;
                hasLastReadSession = sessionFeed != null;
                lastReadSession = liveSession;
                posesRefreshed = true;
            }

            List<PassengerPose> currentPoses;
            if (reset) {
                if (hasTick && StationEditSession.SelectionKind == "agent") StationEditSession.ClearSelection();
                var oldPoses = poses;
                poses = readScratch;
                readScratch = oldPoses;
                CopyList(poses, priorTickPoses);
                currentPosesSorted = IsStrictlyAscendingBySimId(poses);
                priorPosesSorted = currentPosesSorted;
                previousPoseIndicesBuilt = false;
                RebuildAlignedPriors(poses, currentPosesSorted);
                currentPoses = poses;
                hasTick = true;
                lastFeed = feed;
                lastTickState = state;
            } else if (clock.Tick != lastTick) {
                // The tick advanced: what we saw last time becomes the previous member of
                // the pair and this frame becomes the current one via O(1) list rotation.
                var oldPrior = priorTickPoses;
                priorTickPoses = poses;
                poses = readScratch;
                readScratch = oldPrior;
                priorPosesSorted = currentPosesSorted;
                currentPosesSorted = IsStrictlyAscendingBySimId(poses);
                previousPoseIndicesBuilt = false;
                RebuildAlignedPriors(poses, currentPosesSorted);
                currentPoses = poses;
            } else if (posesRefreshed) {
                // Non-session feed re-read within the same tick: keep poses/priorTickPoses
                // intact so the next tick advance pairs against the tick's original sample.
                RebuildAlignedPriors(readScratch, IsStrictlyAscendingBySimId(readScratch));
                currentPoses = readScratch;
            } else {
                currentPoses = poses;
            }
            // If the worker advanced multiple seconds between draws, the fraction
            // belongs to the final second, not the entire skipped interval.
            if (tickChanged) tickSpan = reset ? 1 : Math.Max(1, clock.Tick - lastTick);
            lastTick = clock.Tick;
            lastEpoch = clock.Epoch;

            float alpha = view.IsAnimeMode && tickSpan > 1
                ? (float)(1 - (1 - clock.Fraction) / tickSpan) : (float)clock.Fraction;
            List<PassengerPose> toRender;
            if ((alpha >= 1f || !hasAnyAdjacentPrior) && ReferenceEquals(currentPoses, poses)) {
                toRender = poses;
            } else {
                presented.Clear();
                int count = currentPoses.Count;
                if (presented.Capacity < count) presented.Capacity = count;
                if (alpha >= 1f || !hasAnyAdjacentPrior) {
                    for (int i = 0; i < count; i++) presented.Add(currentPoses[i]);
                } else {
                    for (int i = 0; i < count; i++) {
                        var current = currentPoses[i];
                        // alpha 0 is the previous tick frame and alpha 1 the current one, the same
                        // convention as `ModuleMotionDispatch` and the presented clock; a missing
                        // or non-adjacent pair snaps to the current frame instead.
                        int priorIdx = alignedPriorIndex[i];
                        if (priorIdx < 0) {
                            presented.Add(current);
                            continue;
                        }
                        var prior = priorTickPoses[priorIdx];
                        var blend = current;
                        blend.X = Lerp(prior.X, current.X, alpha);
                        blend.Y = Lerp(prior.Y, current.Y, alpha);
                        blend.Z = Lerp(prior.Z, current.Z, alpha);
                        blend.Heading = LerpAngle(prior.Heading, current.Heading, alpha);
                        if (prior.Activity == current.Activity)
                            blend.ActivitySeconds = Lerp(prior.ActivitySeconds, current.ActivitySeconds, alpha);
                        if (current.RidePath != null &&
                            (current.RidePath == prior.RidePath && current.ServerId == prior.ServerId ||
                             prior.RidePath == null && current.State == StationPassengerState.Riding ||
                             current.RideProgress == 1 && prior.State == StationPassengerState.Riding &&
                                prior.RidePath == current.RidePath)) {
                            bool starting = prior.RidePath == null;
                            blend.RideProgress = Lerp(starting ? 0 : prior.RideProgress, current.RideProgress, alpha);
                            current.RidePath.Sample(blend.RideProgress, current.RideReverse, current.RideColumn,
                                out double x, out double y, out double z, out double heading);
                            // Ease the short gap between the queue's actual feet and the start of the run.
                            if (starting) {
                                current.RidePath.Sample(0, current.RideReverse, current.RideColumn,
                                    out double sx, out double sy, out double sz, out _);
                                x += (prior.X - sx) * (1 - alpha);
                                y += (prior.Y - sy) * (1 - alpha);
                                z += (prior.Z - sz) * (1 - alpha);
                            }
                            blend.X = x; blend.Y = y; blend.Z = z; blend.Heading = heading;
                            if (current.RideProgress == 1 && prior.Activity != PassengerActivity.Walk) blend.Activity = prior.Activity;
                        }
                        blend.WalkDistance = Lerp(prior.WalkDistance, current.WalkDistance, alpha);
                        blend.WalkPhase = Lerp(prior.WalkPhase, current.WalkPhase, alpha);
                        bool startedWalking = (current.Activity == PassengerActivity.Walk ||
                            view.IsAnimeMode && (current.Activity == PassengerActivity.Qr || current.Activity == PassengerActivity.Card)) &&
                            current.WalkWeight > 0.5 &&
                            current.WalkDistance - prior.WalkDistance > 0.05;
                        blend.WalkWeight = startedWalking ? current.WalkWeight : Lerp(prior.WalkWeight, current.WalkWeight, alpha);
                        if (view.IsAnimeMode) {
                            // Keep walking during the approach to a stationary activity.
                            // The motion feed publishes the destination activity at tick end.
                            if (current.WalkDistance - prior.WalkDistance > .025 && current.WalkWeight <= .5 &&
                                current.RidePath == null && alpha < .98f && IsOnFoot(prior.State)) {
                                blend.Activity = PassengerActivity.Walk;
                                blend.WalkWeight = 1;
                                if (current.GateDirection == 0) blend.InteractionId = null;
                            }
                            if (current.InteractionId == null && prior.GateDirection != 0 && current.Activity == PassengerActivity.Walk) {
                                blend.InteractionId = prior.InteractionId;
                                blend.GateDirection = prior.GateDirection;
                            }
                        }
                        presented.Add(blend);
                    }
                }
                toRender = presented;
            }
            activePresented = toRender;
            view.Render(toRender, clock.PresentationSeconds, checkGone: tickChanged || sessionFeed == null);
            lastPresentedAlpha = clock.Fraction;
            hasPresented = true;
            lastPausedKey = CapturePausedKey(state, document);
            UpdateSelectedRoute(state, sessionFeed, clock.Tick);
            state.LastPoseSamples = currentPoses.Count;
            state.LastPresentedPoses = view.PosedThisFrame;
            if (crowdT0 != 0) {
                StationBenchmarkRecorder.RecordCrowdTicks(
                    System.Diagnostics.Stopwatch.GetTimestamp() - crowdT0,
                    view.SampledThisFrame,
                    view.LodSwapsThisFrame,
                    view.VisibleActors,
                    view.FrustumCulledThisFrame);
            }
        }

        void RebuildAlignedPriors(List<PassengerPose> currentPoses, bool currentSorted) {
            alignedPriorIndex.Clear();
            int count = currentPoses.Count;
            if (alignedPriorIndex.Capacity < count) alignedPriorIndex.Capacity = count;
            hasAnyAdjacentPrior = false;
            int priorCount = priorTickPoses.Count;
            if (count == 0 || priorCount == 0) {
                for (int i = 0; i < count; i++) alignedPriorIndex.Add(-1);
                return;
            }
            if (priorPosesSorted && currentSorted) {
                int j = 0;
                for (int i = 0; i < count; i++) {
                    var current = currentPoses[i];
                    int simId = current.SimId;
                    while (j < priorCount && priorTickPoses[j].SimId < simId) j++;
                    if (j < priorCount && priorTickPoses[j].SimId == simId) {
                        if (current.Visible) {
                            var prior = priorTickPoses[j];
                            if (prior.Visible && Adjacent(in prior, in current)) {
                                alignedPriorIndex.Add(j);
                                hasAnyAdjacentPrior = true;
                                j++;
                                continue;
                            }
                        }
                        alignedPriorIndex.Add(-1);
                        j++;
                    } else {
                        alignedPriorIndex.Add(-1);
                    }
                }
                return;
            }

            if (!previousPoseIndicesBuilt) {
                previousPoseIndices.Clear();
                for (int j = 0; j < priorCount; j++) {
                    previousPoseIndices[priorTickPoses[j].SimId] = j;
                }
                previousPoseIndicesBuilt = true;
            }
            for (int i = 0; i < count; i++) {
                var current = currentPoses[i];
                if (current.Visible && previousPoseIndices.TryGetValue(current.SimId, out int priorIdx)) {
                    var prior = priorTickPoses[priorIdx];
                    if (prior.Visible && Adjacent(in prior, in current)) {
                        alignedPriorIndex.Add(priorIdx);
                        hasAnyAdjacentPrior = true;
                        continue;
                    }
                }
                alignedPriorIndex.Add(-1);
            }
        }

        static bool IsStrictlyAscendingBySimId(List<PassengerPose> list) {
            int count = list.Count;
            for (int i = 1; i < count; i++) {
                if (list[i].SimId <= list[i - 1].SimId) return false;
            }
            return true;
        }

        static void CopyList(List<PassengerPose> from, List<PassengerPose> to) {
            to.Clear();
            int count = from.Count;
            if (to.Capacity < count) to.Capacity = count;
            for (int i = 0; i < count; i++) to.Add(from[i]);
        }

        static PausedPresentationKey CapturePausedKey(State state, StationDocument document) {
            var vis = state?.World?.Visibility;
            var rig = StationViewFeature.Active;
            var cam = rig != null && rig.viewCamera != null ? rig.viewCamera : Camera.main;
            var overrideCam = state?.View?.FrustumCameraOverride;
            var lodCam = overrideCam != null
                ? overrideCam
                : (StationExplodedView.IsStandaloneActive
                    ? StationViewFeature.ActiveExploded?.ViewerCamera : cam);
            return new PausedPresentationKey {
                Document = document,
                Support = state?.Support,
                ActiveLevel = vis != null ? vis.State.ActiveLevel : 0,
                ShowLevels = vis != null && vis.State.ShowLevels,
                HideGround = vis != null && vis.State.HideGround,
                HideUi = vis != null && vis.State.HideUi,
                Cutaway = vis != null && vis.State.Cutaway,
                SectionClip = vis != null && vis.SectionClipping,
                FollowId = vis != null ? vis.State.FollowPassenger : 0,
                GraphicsProfile = (int)ModelDetailTiers.Active,
                CamPos = lodCam != null ? lodCam.transform.position : Vector3.zero,
                CamForward = lodCam != null ? lodCam.transform.forward : Vector3.forward,
                CamViewScale = lodCam != null ? (lodCam.orthographic ? lodCam.orthographicSize : lodCam.fieldOfView) : 0f,
                SectionNormal = vis != null ? vis.Section.Normal : Vector3.zero,
                SectionPoint = vis != null ? vis.Section.Point : Vector3.zero,
            };
        }

        static Vector3 RoutePoint(double x, double y, double z) =>
            StationCoordinates.Point(new Vector3((float)x, (float)y, (float)z + .05f));

        static void UpdateSelectedRoute(State state, SessionPassengerFeed feed, long tick) {
            if (state.RouteLine != null) state.RouteLine.enabled = false;
            if (StationViewFeature.Active?.Commands?.FollowPassenger == true || StationEditSession.SelectionKind != "agent" ||
                !int.TryParse(StationEditSession.SelectionKey, out int id) || feed?.Session == null) {
                state.RouteId = 0;
                return;
            }
            if (state.RouteId != id || state.RouteTick != tick) {
                state.RouteId = id;
                state.RouteTick = tick;
                bool ok = feed.SimHost != null
                    ? feed.SimHost.WithSessionLock(s => s.Services != null && s.Services.TryReadPassengerRoute(id, state.RoutePoints))
                    : feed.Session.Services.TryReadPassengerRoute(id, state.RoutePoints);
                if (!ok) {
                    StationEditSession.ClearSelection();
                    return;
                }
            }
            if (state.RoutePoints.Count == 0 || !state.View.TryGetActor(id, out var actor) || !actor.Visible) return;
            if (!state.RouteLine) {
                var shader = Shader.Find("Metro/Station Highlight") ?? Shader.Find("Universal Render Pipeline/Unlit");
                if (!shader) return;
                var go = new GameObject("Selected passenger route");
                go.transform.SetParent(state.World.Root, false);
                state.RouteLine = go.AddComponent<LineRenderer>();
                state.RouteMaterial = new Material(shader) { color = new Color32(44, 206, 255, 255) };
                state.RouteLine.sharedMaterial = state.RouteMaterial;
                state.RouteLine.widthMultiplier = .09f;
                state.RouteLine.numCornerVertices = 3;
                state.RouteLine.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                state.RouteLine.receiveShadows = false;
            }
            var route = state.RouteLine;
            route.positionCount = 1 + state.RoutePoints.Count;
            var actorPos = actor.HasPendingTransform && !float.IsNaN(actor.PendingPosition.x)
                ? actor.PendingPosition
                : actor.Position;
            route.SetPosition(0, actorPos + Vector3.up * .05f);
            var visibility = state.World.Visibility;
            if (visibility != null && state.RouteMaterial.HasProperty("_SectionPlane")) {
                var normal = StationCoordinates.Direction(visibility.Section.Normal);
                var point = StationCoordinates.Point(visibility.Section.Point);
                state.RouteMaterial.SetVector("_SectionPlane",
                    new Vector4(normal.x, normal.y, normal.z, -Vector3.Dot(normal, point)));
                state.RouteMaterial.SetFloat("_SectionClip", visibility.SectionClipping ? 1 : 0);
            }
            for (int i = 0; i < state.RoutePoints.Count; i++) {
                var (x, y, z) = state.RoutePoints[i];
                route.SetPosition(i + 1, RoutePoint(x, y, z));
            }
            route.enabled = true;
        }

        /// <summary>A continuous ground, ramp, lift or train-doorway sample belonging to the same passenger.</summary>
        static bool Adjacent(in PassengerPose prior, in PassengerPose current) {
            bool ground = IsOnFoot(prior.State) && IsOnFoot(current.State);
            bool ramp = current.RidePath != null &&
                (prior.RidePath == current.RidePath || prior.RidePath == null && IsOnFoot(prior.State));
            bool priorLift = prior.ServerId != null && prior.ServerId.Length >= 5 && prior.ServerId[0] == 'l' &&
                prior.ServerId.StartsWith("lift:", StringComparison.Ordinal);
            bool currentLift = current.ServerId != null && current.ServerId.Length >= 5 && current.ServerId[0] == 'l' &&
                current.ServerId.StartsWith("lift:", StringComparison.Ordinal);
            bool lift = (priorLift && currentLift && string.Equals(prior.ServerId, current.ServerId, StringComparison.Ordinal)) ||
                (priorLift && IsOnFoot(current.State)) ||
                (currentLift && IsOnFoot(prior.State));
            bool trainTransfer =
                (prior.State == StationPassengerState.Alighting && IsOnFoot(current.State)) ||
                (IsOnFoot(prior.State) && current.State == StationPassengerState.Boarding);
            bool sameTrain =
                (prior.State == StationPassengerState.Alighting || prior.State == StationPassengerState.Boarding) &&
                prior.State == current.State &&
                string.Equals(prior.ServerId, current.ServerId, StringComparison.Ordinal);
            if (!ground && !ramp && !lift && !trainTransfer &&
                (prior.State != current.State || !string.Equals(prior.ServerId, current.ServerId, StringComparison.Ordinal)))
                return false;
            double dx = current.X - prior.X, dy = current.Y - prior.Y, dz = current.Z - prior.Z;
            if (sameTrain) return Math.Abs(dz) < .75;
            double maxPlanar = trainTransfer ? 4.5 : 3.0;
            return Math.Abs(dz) < (lift ? 3.0 : ramp ? 2.0 : .75) && dx * dx + dy * dy < maxPlanar * maxPlanar;
        }

        static bool IsOnFoot(StationPassengerState state) =>
            state == StationPassengerState.Walking || state == StationPassengerState.Queuing ||
            state == StationPassengerState.Buying || state == StationPassengerState.Browsing;

        static double Lerp(double from, double to, double alpha) => from + (to - from) * alpha;

        static double LerpAngle(double from, double to, double alpha) {
            double delta = to - from;
            while (delta > Math.PI) delta -= Math.PI * 2;
            while (delta < -Math.PI) delta += Math.PI * 2;
            return from + delta * alpha;
        }

        public void Release() {
            // The host calls Release on the world being replaced after the candidate
            // has built. Drop only disposed worlds and keep the live state.
            var dead = new List<StationWorldView>();
            foreach (var pair in states) {
                if (pair.Key == null || pair.Key.IsDisposed) {
                    pair.Value?.View?.Release();
                    if (pair.Value.RouteMaterial) UnityEngine.Object.Destroy(pair.Value.RouteMaterial);
                    dead.Add(pair.Key);
                }
            }
            for (int i = 0; i < dead.Count; i++) states.Remove(dead[i]);
            State next = null;
            foreach (var state in states.Values) if (next == null || state.Serial > next.Serial) next = state;
            newest = next;
            if (newest == null) Current = null;
        }
    }

    /// <summary>Packet H's per-frame half: C's clock and the bound actor feed.</summary>
    sealed class PassengerFrameSink : IStationFrameSink {
        public void Tick(StationDocument document, StationIndex index, StationFrameClock clock) =>
            PassengerCrowdRenderer.Current?.Tick(document, index, clock);
    }

    /// <summary>Process-wide registration of the actor renderer and its frame sink.</summary>
    public static class PassengerCrowdFeature {
        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.BeforeSceneLoad)]
        static void Register() {
            StationRenderers.Add(new PassengerCrowdRenderer());
            StationFrameSinks.Add(new PassengerFrameSink());
        }
    }
}

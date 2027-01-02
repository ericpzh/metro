using System;
using System.Collections.Generic;
using Metro.Build;
using Metro.Sim;
using UnityEngine;

namespace Metro.View {
    // Plan 11, packet E (E1)  the cell surface mesher.
    //
    // One port of `game/src/render/chunkMesher.ts` (with `rampSurfaceMesh.ts`,
    // `platformBlockInsets.ts`, `ceilingCells.ts`, `ChunkSystem.ts`'s pass split and
    // `sim/ground.ts`'s virtual street), reduced to what a committed document needs:
    // no chunk cache, no GPU objects, no Unity conversion. The output is geometry in
    // **document axes** (plan x, plan y, elevation z), exactly the source mesher's own
    // frame, grouped by chunk  storey  pass role  finish so packet D can hide or
    // ghost a role and the view can bind one material per group.
    //
    // What it draws, from the source:
    //   * every exposed face of every solid cell  never an internal face, never a
    //     void  with the cell's per-face finish (`finish.top`, `finish.e`, ...) or the
    //     family default (`floor.concrete`);
    //   * cut pieces:  panels (`half-wall:<side>`),  quarters
    //     (`half-corner:<side>`), compound `cuts` (two/three quarters) and  wedges
    //     (`tri-upper|lower:<side>`, including the always-drawn 45 slope);
    //   * a run's shaved underside: the caller's `SlopeCuts`, with the source's
    //     ramp-surface regions (split, clipped, per-patch planes) and the truss body a
    //     filling is drawn as (`SlopeFills`), plus the per-cell ambient occlusion the
    //     source puts in vertex colours;
    //   * the platform-edge block inset (`platformBlockInsets`), supplied by the caller
    //     as `Insets` (the module  inset derivation needs the track/PSD facts);
    //   * the generated street: a virtual solid plane at `GroundZ` over the station's
    //     own bounds plus `GroundMargin`, minus the document's own records and the
    //     caller's module-derived holes. Those cells are geometry and role `Ground`
    //     only  never a save record.
    //
    // Passes match `ChunkSystem` so hiding a role is exact: `Cell` (the storey's own
    // blocks), `Ceiling` (suspended / opening-ceiling plates, which do not occlude the
    // faces below them), `Plate` (unsupported plates with nothing under them) and
    // `Ground` (the generated street).
    //
    // The mesher never converts document  world: positions are written as
    // `(x + localX, y + localY, z + localZ)` in the save's own axes. `StationCellView`
    // owns the one conversion and the parent placement.

    /// <summary>Which pass a surface came from; packet D hides/ghosts these separately.</summary>
    public enum StationSurfaceRole {
        /// <summary>The storey's own blocks (the source's `s` pass).</summary>
        Cell = 0,
        /// <summary>
        /// The ceiling the source's auto-ceiling rule hides: a suspended / opening-ceiling
        /// plate (the `c` pass) or the body of the storey's top slab when its deck caps a
        /// room (the slab above the active storey).
        /// </summary>
        Ceiling = 1,
        /// <summary>An unsupported plate with nothing under it (`f`).</summary>
        Plate = 2,
        /// <summary>The generated street window (`g`); never part of the save.</summary>
        Ground = 3,
        /// <summary>
        /// A wall surface of the storey pass: the source's <c>userData.wall</c>
        /// (<c>finishDef(finish).family === 'wall'</c>) or an exposed side face of a
        /// cell the source's <c>isWallBlock</c> calls a wall (wall / auto-wall /
        /// tunnel-shell / half-wall / triangle courses). Registered as
        /// <see cref="StationPartRole.Wall"/>, so 隐藏墙壁 can see through it.
        /// </summary>
        Wall = 4,
        /// <summary>
        /// The exposed roof deck of a storey's top slab when the station's roof is cell
        /// geometry (Zoo has no <c>roof</c> modules): the top face of the highest course
        /// where it rests on solid fill. Registered as <see cref="StationPartRole.Roof"/>,
        /// so 隐藏屋顶 removes the deck the player sees from above.
        /// </summary>
        Roof = 5,
    }

    /// <summary>Authored cell tags the mesher reads for classification.</summary>
    [Flags]
    public enum StationMeshCellFlags {
        None = 0,
        /// <summary>`wall` / `auto-wall` / `tunnel-shell:*` (the source's wall tag).</summary>
        Wall = 1,
        /// <summary>`suspended-ceiling`: an independently hideable ceiling plate.</summary>
        SuspendedCeiling = 2,
        /// <summary>`opening-ceiling`: a slab over a ramp opening, still a ceiling from below.</summary>
        OpeningCeiling = 4,
        /// <summary>`painted-ground`: an explicit street record that keeps the ground pass.</summary>
        PaintedGround = 8,
    }

    /// <summary>One cell's six face finishes; a null face is the family default.</summary>
    public readonly struct StationFinishSet : IEquatable<StationFinishSet> {
        public readonly string Top, Bottom, N, E, S, W;

        public StationFinishSet(string top = null, string bottom = null, string n = null, string e = null, string s = null, string w = null) {
            Top = top; Bottom = bottom; N = n; E = e; S = s; W = w;
        }

        public string For(StationFace face) => face switch {
            StationFace.Top => Top,
            StationFace.Bottom => Bottom,
            StationFace.N => N,
            StationFace.E => E,
            StationFace.S => S,
            _ => W,
        };

        public bool Any => !string.IsNullOrEmpty(Top) || !string.IsNullOrEmpty(Bottom) ||
                           !string.IsNullOrEmpty(N) || !string.IsNullOrEmpty(E) ||
                           !string.IsNullOrEmpty(S) || !string.IsNullOrEmpty(W);

        public bool Equals(StationFinishSet other) =>
            Top == other.Top && Bottom == other.Bottom && N == other.N && E == other.E && S == other.S && W == other.W;
        public override bool Equals(object obj) => obj is StationFinishSet other && Equals(other);
        public override int GetHashCode() => (Top?.GetHashCode() ?? 0) ^ ((Bottom?.GetHashCode() ?? 0) * 397) ^
                                             ((N?.GetHashCode() ?? 0) * 31) ^ ((E?.GetHashCode() ?? 0) * 17) ^
                                             ((S?.GetHashCode() ?? 0) * 7) ^ (W?.GetHashCode() ?? 0);

        public static StationFinishSet FromRecord(StationCellRecord record) {
            if (record == null) return default;
            return new StationFinishSet(
                record.FinishOf(StationFinishFace.Top),
                record.FinishOf(StationFinishFace.Bottom),
                record.FinishOf(StationFinishFace.North),
                record.FinishOf(StationFinishFace.East),
                record.FinishOf(StationFinishFace.South),
                record.FinishOf(StationFinishFace.West));
        }
    }

    /// <summary>One solid cell as the mesher reads it, built by the caller from the document.</summary>
    public struct StationMeshCell {
        public int X, Y, Z;
        /// <summary>The cell draws as solid; a `void` record is absent from the list.</summary>
        public bool Solid;
        public StationCellShape Shape;
        public StationFinishSet Finish;
        public StationMeshCellFlags Flags;
        public int Axis;
        public double[] Plan;
        public double[] PlanUv;
        public double[][] Patches;
        /// <summary>Street-ground filler sliver sharing a cell coordinate with an authored `plan` block.</summary>
        public bool DefaultFinish;

        public StationCellKey Key => new StationCellKey(X, Y, Z);
        public bool HasPlan => Plan != null && Plan.Length >= 8;
        public bool HasPatches => Patches != null;
    }

    /// <summary>The platform-edge strip a PSD base owns (`BlockInset`), in cell-local units.</summary>
    public readonly struct StationCellInset {
        public readonly double X0, X1, Y0, Y1;
        public StationCellInset(double x0, double x1, double y0, double y1) { X0 = x0; X1 = x1; Y0 = y0; Y1 = y1; }
        public bool IsFull => X0 <= 0 && X1 >= 1 && Y0 <= 0 && Y1 >= 1;
        public static readonly StationCellInset Full = new StationCellInset(0, 1, 0, 1);
    }

    /// <summary>One clipped underside plane of a run, in cell-local units (`RampSurfacePatch`).</summary>
    public readonly struct StationRampPatch {
        public readonly char Axis;
        public readonly double Lo, Hi;
        public readonly bool HasBase;
        public readonly double Base;
        public readonly double X0, X1, Y0, Y1;

        public StationRampPatch(char axis, double lo, double hi, double x0, double x1, double y0, double y1, bool hasBase = false, double @base = 0) {
            Axis = axis; Lo = lo; Hi = hi; X0 = x0; X1 = x1; Y0 = y0; Y1 = y1; HasBase = hasBase; Base = @base;
        }
    }

    /// <summary>
    /// The volume a run takes out of a block under it (`SlopeCut`): the block's top is
    /// the run's own underside, a plane sloping along one horizontal axis in
    /// cell-local units. The caller derives these from the station's modules; the
    /// mesher only draws them.
    /// </summary>
    public sealed class StationSlopeCut {
        /// <summary>The axis the plane slopes along: 'x' or 'y'.</summary>
        public char Axis = 'x';
        public double Lo;
        public double Hi;
        public bool HasBase;
        public double Base;
        /// <summary>Half-width of the run's drawn body across the axis, for a filling cell.</summary>
        public bool HasHalf;
        public double Half;
        /// <summary>The run's own painted surface, when it has one.</summary>
        public string Finish;
        /// <summary>No filling is derived over this cut (a stair leaves its ground alone).</summary>
        public bool NoFill;
        /// <summary>The run's own piece draws the body that would be filled here.</summary>
        public bool OwnBody;
        /// <summary>Every intersecting underside piece, including crossing flights.</summary>
        public StationRampPatch[] Patches;

        public IReadOnlyList<StationRampPatch> PatchList => Patches ?? new[] {
            new StationRampPatch(Axis, Lo, Hi, 0, 1, 0, 1, HasBase, Base),
        };
    }

    /// <summary>Everything the mesher draws from. The caller builds it from the document.</summary>
    public sealed class StationCellMeshInput {
        /// <summary>Every explicit solid cell of the document (voids are simply absent).</summary>
        public List<StationMeshCell> Cells = new List<StationMeshCell>();
        /// <summary>Explicit non-solid records: a dug hole must not be paved back over.</summary>
        public HashSet<StationCellKey> Voids = new HashSet<StationCellKey>();
        /// <summary>Whether absent coordinates at <see cref="GroundZ"/> are solid street.</summary>
        public bool VirtualGround = true;
        public int GroundZ;
        /// <summary>Metres the generated street reaches past the station's content (`GROUND_MARGIN`).</summary>
        public int GroundMargin = 16;
        public bool HasGroundWindow;
        public int GroundX0, GroundX1, GroundY0, GroundY1;
        /// <summary>Module-derived street holes: a ramp corridor, an exit floor, a bored track.</summary>
        public HashSet<StationCellKey> GroundHoles = new HashSet<StationCellKey>();
        /// <summary>Exact diagonal polygons cut out of the virtual street plane by angled/diverted tracks at GroundZ.</summary>
        public List<PlanPoint[]> GroundCuts;
        public Dictionary<StationCellKey, StationSlopeCut> SlopeCuts = new Dictionary<StationCellKey, StationSlopeCut>();
        public HashSet<StationCellKey> SlopeFills = new HashSet<StationCellKey>();
        public Dictionary<StationCellKey, StationCellInset> Insets = new Dictionary<StationCellKey, StationCellInset>();
        /// <summary>Cells hidden from the mesh (a shop's auto walls), still solid for caps.</summary>
        public HashSet<StationCellKey> HiddenCells = new HashSet<StationCellKey>();
        public int LevelBase;
        public int StoreyHeight = 5;
        public IReadOnlyList<StationFloorDef> Floors;
        public bool BuildCeilings = true;
        /// <summary>Draw the source's unsupported-plate pass (`f`). Off by default: a plate is then drawn once, in the Cell role, instead of twice.</summary>
        public bool BuildPlates;
        public bool BuildGround = true;
        /// <summary>When true, suspended-ceiling chunks remain non-occluding but emit no mesh (`autoCeiling` standalone viewer).</summary>
        public bool OmitSuspendedCeilings;
        /// <summary>When true, each storey band's meshing and classification only occludes against cells in the same band.</summary>
        public bool IsolateBandOcclusion;
        /// <summary>The finish a face without an override wears (`DEFAULT_FINISH`).</summary>
        public string DefaultFinish = StationFinishIds.DefaultMaterial;
        /// <summary>The finish the derived filling under a truss wears (`RAMP_SOFFIT_FINISH`).</summary>
        public string RampSoffitFinish = "ceil.steel";
        /// <summary>Finishes whose texture follows the document plane across cell and chunk boundaries.</summary>
        public Func<string, bool> UsesContinuousUv;
        /// <summary>Derived oriented <c>top</c> and <c>bottom</c> tilings on the native 0° <c>z = 0</c> ground plane.</summary>
        public StationGroundFaceField GroundFaceField;
        /// <summary>Authored per-tile finish overrides for derived oriented <c>z = 0</c> ground faces.</summary>
        public IReadOnlyDictionary<StationGroundFaceKey, StationGroundFaceRecord> GroundFaceFinishes;
    }

    /// <summary>Viewer meshing policy for standalone tray presentations (<c>StationExplodedTrayBuilder</c>).</summary>
    public sealed class StationCellViewerPolicy {
        /// <summary>Optional retained cell keys in original document coordinates; null keeps all solid cells.</summary>
        public HashSet<StationCellKey> RetainedCells;
        /// <summary>Omit <see cref="StationSurfaceRole.Ceiling"/> chunks emitted from suspended ceiling cells while keeping them non-occluding.</summary>
        public bool OmitSuspendedCeilings = true;
        /// <summary>Restrict face occlusion and neighbour checks to each storey band's own retained cells so tray seams re-emit caps.</summary>
        public bool IsolateBandOcclusion = true;

        public StationCellViewerPolicy() { }

        public StationCellViewerPolicy(HashSet<StationCellKey> retained, bool omitSuspendedCeilings = true,
            bool isolateBandOcclusion = true) {
            RetainedCells = retained;
            OmitSuspendedCeilings = omitSuspendedCeilings;
            IsolateBandOcclusion = isolateBandOcclusion;
        }
    }

    /// <summary>One painted surface the mesh presents, for picking and painting.</summary>
    public readonly struct StationCellFaceRecord {
        public readonly int X, Y, Z;
        public readonly StationFace Face;
        public readonly string FinishId;
        public readonly StationSurfaceRole Role;
        /// <summary>A 's always-drawn 45 slope (a face of the piece, not the cell).</summary>
        public readonly bool Slope;
        /// <summary>Derived oriented ground-face axis degrees (1..89), or 0 for ordinary cell faces.</summary>
        public readonly int GroundFaceAxis;
        /// <summary>Derived oriented ground-face tile X coordinate when <see cref="HasGroundFace"/> is true.</summary>
        public readonly int GroundFaceX;
        /// <summary>Derived oriented ground-face tile Y coordinate when <see cref="HasGroundFace"/> is true.</summary>
        public readonly int GroundFaceY;

        public StationCellFaceRecord(int x, int y, int z, StationFace face, string finishId, StationSurfaceRole role, bool slope,
            int groundFaceAxis = 0, int groundFaceX = 0, int groundFaceY = 0) {
            X = x; Y = y; Z = z; Face = face; FinishId = finishId; Role = role; Slope = slope;
            GroundFaceAxis = groundFaceAxis; GroundFaceX = groundFaceX; GroundFaceY = groundFaceY;
        }

        public bool HasGroundFace => GroundFaceAxis > 0;
        public StationGroundFaceKey GroundFaceKey => GroundFaceAxis > 0
            ? new StationGroundFaceKey(StationFaces.Name(Face), GroundFaceAxis, GroundFaceX, GroundFaceY)
            : default;
        public StationCellKey CellKey => new StationCellKey(X, Y, Z);
        public override string ToString() => HasGroundFace
            ? GroundFaceKey + ":" + FinishId
            : X + "," + Y + "," + Z + "/" + StationFaces.Name(Face) + ":" + FinishId;
    }

    /// <summary>One drawable run of triangles: chunk  storey  role  finish.</summary>
    public sealed class StationCellMeshGroup {
        public int ChunkX, ChunkY, Storey;
        public StationSurfaceRole Role;
        public string FinishId;
        public Vector3[] Positions;
        public Vector3[] Normals;
        public Color[] Colors;
        public Vector2[] Uvs;
        /// <summary>Per-vertex horizontal finish tangent `(tx, ty)` in document XY for oriented `plan` faces; null when none.</summary>
        public Vector2[] FinishAxes;
        public int[] Indices;
        /// <summary>Per triangle, the index into <see cref="StationCellMeshResult.Faces"/>.</summary>
        public int[] TriangleFaces;
        /// <summary>Self-contained face table for this chunk group, independent of station-wide face indices.</summary>
        public StationCellFaceRecord[] LocalFaces;
        /// <summary>Per triangle, the index into <see cref="LocalFaces"/>.</summary>
        public int[] LocalTriangleFaces;
        public Bounds Bounds;
        /// <summary>
        /// The cell whose face was minted first for this finish in the chunk  storey: the
        /// anchor the old unsplit group's level span was derived from. Role splits keep
        /// the anchor so they draw on exactly the storey the unsplit group drew on.
        /// </summary>
        public StationCellKey Anchor;
        /// <summary>Whether <see cref="Anchor"/> is meaningful (always true for a built group).</summary>
        public bool HasAnchor;
        /// <summary>Optional multi-storey visibility span (e.g. a split-ground z=0 wall top cap shared by B1 and 1F).</summary>
        public int[] LevelBands;

        internal int RetainedVertexCount;
        internal int RetainedTriangleCount;

        public int VertexCount => Positions != null ? Positions.Length : RetainedVertexCount;
        public int TriangleCount => Indices != null ? Indices.Length / 3 : RetainedTriangleCount;
        public string GroupKey => ChunkX + "," + ChunkY + "|" + Storey + "|" + Role + "|" + FinishId + (LevelBands != null ? "|cap" : "");
        public override string ToString() => GroupKey + " tris=" + TriangleCount;

        /// <summary>
        /// Drop CPU-side mesh upload arrays once the Unity <see cref="Mesh"/> and world pick buffers
        /// have been constructed, preserving counts, bounds, anchor and per-chunk local face records.
        /// </summary>
        public void ReleaseUploadBuffers() {
            RetainedVertexCount = VertexCount;
            RetainedTriangleCount = TriangleCount;
            Positions = null;
            Normals = null;
            Colors = null;
            Uvs = null;
            FinishAxes = null;
            Indices = null;
            TriangleFaces = null;
        }
    }

    /// <summary>
    /// Borrowed staging lists for one meshed chunk group during direct streaming upload.
    /// Valid only for the duration of the callback; callers must not retain references.
    /// </summary>
    public readonly struct StationCellMeshBuffers {
        public readonly List<float> Positions;
        public readonly List<float> Normals;
        public readonly List<float> Colors;
        public readonly List<float> Uvs;
        public readonly List<float> FinishAxes;
        public readonly List<int> Indices;

        public StationCellMeshBuffers(List<float> positions, List<float> normals, List<float> colors,
            List<float> uvs, List<int> indices, List<float> finishAxes = null) {
            Positions = positions;
            Normals = normals;
            Colors = colors;
            Uvs = uvs;
            FinishAxes = finishAxes;
            Indices = indices;
        }
    }

    public sealed class StationCellMeshResult {
        public List<StationCellMeshGroup> Groups = new List<StationCellMeshGroup>();
        public List<StationCellFaceRecord> Faces = new List<StationCellFaceRecord>();
        public int Triangles;
        public int CellsVisited;
        public int CellsDrawn;
        public int GeneratedGroundCells;
        public int SuspendedCeilingCells;
        public int FloatingPlateCells;
        /// <summary>Cells a slope cut shaved (their caps are the run's underside).</summary>
        public int SlopeCutCells;

        public int GroupCount => Groups.Count;

        /// <summary>Triangle counts per finish id, for the evidence report.</summary>
        public Dictionary<string, int> TrianglesByFinish() {
            var result = new Dictionary<string, int>(StringComparer.Ordinal);
            foreach (var group in Groups) {
                result.TryGetValue(group.FinishId, out var count);
                result[group.FinishId] = count + group.TriangleCount;
            }
            return result;
        }
    }

    public static class StationCellMesher {
        public const int ChunkSize = 16;

        /// <summary>Mesh the whole station into the document-axis groups the view binds.</summary>
        public static StationCellMeshResult Mesh(StationCellMeshInput input) {
            if (input == null) throw new ArgumentNullException(nameof(input));
            var session = new MeshSession(input);
            return session.Run();
        }

        /// <summary>
        /// Exact diagonal ground-cut polygons for angled or diverted tracks at <paramref name="groundZ"/>,
        /// mirroring <c>ChunkSystem.ts</c> lines 958–981 so street meshing clips cleanly around angled rail beds.
        /// </summary>
        public static List<PlanPoint[]> ComputeTrackGroundCuts(IReadOnlyList<StationModuleRecord> modules, int groundZ) {
            List<PlanPoint[]> cuts = null;
            if (modules == null) return null;
            for (int idx = 0; idx < modules.Count; idx++) {
                var m = modules[idx];
                if (m == null || !string.Equals(m.Type, "track", StringComparison.Ordinal) || m.Z != groundZ) continue;
                double rot = m.EffectiveRotation;
                if (StationBlockAxis.IsInteger(rot) && !m.Diversion.HasValue) continue;
                cuts ??= new List<PlanPoint[]>();
                int d = Math.Max(1, m.Depth);
                double cy = (d - 1) * 0.5;
                double offX = m.HasRailOffset ? m.RailOffsetX : 0.0;
                double offY = m.HasRailOffset ? m.RailOffsetY : 0.0;
                if (!m.Diversion.HasValue) {
                    PlanPoint Corner(double i, double j) {
                        StationBlockAxis.RailPoint(m.X, m.Y, rot, offX, offY, i, j, out double px, out double py);
                        return new PlanPoint(px + 0.5, py + 0.5);
                    }
                    cuts.Add(new[] {
                        Corner(-0.5, -0.5),
                        Corner(m.Width - 0.5, -0.5),
                        Corner(m.Width - 0.5, d - 0.5),
                        Corner(-0.5, d - 0.5),
                    });
                } else {
                    int steps = Math.Max(2, (int)Math.Ceiling(m.Width * 2.0));
                    PlanPoint Pt(int step, double side) {
                        double lx = (m.Width * (double)step) / steps - 0.5;
                        StationBlockAxis.TurnoutAt(m.Width, m.Diversion, lx, out double shift, out double slope);
                        double off = (side * d * 0.5) / Math.Sqrt(1.0 + slope * slope);
                        StationBlockAxis.RailPoint(m.X, m.Y, rot, offX, offY, lx - off * slope, cy + shift + off, out double px, out double py);
                        return new PlanPoint(px + 0.5, py + 0.5);
                    }
                    for (int s = 0; s < steps; s++) {
                        cuts.Add(new[] { Pt(s, -1), Pt(s + 1, -1), Pt(s + 1, 1), Pt(s, 1) });
                    }
                }
            }
            return cuts;
        }
    }

    internal sealed class MeshPlanEntry {
        public readonly StationMeshCell Cell;
        public readonly StationCellKey Key;
        public readonly PlanPoint[][] Polys;
        public readonly double X0, Y0, X1, Y1;

        public MeshPlanEntry(StationMeshCell cell, PlanPoint[][] polys, double x0, double y0, double x1, double y1) {
            Cell = cell;
            Key = cell.Key;
            Polys = polys;
            X0 = x0; Y0 = y0; X1 = x1; Y1 = y1;
        }
    }

    internal sealed class MeshPlanIndex {
        readonly Dictionary<StationCellKey, StationMeshCell> planByKey;
        readonly Dictionary<StationCellKey, MeshPlanEntry> entryByKey;
        readonly Dictionary<StationCellKey, List<MeshPlanEntry>> buckets;
        readonly Dictionary<StationCellKey, int> planChunkCounts;
        readonly int chunkSize;
        readonly MeshPlanIndex primary;
        readonly MeshPlanIndex overlay;

        public bool HasPlans => primary != null
            ? (primary.HasPlans || (overlay != null && overlay.HasPlans))
            : (planByKey.Count > 0 || buckets.Count > 0);

        public MeshPlanIndex(int chunkSize = StationCellMesher.ChunkSize) {
            this.chunkSize = chunkSize;
            planByKey = new Dictionary<StationCellKey, StationMeshCell>();
            entryByKey = new Dictionary<StationCellKey, MeshPlanEntry>();
            buckets = new Dictionary<StationCellKey, List<MeshPlanEntry>>();
            planChunkCounts = new Dictionary<StationCellKey, int>();
        }

        MeshPlanIndex(MeshPlanIndex primary, MeshPlanIndex overlay) {
            this.primary = primary;
            this.overlay = overlay;
            chunkSize = primary?.chunkSize ?? overlay?.chunkSize ?? StationCellMesher.ChunkSize;
        }

        public static MeshPlanIndex WithOverlay(MeshPlanIndex primary, MeshPlanIndex overlay) {
            if (overlay == null || !overlay.HasPlans) return primary;
            if (primary == null || !primary.HasPlans) return overlay;
            return new MeshPlanIndex(primary, overlay);
        }

        public bool HasPlanAt(StationCellKey key) =>
            primary != null
                ? (primary.HasPlanAt(key) || (overlay != null && overlay.HasPlanAt(key)))
                : planByKey.ContainsKey(key);

        public bool TryGetPlan(StationCellKey key, out StationMeshCell cell) {
            if (primary != null) {
                if (primary.TryGetPlan(key, out cell)) return true;
                if (overlay != null) return overlay.TryGetPlan(key, out cell);
                cell = default;
                return false;
            }
            return planByKey.TryGetValue(key, out cell);
        }

        public bool HasPlanNear(int x, int y, int z) =>
            primary != null
                ? (primary.HasPlanNear(x, y, z) || (overlay != null && overlay.HasPlanNear(x, y, z)))
                : buckets.ContainsKey(new StationCellKey(x, y, z));

        public bool HasPlanNearChunk(int cx, int cy, int z) =>
            primary != null
                ? (primary.HasPlanNearChunk(cx, cy, z) || (overlay != null && overlay.HasPlanNearChunk(cx, cy, z)))
                : planChunkCounts.ContainsKey(new StationCellKey(cx, cy, z));

        public List<MeshPlanEntry> BucketAt(int bx, int by, int z) {
            if (primary != null) return primary.BucketAt(bx, by, z) ?? overlay?.BucketAt(bx, by, z);
            return buckets.TryGetValue(new StationCellKey(bx, by, z), out var list) ? list : null;
        }

        public bool ContainsSolidPointInBucket(int bx, int by, int wz, double wx, double wy, Func<int, int, int, bool> isSolid) {
            if (primary != null) {
                return primary.ContainsSolidPointInBucket(bx, by, wz, wx, wy, isSolid) ||
                       (overlay != null && overlay.ContainsSolidPointInBucket(bx, by, wz, wx, wy, isSolid));
            }
            if (!buckets.TryGetValue(new StationCellKey(bx, by, wz), out var list)) return false;
            for (int i = 0; i < list.Count; i++) {
                var e = list[i];
                if (!e.Cell.DefaultFinish && !isSolid(e.Cell.X, e.Cell.Y, wz)) continue;
                if (wx < e.X0 - 1e-6 || wx > e.X1 + 1e-6 || wy < e.Y0 - 1e-6 || wy > e.Y1 + 1e-6) continue;
                for (int p = 0; p < e.Polys.Length; p++) {
                    if (StationBlockPlans.PointInPolygon(wx, wy, e.Polys[p])) return true;
                }
            }
            return false;
        }

        public void EntriesInBox(double x0, double y0, double x1, double y1, int z, List<MeshPlanEntry> outList) {
            outList.Clear();
            if (primary != null) {
                HashSet<MeshPlanEntry> seenComp = null;
                primary.CollectEntriesInBox(x0, y0, x1, y1, z, outList, ref seenComp);
                if (overlay != null) overlay.CollectEntriesInBox(x0, y0, x1, y1, z, outList, ref seenComp);
                return;
            }
            HashSet<MeshPlanEntry> seen = null;
            CollectEntriesInBox(x0, y0, x1, y1, z, outList, ref seen);
        }

        void CollectEntriesInBox(double x0, double y0, double x1, double y1, int z, List<MeshPlanEntry> outList, ref HashSet<MeshPlanEntry> seen) {
            int bx0 = (int)Math.Floor(x0 - 0.05), bx1 = (int)Math.Floor(x1 + 0.05);
            int by0 = (int)Math.Floor(y0 - 0.05), by1 = (int)Math.Floor(y1 + 0.05);
            for (int bx = bx0; bx <= bx1; bx++) {
                for (int by = by0; by <= by1; by++) {
                    if (!buckets.TryGetValue(new StationCellKey(bx, by, z), out var list)) continue;
                    for (int i = 0; i < list.Count; i++) {
                        var e = list[i];
                        if (e.X1 < x0 - 0.05 || e.X0 > x1 + 0.05 || e.Y1 < y0 - 0.05 || e.Y0 > y1 + 0.05) continue;
                        if (seen == null) {
                            if (outList.Count == 0) { outList.Add(e); continue; }
                            if (outList.Count == 1 && ReferenceEquals(outList[0], e)) continue;
                            seen = new HashSet<MeshPlanEntry>();
                            for (int k = 0; k < outList.Count; k++) seen.Add(outList[k]);
                        }
                        if (!seen.Add(e)) continue;
                        outList.Add(e);
                    }
                }
            }
        }

        public void Remove(StationCellKey key) {
            planByKey.Remove(key);
            if (!entryByKey.TryGetValue(key, out var entry)) return;
            entryByKey.Remove(key);
            int bx0 = (int)Math.Floor(entry.X0 - 0.05), bx1 = (int)Math.Floor(entry.X1 + 0.05);
            int by0 = (int)Math.Floor(entry.Y0 - 0.05), by1 = (int)Math.Floor(entry.Y1 + 0.05);
            for (int bx = bx0; bx <= bx1; bx++) {
                for (int by = by0; by <= by1; by++) {
                    var bk = new StationCellKey(bx, by, entry.Key.Z);
                    if (buckets.TryGetValue(bk, out var list)) {
                        for (int i = list.Count - 1; i >= 0; i--) {
                            if (ReferenceEquals(list[i], entry)) { list.RemoveAt(i); break; }
                        }
                        if (list.Count == 0) buckets.Remove(bk);
                    }
                    int cx = MeshSession.FloorDiv(bx, chunkSize) * chunkSize;
                    int cy = MeshSession.FloorDiv(by, chunkSize) * chunkSize;
                    var ck = new StationCellKey(cx, cy, entry.Key.Z);
                    if (planChunkCounts.TryGetValue(ck, out int cnt)) {
                        if (cnt <= 1) planChunkCounts.Remove(ck);
                        else planChunkCounts[ck] = cnt - 1;
                    }
                }
            }
        }

        public void Upsert(in StationMeshCell c) {
            var key = c.Key;
            Remove(key);
            if (!c.Solid || !c.HasPlan) return;
            planByKey[key] = c;
            var polys = MeshCellWorldPolygons(c);
            if (polys.Length == 0) return;
            double x0 = double.PositiveInfinity, y0 = double.PositiveInfinity;
            double x1 = double.NegativeInfinity, y1 = double.NegativeInfinity;
            for (int p = 0; p < polys.Length; p++) {
                StationBlockPlans.PolygonBounds(polys[p], out double px0, out double py0, out double px1, out double py1);
                if (px0 < x0) x0 = px0;
                if (py0 < y0) y0 = py0;
                if (px1 > x1) x1 = px1;
                if (py1 > y1) y1 = py1;
            }
            var entry = new MeshPlanEntry(c, polys, x0, y0, x1, y1);
            entryByKey[key] = entry;
            int bx0 = (int)Math.Floor(x0 - 0.05), bx1 = (int)Math.Floor(x1 + 0.05);
            int by0 = (int)Math.Floor(y0 - 0.05), by1 = (int)Math.Floor(y1 + 0.05);
            for (int bx = bx0; bx <= bx1; bx++) {
                for (int by = by0; by <= by1; by++) {
                    var bk = new StationCellKey(bx, by, c.Z);
                    if (!buckets.TryGetValue(bk, out var list)) buckets[bk] = list = new List<MeshPlanEntry>(2);
                    list.Add(entry);
                    int cx = MeshSession.FloorDiv(bx, chunkSize) * chunkSize;
                    int cy = MeshSession.FloorDiv(by, chunkSize) * chunkSize;
                    var ck = new StationCellKey(cx, cy, c.Z);
                    planChunkCounts[ck] = planChunkCounts.TryGetValue(ck, out int cnt) ? cnt + 1 : 1;
                }
            }
        }

        public static PlanPoint[][] MeshCellWorldPolygons(in StationMeshCell c) {
            double[][] paths;
            if (c.Patches != null) {
                paths = c.Patches;
            } else if (!c.Shape.IsFull && !(c.Shape.IsTriangle && c.Shape.Triangle != StationTriangleKind.Plan)) {
                paths = StationCellPlans.ShapeFootprints(c.Plan ?? StationBlockPlans.UnitSquare, c.Shape);
            } else {
                paths = new[] { c.Plan ?? StationBlockPlans.UnitSquare };
            }
            var polys = new List<PlanPoint[]>(paths.Length);
            for (int i = 0; i < paths.Length; i++) {
                var p = StationBlockPlans.AbsolutePolygon(c.X, c.Y, paths[i]);
                if (p.Length >= 3) polys.Add(p);
            }
            return polys.ToArray();
        }

        public static MeshPlanIndex Build(
            IEnumerable<StationMeshCell> authoredCells,
            IEnumerable<StationMeshCell> extraFillers = null,
            int chunkSize = StationCellMesher.ChunkSize) {
            MeshPlanIndex primaryIdx = null;
            if (authoredCells != null) {
                foreach (var c in authoredCells) {
                    if (!c.Solid || !c.HasPlan) continue;
                    primaryIdx ??= new MeshPlanIndex(chunkSize);
                    primaryIdx.Upsert(c);
                }
            }
            MeshPlanIndex extraIdx = null;
            if (extraFillers != null) {
                foreach (var f in extraFillers) {
                    if (!f.Solid || !f.HasPlan) continue;
                    extraIdx ??= new MeshPlanIndex(chunkSize);
                    extraIdx.Upsert(f);
                }
            }
            return WithOverlay(primaryIdx, extraIdx);
        }

        public static void BuildClippedGroundFromPlanKeys(
            HashSet<StationCellKey> groundPlanKeys,
            Dictionary<StationCellKey, StationMeshCell> authoredCells,
            HashSet<StationCellKey> voids,
            IReadOnlyList<PlanPoint[]> trackGroundCuts,
            int groundZ,
            bool hasWindow, int gx0, int gx1, int gy0, int gy1,
            Dictionary<StationCellKey, StationMeshCell> outFillers,
            HashSet<StationCellKey> outFullyClipped) {
            outFillers.Clear();
            outFullyClipped.Clear();
            if (!hasWindow) return;

            var groundCuts = new List<PlanPoint[]>();
            if (groundPlanKeys != null && groundPlanKeys.Count > 0) {
                foreach (var k in groundPlanKeys) {
                    if (authoredCells.TryGetValue(k, out var c) && c.Solid && c.HasPlan) {
                        var polys = MeshCellWorldPolygons(c);
                        for (int p = 0; p < polys.Length; p++) groundCuts.Add(polys[p]);
                    }
                }
            }
            if (trackGroundCuts != null) {
                for (int i = 0; i < trackGroundCuts.Count; i++) {
                    var poly = trackGroundCuts[i];
                    if (poly != null && poly.Length >= 3) groundCuts.Add(poly);
                }
            }
            if (groundCuts.Count == 0) return;

            var cutBuckets = new Dictionary<StationCellKey, List<PlanPoint[]>>();
            for (int i = 0; i < groundCuts.Count; i++) {
                var poly = groundCuts[i];
                StationBlockPlans.PolygonBounds(poly, out double px0, out double py0, out double px1, out double py1);
                int bx0 = Math.Max(gx0, (int)Math.Floor(px0 - 0.05));
                int bx1 = Math.Min(gx1, (int)Math.Floor(px1 + 0.05));
                int by0 = Math.Max(gy0, (int)Math.Floor(py0 - 0.05));
                int by1 = Math.Min(gy1, (int)Math.Floor(py1 + 0.05));
                for (int bx = bx0; bx <= bx1; bx++) {
                    for (int by = by0; by <= by1; by++) {
                        var bk = new StationCellKey(bx, by, groundZ);
                        if (!cutBuckets.TryGetValue(bk, out var list)) cutBuckets[bk] = list = new List<PlanPoint[]>(2);
                        list.Add(poly);
                    }
                }
            }

            foreach (var kv in cutBuckets) {
                var bk = kv.Key;
                if (voids != null && voids.Contains(bk)) continue;
                if (authoredCells.TryGetValue(bk, out var ac) && ac.Solid && !ac.HasPlan) continue;
                int bx = bk.X, by = bk.Y;
                var sq = new[] {
                    new PlanPoint(bx, by),
                    new PlanPoint(bx + 1, by),
                    new PlanPoint(bx + 1, by + 1),
                    new PlanPoint(bx, by + 1),
                };
                var rem = StationBlockPlans.SubtractPolygons(new[] { sq }, kv.Value);
                if (rem.Count == 0) {
                    outFullyClipped.Add(bk);
                    continue;
                }
                var patches = new double[rem.Count][];
                for (int p = 0; p < rem.Count; p++) {
                    patches[p] = StationBlockPlans.RelativeFlat(bx, by, rem[p]);
                }
                outFillers[bk] = new StationMeshCell {
                    X = bx, Y = by, Z = groundZ, Solid = true,
                    Shape = StationCellShape.Full,
                    Plan = StationBlockPlans.UnitSquare,
                    Patches = patches,
                    DefaultFinish = true,
                };
            }
        }

        public static void BuildClippedGround(
            IEnumerable<StationMeshCell> authoredCells,
            HashSet<StationCellKey> voids,
            IReadOnlyList<PlanPoint[]> trackGroundCuts,
            int groundZ,
            bool hasWindow, int gx0, int gx1, int gy0, int gy1,
            Dictionary<StationCellKey, StationMeshCell> outFillers,
            HashSet<StationCellKey> outFullyClipped) {
            outFillers.Clear();
            outFullyClipped.Clear();
            if (!hasWindow) return;

            var groundCuts = new List<PlanPoint[]>();
            var authoredGroundSolid = new HashSet<StationCellKey>();
            var authoredGroundPlan = new HashSet<StationCellKey>();

            if (authoredCells != null) {
                foreach (var c in authoredCells) {
                    if (!c.Solid || c.Z != groundZ) continue;
                    authoredGroundSolid.Add(c.Key);
                    if (c.HasPlan) {
                        authoredGroundPlan.Add(c.Key);
                        var polys = MeshCellWorldPolygons(c);
                        for (int p = 0; p < polys.Length; p++) groundCuts.Add(polys[p]);
                    }
                }
            }
            if (trackGroundCuts != null) {
                for (int i = 0; i < trackGroundCuts.Count; i++) {
                    var poly = trackGroundCuts[i];
                    if (poly != null && poly.Length >= 3) groundCuts.Add(poly);
                }
            }
            if (groundCuts.Count == 0) return;

            var cutBuckets = new Dictionary<StationCellKey, List<PlanPoint[]>>();
            for (int i = 0; i < groundCuts.Count; i++) {
                var poly = groundCuts[i];
                StationBlockPlans.PolygonBounds(poly, out double px0, out double py0, out double px1, out double py1);
                int bx0 = Math.Max(gx0, (int)Math.Floor(px0 - 0.05));
                int bx1 = Math.Min(gx1, (int)Math.Floor(px1 + 0.05));
                int by0 = Math.Max(gy0, (int)Math.Floor(py0 - 0.05));
                int by1 = Math.Min(gy1, (int)Math.Floor(py1 + 0.05));
                for (int bx = bx0; bx <= bx1; bx++) {
                    for (int by = by0; by <= by1; by++) {
                        var bk = new StationCellKey(bx, by, groundZ);
                        if (!cutBuckets.TryGetValue(bk, out var list)) cutBuckets[bk] = list = new List<PlanPoint[]>(2);
                        list.Add(poly);
                    }
                }
            }

            foreach (var kv in cutBuckets) {
                var bk = kv.Key;
                if (voids != null && voids.Contains(bk)) continue;
                if (authoredGroundSolid.Contains(bk) && !authoredGroundPlan.Contains(bk)) continue;
                int bx = bk.X, by = bk.Y;
                var sq = new[] {
                    new PlanPoint(bx, by),
                    new PlanPoint(bx + 1, by),
                    new PlanPoint(bx + 1, by + 1),
                    new PlanPoint(bx, by + 1),
                };
                var rem = StationBlockPlans.SubtractPolygons(new[] { sq }, kv.Value);
                if (rem.Count == 0) {
                    outFullyClipped.Add(bk);
                    continue;
                }
                var patches = new double[rem.Count][];
                for (int p = 0; p < rem.Count; p++) {
                    patches[p] = StationBlockPlans.RelativeFlat(bx, by, rem[p]);
                }
                outFillers[bk] = new StationMeshCell {
                    X = bx, Y = by, Z = groundZ, Solid = true,
                    Shape = StationCellShape.Full,
                    Plan = StationBlockPlans.UnitSquare,
                    Patches = patches,
                    DefaultFinish = true,
                };
            }
        }
    }

    internal static class StationCellSurfacePolicy {
        internal delegate bool CellLookup(StationCellKey key, out StationMeshCell cell);

        const StationMeshCellFlags Plates = StationMeshCellFlags.SuspendedCeiling | StationMeshCellFlags.OpeningCeiling;
        const StationMeshCellFlags NonPlain = Plates | StationMeshCellFlags.Wall;
        static readonly (int x, int y)[] Neighbours = { (1, 0), (-1, 0), (0, 1), (0, -1) };

        // Classify against the physical courses, including those in hidden storeys.
        internal static bool IsCeiling(StationMeshCell cell, int band, int height, bool infer, CellLookup lookup, int groundZ = 0) {
            if (!infer) return (cell.Flags & StationMeshCellFlags.SuspendedCeiling) != 0;
            int x = cell.X, y = cell.Y, z = cell.Z;
            int minClear = Math.Min(3, Math.Max(1, height - 1));
            if (z - band < minClear) return false;
            if ((cell.Flags & Plates) != 0) return true;
            // Never infer untagged street-level ground (z = 0) as a suspended ceiling of an
            // underground storey when 1F is raised above 0 m.
            if (z == groundZ) return false;
            if (!cell.Shape.IsFull || (cell.Flags & StationMeshCellFlags.Wall) != 0) return false;
            if (IsSolid(lookup, x, y, z + 1)) return false;
            // A nearby upper floor identifies lining even at a stair opening.
            if (z + 1 == band + height && HasPlainNeighbour(lookup, x, y, z + 1)) return false;
            if (!lookup(new StationCellKey(x, y, band), out var floor) ||
                !floor.Shape.IsFull || (floor.Flags & Plates) != 0) return false;
            for (int course = band + 1; course < z; course++) {
                if (IsSolid(lookup, x, y, course)) return false;
            }
            foreach (var (dx, dy) in Neighbours) {
                if (IsSolid(lookup, x + dx, y + dy, z)) return true;
            }
            return false;
        }

        // A masonry roof is an exposed, backed deck at or above grade. The footprint
        // excludes wall crests. Only its exposed cap gets the independent roof toggle.
        internal static bool IsMasonryRoof(StationMeshCell cell, int band, int height, int grade, CellLookup lookup) {
            int x = cell.X, y = cell.Y, z = cell.Z;
            if (z < grade || (z != grade && z - band < 3)) return false;
            if (!cell.Shape.IsFull || (cell.Flags & NonPlain) != 0 ||
                (cell.Finish.Top?.StartsWith("wall.", StringComparison.Ordinal) ?? false)) return false;
            if (IsSolid(lookup, x, y, z + 1) || !IsPlain(lookup, x, y, z - 1)) return false;
            if (z + 1 == band + height && HasPlainNeighbour(lookup, x, y, z + 1)) return false;
            for (int dx = -1; dx <= 1; dx += 2) {
                for (int dy = -1; dy <= 1; dy += 2) {
                    if (IsPlain(lookup, x + dx, y, z) && IsPlain(lookup, x, y + dy, z) &&
                        IsPlain(lookup, x + dx, y + dy, z)) return true;
                }
            }
            return false;
        }

        static bool HasPlainNeighbour(CellLookup lookup, int x, int y, int z) {
            foreach (var (dx, dy) in Neighbours) {
                if (IsPlain(lookup, x + dx, y + dy, z)) return true;
            }
            return false;
        }

        static bool IsSolid(CellLookup lookup, int x, int y, int z) =>
            lookup(new StationCellKey(x, y, z), out var cell) && cell.Solid;

        static bool IsPlain(CellLookup lookup, int x, int y, int z) =>
            lookup(new StationCellKey(x, y, z), out var cell) && cell.Solid &&
            cell.Shape.IsFull && (cell.Flags & NonPlain) == 0;
    }

    internal interface IMeshCellSource {
        List<MeshSession.Profile> Sections { get; }
        MeshSession.Profile[] BlockProfiles { get; }
        int FaceRecord(int x, int y, int z, StationFace face, int finishIdx, StationSurfaceRole role, bool slope,
            int gfAxis = 0, int gfX = 0, int gfY = 0);
        StationCellFaceRecord GetFaceRecord(int index);
        string FinishId(int index);
        bool UsesContinuousUv(string finishId);
        void FinishIndexes(StationCellKey key, StationSlopeCut cut, out int top, out int bottom,
            out int e, out int w, out int n, out int s, out bool filled);
        int GroundZ { get; }
        StationGroundFaceField GroundFaceField { get; }
        int ResolveGroundFaceFinishIndex(StationGroundFaceTile tile);
        bool IsMasonryRoof(StationCellKey key);
        bool IsWallCell(StationCellKey key);
        bool IsHidden(StationCellKey key);
        bool IsFilled(StationCellKey key);
        bool HasSlope(StationCellKey key);
        StationSlopeCut CutAt(StationCellKey key);
        StationCellShape ShapeAt(StationCellKey key);
        StationCellInset InsetAt(StationCellKey key);
        bool IsSuspended(StationCellKey key);
        bool IsPassSolid(StationCellKey key, int band, StationSurfaceRole passRole);
        bool IsBandSolid(StationCellKey key, int band);
        bool IsEmitted(StationCellKey key, int band, StationSurfaceRole passRole);
        bool TryGetMeshCell(StationCellKey key, out StationMeshCell cell);
        MeshPlanIndex ActivePlanIndex(StationSurfaceRole passRole);
        int DefaultFinishIndex();
        int GroundDisplayBand();
        bool IsSplitGroundCap(int x, int y, int z, int band);
        void NoteCellDrawn();
        void EmitGroup(StationCellMeshGroup group);
        bool StreamDirect { get; }
        void EmitStreamedGroup(StationCellMeshGroup group, StationCellMeshBuffers buffers);
        MeshSession.VecBuilder RentBuilder();
        void ReturnBuilder(MeshSession.VecBuilder builder);
    }

    /// <summary>Per-mesh working state: mirrors one `ChunkSystem.meshStation` rebuild.</summary>
    sealed class MeshSession : IMeshCellSource {
        readonly StationCellMeshInput input;
        readonly StationCellSurfacePolicy.CellLookup lookup;
        readonly StationCellMeshResult result = new StationCellMeshResult();

        readonly Dictionary<StationCellKey, StationMeshCell> cells;
        readonly HashSet<StationCellKey> groundKeys = new HashSet<StationCellKey>();
        readonly Dictionary<long, int> groundOfColumn;
        readonly HashSet<StationCellKey> suspended = new HashSet<StationCellKey>();
        readonly HashSet<StationCellKey> floating = new HashSet<StationCellKey>();
        /// <summary>Top faces of the storey's slab: the source's auto-ceiling/roof surfaces.</summary>
        readonly Dictionary<StationCellKey, StationSlopeCut> slope;
        readonly Dictionary<StationCellKey, StationCellInset> insets;
        readonly HashSet<StationCellKey> fills;
        readonly HashSet<StationCellKey> hidden;
        readonly Stack<VecBuilder> builderPool = new Stack<VecBuilder>(16);

        internal readonly struct FaceRecordKey : IEquatable<FaceRecordKey> {
            readonly long a;
            readonly long b;
            readonly long c;

            public FaceRecordKey(int x, int y, int z, StationFace face, int finishIndex, StationSurfaceRole role, bool slope,
                int gfAxis = 0, int gfX = 0, int gfY = 0) {
                a = ((long)x << 32) | (uint)y;
                b = ((long)z << 32) | (((long)(uint)finishIndex & 0xFFFFFFL) << 8) | (((long)role & 0xFL) << 4) | (((long)face & 0x7L) << 1) | (slope ? 1L : 0L);
                c = gfAxis > 0
                    ? (((long)gfAxis & 0xFFL) << 56) | (((long)(gfX + 134217728) & 0xFFFFFFFL) << 28) | ((long)(gfY + 134217728) & 0xFFFFFFFL)
                    : 0L;
            }

            public bool Equals(FaceRecordKey other) => a == other.a && b == other.b && c == other.c;
            public override bool Equals(object obj) => obj is FaceRecordKey other && Equals(other);
            public override int GetHashCode() {
                unchecked {
                    long h = a * -7046029254386353131L + b * -4417276706812531889L + c * -668265263L;
                    return (int)(h ^ (long)((ulong)h >> 32));
                }
            }
        }

        readonly List<string> finishIds = new List<string>();
        readonly Dictionary<string, int> finishIndex = new Dictionary<string, int>(StringComparer.Ordinal);
        readonly Dictionary<FaceRecordKey, int> faceRecordIndex = new Dictionary<FaceRecordKey, int>();

        // Scratch reused per cell, as the source does.
        readonly List<Profile> sections = new List<Profile>(2);
        readonly Profile[] blockProfiles = new Profile[16];
        readonly Dictionary<int, HashSet<StationCellKey>> emitByBand = new Dictionary<int, HashSet<StationCellKey>>();
        HashSet<StationCellKey> groundEmitSet;
        readonly Dictionary<StationCellKey, StationMeshCell> clippedGroundFillers = new Dictionary<StationCellKey, StationMeshCell>();
        readonly HashSet<StationCellKey> fullyClippedGround = new HashSet<StationCellKey>();
        MeshPlanIndex stationPlanIndex;
        MeshPlanIndex groundPlanIndex;

        public List<Profile> Sections => sections;
        public Profile[] BlockProfiles => blockProfiles;

        public MeshSession(StationCellMeshInput input) {
            this.input = input;
            cells = new Dictionary<StationCellKey, StationMeshCell>(Math.Max(16, input.Cells.Count));
            groundOfColumn = new Dictionary<long, int>(Math.Max(16, input.Cells.Count / 2));
            lookup = cells.TryGetValue;
            slope = input.SlopeCuts ?? new Dictionary<StationCellKey, StationSlopeCut>();
            insets = input.Insets ?? new Dictionary<StationCellKey, StationCellInset>();
            fills = input.SlopeFills ?? new HashSet<StationCellKey>();
            hidden = input.HiddenCells ?? new HashSet<StationCellKey>();
            // The default ids keep stable part order across a station.
            FinishIndex(input.DefaultFinish);
        }

        public VecBuilder RentBuilder() {
            if (builderPool.Count > 0) {
                var b = builderPool.Pop();
                b.Clear();
                return b;
            }
            return new VecBuilder();
        }

        public void ReturnBuilder(VecBuilder builder) {
            if (builder == null) return;
            builder.Clear();
            if (builderPool.Count < 64) builderPool.Push(builder);
        }

        static long PackColumn(int x, int y) => ((long)x << 32) | (uint)y;

        public StationCellMeshResult Run() {
            CollectCells();
            Classify();
            MeshBands();
            if (input.BuildGround) MeshGround();
            return result;
        }

        /* ------------------------------------------------------------ collection */

        void CollectCells() {
            foreach (var cell in input.Cells) {
                if (!cell.Solid) continue;
                var key = cell.Key;
                cells[key] = cell;
            }
            // The generated street (`sim/ground.ts` `withGround` minus openings): the
            // window is the station's own content plus GROUND_MARGIN, every coordinate
            // the document speaks for is skipped (a solid *or* a dug void), and so is
            // every module-derived hole.
            if (input.VirtualGround) {
                int minX, maxX, minY, maxY;
                if (input.HasGroundWindow) {
                    minX = input.GroundX0; maxX = input.GroundX1;
                    minY = input.GroundY0; maxY = input.GroundY1;
                } else {
                    minX = int.MaxValue; maxX = int.MinValue; minY = int.MaxValue; maxY = int.MinValue;
                    int pMinX = int.MaxValue, pMaxX = int.MinValue, pMinY = int.MaxValue, pMaxY = int.MinValue;
                    foreach (var cell in input.Cells) {
                        if (cell.Solid && cell.Z == input.GroundZ && (cell.Flags & StationMeshCellFlags.PaintedGround) != 0) {
                            if (cell.X < pMinX) pMinX = cell.X;
                            if (cell.X > pMaxX) pMaxX = cell.X;
                            if (cell.Y < pMinY) pMinY = cell.Y;
                            if (cell.Y > pMaxY) pMaxY = cell.Y;
                        } else {
                            if (cell.X < minX) minX = cell.X;
                            if (cell.X > maxX) maxX = cell.X;
                            if (cell.Y < minY) minY = cell.Y;
                            if (cell.Y > maxY) maxY = cell.Y;
                        }
                    }
                    foreach (var voidKey in input.Voids) {
                        if (voidKey.X < minX) minX = voidKey.X;
                        if (voidKey.X > maxX) maxX = voidKey.X;
                        if (voidKey.Y < minY) minY = voidKey.Y;
                        if (voidKey.Y > maxY) maxY = voidKey.Y;
                    }
                    if (minX == int.MaxValue) { minX = maxX = 0; minY = maxY = 0; }
                    minX -= input.GroundMargin; maxX += input.GroundMargin;
                    minY -= input.GroundMargin; maxY += input.GroundMargin;
                    if (pMinX != int.MaxValue) {
                        if (pMinX < minX) minX = pMinX;
                        if (pMaxX > maxX) maxX = pMaxX;
                        if (pMinY < minY) minY = pMinY;
                        if (pMaxY > maxY) maxY = pMaxY;
                    }
                }
                MeshPlanIndex.BuildClippedGround(
                    cells.Values, input.Voids, input.GroundCuts, input.GroundZ,
                    true, minX, maxX, minY, maxY,
                    clippedGroundFillers, fullyClippedGround);
                for (var x = minX; x <= maxX; x++) {
                    for (var y = minY; y <= maxY; y++) {
                        var key = new StationCellKey(x, y, input.GroundZ);
                        if (cells.ContainsKey(key) || input.Voids.Contains(key) || input.GroundHoles.Contains(key) ||
                            fullyClippedGround.Contains(key) || clippedGroundFillers.ContainsKey(key)) continue;
                        var cell = new StationMeshCell {
                            X = x, Y = y, Z = input.GroundZ, Solid = true,
                            Shape = StationCellShape.Full, Flags = StationMeshCellFlags.None,
                        };
                        cells[key] = cell;
                        groundKeys.Add(key);
                        result.GeneratedGroundCells++;
                    }
                }
                foreach (var cell in input.Cells) {
                    if (cell.Solid && cell.Z == input.GroundZ && !hidden.Contains(cell.Key)) groundKeys.Add(cell.Key);
                }
            }
            stationPlanIndex = MeshPlanIndex.Build(cells.Values);
            groundPlanIndex = clippedGroundFillers.Count > 0
                ? MeshPlanIndex.Build(cells.Values, clippedGroundFillers.Values)
                : stationPlanIndex;
        }

        void Classify() {
            foreach (var pair in cells) {
                if (groundKeys.Contains(pair.Key)) continue;
                int b = StoreyBand(pair.Key.Z);
                if (StationCellSurfacePolicy.IsCeiling(pair.Value, b,
                        BandHeight(b), input.BuildCeilings, lookup, input.GroundZ)) suspended.Add(pair.Key);
            }
            if (input.BuildCeilings) result.SuspendedCeilingCells = suspended.Count;
            // The lowest storey each column reaches: a block standing on it has nothing
            // under it, so it is a plate hanging in space (the source's `floating`).
            groundOfColumn.Clear();
            foreach (var pair in cells) {
                var cell = pair.Value;
                if (!cell.Solid) continue;
                var band = StoreyBand(cell.Z);
                var column = PackColumn(cell.X, cell.Y);
                if (!groundOfColumn.TryGetValue(column, out var current) || band < current) groundOfColumn[column] = band;
            }
            foreach (var pair in cells) {
                var cell = pair.Value;
                if (!cell.Solid) continue;
                if ((cell.Flags & StationMeshCellFlags.OpeningCeiling) != 0 || suspended.Contains(pair.Key)) continue;
                var band = StoreyBand(cell.Z);
                if (groundOfColumn.TryGetValue(PackColumn(cell.X, cell.Y), out var ground) && band == ground) floating.Add(pair.Key);
            }
            groundOfColumn.Clear();
            result.FloatingPlateCells = floating.Count;
            result.SlopeCutCells = slope.Count;
        }

        int StoreyBand(int z) => StationFloors.Band(z, input.Floors, input.LevelBase, input.StoreyHeight);
        public int GroundDisplayBand() => StoreyBand(input.GroundZ);
        int BandHeight(int bandZ) => StationFloors.BandHeight(bandZ, input.Floors, input.LevelBase, input.StoreyHeight);
        public bool IsSplitGroundCap(int x, int y, int z, int band) => false;

        /* ------------------------------------------------------------- meshing */

        void MeshBands() {
            var authoredByBand = new SortedDictionary<int, List<StationCellKey>>();
            foreach (var pair in cells) {
                var cell = pair.Value;
                if (!cell.Solid) continue;
                if (groundKeys.Contains(pair.Key)) continue;
                // A hidden cell is drawn by no pass of this storey, so it cannot occlude a
                // cap either: leaving it in `emit` suppressed the cap under a hidden
                // independent layer and left a hole (`18 §1`).
                if (hidden.Contains(pair.Key)) continue;
                var band = StoreyBand(cell.Z);
                if (!authoredByBand.TryGetValue(band, out var list)) authoredByBand[band] = list = new List<StationCellKey>();
                list.Add(pair.Key);
            }
            var byBand = new SortedDictionary<int, List<StationCellKey>>();
            foreach (var pair in authoredByBand) {
                var authored = pair.Value;
                authored.Sort((a, b) => a.X != b.X ? a.X.CompareTo(b.X) : a.Y != b.Y ? a.Y.CompareTo(b.Y) : a.Z.CompareTo(b.Z));
                var list = new List<StationCellKey>(authored.Count + 8);
                for (int i = 0; i < authored.Count; i++) {
                    var key = authored[i];
                    list.Add(key);
                    // The filling a block carries up to a run's truss is meshed with it, in
                    // the block's own storey: it is that block's top surface.
                    var fill = new StationCellKey(key.X, key.Y, key.Z + 1);
                    if (fills.Contains(fill)) list.Add(fill);
                }
                byBand[pair.Key] = list;
                emitByBand[pair.Key] = new HashSet<StationCellKey>(list);
            }
            foreach (var pair in byBand) {
                var band = pair.Key;
                var keys = pair.Value;
                var byChunk = GroupByChunk(keys);
                foreach (var chunk in byChunk) {
                    var chunkCells = chunk.Value;
                    var storeyCells = new List<StationCellKey>(chunkCells.Count);
                    var ceilingCells = new List<StationCellKey>();
                    var plateCells = new List<StationCellKey>();
                    foreach (var key in chunkCells) {
                        if (suspended.Contains(key)) ceilingCells.Add(key);
                        else storeyCells.Add(key);
                        if (floating.Contains(key)) plateCells.Add(key);
                    }
                    var plates = new List<StationCellKey>(plateCells.Count);
                    foreach (var key in plateCells) {
                        plates.Add(key);
                        if (!cells.TryGetValue(key, out var cell)) continue;
                        var fill = new StationCellKey(cell.X, cell.Y, cell.Z + 1);
                        if (fills.Contains(fill)) plates.Add(fill);
                    }
                    MeshChunk(chunk.Key.x, chunk.Key.y, band, storeyCells, StationSurfaceRole.Cell);
                    if (ceilingCells.Count > 0 && !input.OmitSuspendedCeilings)
                        MeshChunk(chunk.Key.x, chunk.Key.y, band, ceilingCells, StationSurfaceRole.Ceiling);
                    if (plates.Count > 0 && input.BuildPlates)
                        MeshChunk(chunk.Key.x, chunk.Key.y, band, plates, StationSurfaceRole.Plate);
                }
            }
        }

        void MeshGround() {
            var gfField = input.GroundFaceField;
            bool hasGf = gfField != null && gfField.HasAny;
            if (groundKeys.Count == 0 && clippedGroundFillers.Count == 0 && !hasGf) return;
            var band = GroundDisplayBand();
            var ordered = new List<StationCellKey>(groundKeys.Count + 8);
            groundEmitSet = new HashSet<StationCellKey>(groundKeys);
            foreach (var key in groundKeys) {
                ordered.Add(key);
                var fill = new StationCellKey(key.X, key.Y, key.Z + 1);
                if (fills.Contains(fill)) {
                    ordered.Add(fill);
                    groundEmitSet.Add(fill);
                }
            }
            ordered.Sort((a, b) => a.X != b.X ? a.X.CompareTo(b.X) : a.Y != b.Y ? a.Y.CompareTo(b.Y) : a.Z.CompareTo(b.Z));
            var byChunk = GroupByChunk(ordered);
            Dictionary<(int x, int y), List<StationMeshCell>> fillersByChunk = null;
            if (clippedGroundFillers.Count > 0) {
                fillersByChunk = new Dictionary<(int x, int y), List<StationMeshCell>>();
                foreach (var filler in clippedGroundFillers.Values) {
                    var ck = (FloorDiv(filler.X, StationCellMesher.ChunkSize) * StationCellMesher.ChunkSize,
                              FloorDiv(filler.Y, StationCellMesher.ChunkSize) * StationCellMesher.ChunkSize);
                    if (!fillersByChunk.TryGetValue(ck, out var fl)) fillersByChunk[ck] = fl = new List<StationMeshCell>();
                    fl.Add(filler);
                    if (!byChunk.ContainsKey(ck)) byChunk[ck] = new List<StationCellKey>(0);
                }
            }
            if (hasGf) {
                if (gfField.Bottom != null) {
                    foreach (var ck in gfField.Bottom.TilesByChunk.Keys) {
                        if (!byChunk.ContainsKey(ck)) byChunk[ck] = new List<StationCellKey>(0);
                    }
                }
                if (gfField.Top != null) {
                    foreach (var ck in gfField.Top.TilesByChunk.Keys) {
                        if (!byChunk.ContainsKey(ck)) byChunk[ck] = new List<StationCellKey>(0);
                    }
                }
            }
            foreach (var chunk in byChunk) {
                var builder = new ChunkBuilder(this, chunk.Key.x, chunk.Key.y, band, StationSurfaceRole.Ground);
                foreach (var key in chunk.Value) {
                    result.CellsVisited++;
                    builder.Cell(key);
                }
                if (fillersByChunk != null && fillersByChunk.TryGetValue(chunk.Key, out var fl)) {
                    for (int i = 0; i < fl.Count; i++) {
                        result.CellsVisited++;
                        builder.PlanFillerCell(fl[i]);
                    }
                }
                if (hasGf) builder.EmitGroundFaceTiles(chunk.Key.x, chunk.Key.y);
                builder.Flush();
            }
        }

        SortedDictionary<(int x, int y), List<StationCellKey>> GroupByChunk(IEnumerable<StationCellKey> keys) {
            var byChunk = new SortedDictionary<(int, int), List<StationCellKey>>();
            foreach (var key in keys) {
                var cx = FloorDiv(key.X, StationCellMesher.ChunkSize) * StationCellMesher.ChunkSize;
                var cy = FloorDiv(key.Y, StationCellMesher.ChunkSize) * StationCellMesher.ChunkSize;
                if (!byChunk.TryGetValue((cx, cy), out var list)) byChunk[(cx, cy)] = list = new List<StationCellKey>();
                list.Add(key);
            }
            return byChunk;
        }

        internal static int FloorDiv(int value, int divisor) => value >= 0 ? value / divisor : (value - divisor + 1) / divisor;

        void MeshChunk(int cx, int cy, int band, List<StationCellKey> visits, StationSurfaceRole role) {
            if (visits.Count == 0) return;
            var chunk = new ChunkBuilder(this, cx, cy, band, role);
            foreach (var key in visits) {
                result.CellsVisited++;
                chunk.Cell(key);
            }
            chunk.Flush();
        }

        /* --------------------------------------------------------------- helpers */

        int FinishIndex(string id) {
            if (string.IsNullOrEmpty(id)) id = input.DefaultFinish;
            if (finishIndex.TryGetValue(id, out var index)) return index;
            index = finishIds.Count;
            finishIds.Add(id);
            finishIndex[id] = index;
            return index;
        }

        public string FinishId(int index) => index >= 0 && index < finishIds.Count ? finishIds[index] : input.DefaultFinish;
        bool IMeshCellSource.UsesContinuousUv(string finishId) => input.UsesContinuousUv?.Invoke(finishId) == true;

        public int FaceRecord(int x, int y, int z, StationFace face, int finishIdx, StationSurfaceRole role, bool slope,
            int gfAxis = 0, int gfX = 0, int gfY = 0) {
            var key = new FaceRecordKey(x, y, z, face, finishIdx, role, slope, gfAxis, gfX, gfY);
            if (faceRecordIndex.TryGetValue(key, out var index)) return index;
            index = result.Faces.Count;
            result.Faces.Add(new StationCellFaceRecord(x, y, z, face, FinishId(finishIdx), role, slope, gfAxis, gfX, gfY));
            faceRecordIndex[key] = index;
            return index;
        }

        public int GroundZ => input.GroundZ;
        public StationGroundFaceField GroundFaceField => input.GroundFaceField;
        public int ResolveGroundFaceFinishIndex(StationGroundFaceTile tile) {
            if (tile == null) return FinishIndex(input.DefaultFinish);
            if (input.GroundFaceFinishes != null &&
                input.GroundFaceFinishes.TryGetValue(tile.Key, out var rec) &&
                !string.IsNullOrEmpty(rec.Finish)) {
                return FinishIndex(rec.Finish);
            }
            var legacyKey = new StationCellKey((int)Math.Floor(tile.Cx), (int)Math.Floor(tile.Cy), input.GroundZ);
            if (cells.TryGetValue(legacyKey, out var legacyCell)) {
                string legacyFin = tile.IsTop ? legacyCell.Finish.Top : legacyCell.Finish.Bottom;
                if (!string.IsNullOrEmpty(legacyFin)) return FinishIndex(legacyFin);
            }
            return FinishIndex(StationGroundFaces.DefaultFinishFor(tile.Face));
        }

        public StationCellFaceRecord GetFaceRecord(int index) =>
            index >= 0 && index < result.Faces.Count ? result.Faces[index] : default;

        public StationCellShape ShapeAt(StationCellKey key) => cells.TryGetValue(key, out var cell) ? cell.Shape : StationCellShape.Full;
        public StationCellInset InsetAt(StationCellKey key) => insets.TryGetValue(key, out var inset) ? inset : StationCellInset.Full;
        public StationSlopeCut CutAt(StationCellKey key) => slope.TryGetValue(key, out var cut) ? cut : null;
        public bool IsMasonryRoof(StationCellKey key) =>
            !groundKeys.Contains(key) && cells.TryGetValue(key, out var cell) &&
            StationCellSurfacePolicy.IsMasonryRoof(cell, StoreyBand(key.Z), BandHeight(StoreyBand(key.Z)), input.GroundZ, lookup);
        public bool IsWallCell(StationCellKey key) {
            if (!cells.TryGetValue(key, out var c)) return false;
            if ((c.Flags & StationMeshCellFlags.Wall) != 0) return true;
            // 隐藏墙壁: a full-height vertical slice is a wall however it was built (street pass excluded).
            int b = StoreyBand(key.Z);
            return !groundKeys.Contains(key) &&
                StationWallRules.IsFullStoreyColumn(cells, key.X, key.Y, b, BandHeight(b));
        }
        public bool IsHidden(StationCellKey key) => hidden.Contains(key);
        public bool IsFilled(StationCellKey key) => fills.Contains(key);
        public bool HasSlope(StationCellKey key) => slope.ContainsKey(key);
        public bool IsSuspended(StationCellKey key) => suspended.Contains(key);

        public bool IsBandSolid(StationCellKey key, int band) {
            if (input.IsolateBandOcclusion) return emitByBand.TryGetValue(band, out var e) && e.Contains(key);
            return !groundKeys.Contains(key) && cells.ContainsKey(key);
        }

        public bool IsPassSolid(StationCellKey key, int band, StationSurfaceRole passRole) {
            if (passRole == StationSurfaceRole.Ground) return cells.ContainsKey(key) || clippedGroundFillers.ContainsKey(key);
            if (passRole == StationSurfaceRole.Plate) return !groundKeys.Contains(key) && floating.Contains(key);
            return IsBandSolid(key, band);
        }

        public bool IsEmitted(StationCellKey key, int band, StationSurfaceRole passRole) {
            if (passRole == StationSurfaceRole.Ground) return (groundEmitSet != null && groundEmitSet.Contains(key)) || clippedGroundFillers.ContainsKey(key);
            return emitByBand.TryGetValue(band, out var e) && e.Contains(key);
        }

        public bool TryGetMeshCell(StationCellKey key, out StationMeshCell cell) => cells.TryGetValue(key, out cell);
        public MeshPlanIndex ActivePlanIndex(StationSurfaceRole passRole) =>
            passRole == StationSurfaceRole.Ground ? groundPlanIndex : stationPlanIndex;
        public int DefaultFinishIndex() => FinishIndex(input.DefaultFinish);

        public void NoteCellDrawn() => result.CellsDrawn++;

        public void EmitGroup(StationCellMeshGroup group) {
            result.Groups.Add(group);
            result.Triangles += group.TriangleCount;
        }

        public bool StreamDirect => false;
        public void EmitStreamedGroup(StationCellMeshGroup group, StationCellMeshBuffers buffers) => EmitGroup(group);

        /// <summary>The finishes a cell's faces wear, with the defaults resolved.</summary>
        public void FinishIndexes(StationCellKey key, StationSlopeCut cut, out int top, out int bottom,
            out int e, out int w, out int n, out int s, out bool filled) {
            filled = fills.Contains(key);
            StationFinishSet fin = cells.TryGetValue(key, out var ownCell) ? ownCell.Finish : default;
            if (!fin.Any && filled) {
                var below = new StationCellKey(key.X, key.Y, key.Z - 1);
                if (cells.TryGetValue(below, out var belowCell)) fin = belowCell.Finish;
            }
            var truss = filled && cut != null && cut.HasHalf;
            var soffit = truss ? FinishIndex(input.RampSoffitFinish) : -1;
            top = (truss ? soffit : -1) >= 0 ? soffit
                : FinishIndex(fin.Top ?? (cut?.Finish ?? input.DefaultFinish));
            bottom = (truss ? soffit : -1) >= 0 ? soffit : FinishIndex(fin.Bottom ?? input.DefaultFinish);
            e = truss ? soffit : FinishIndex(fin.E ?? input.DefaultFinish);
            w = truss ? soffit : FinishIndex(fin.W ?? input.DefaultFinish);
            n = truss ? soffit : FinishIndex(fin.N ?? input.DefaultFinish);
            s = truss ? soffit : FinishIndex(fin.S ?? input.DefaultFinish);
        }

        /* ----------------------------------------------------------- the mesher */

        /// <summary>One chunk  storey  role mesh, with one builder per finish part.</summary>
        internal sealed class ChunkBuilder {
            readonly IMeshCellSource session;
            readonly int cx, cy, band;
            readonly StationSurfaceRole role;
            readonly bool hasNonOccluding;
            readonly MeshPlanIndex plans;
            readonly Func<int, int, int, bool> isSolidFn;
            readonly List<MeshPlanEntry> planQueryScratch = new List<MeshPlanEntry>(16);
            readonly List<PlanPoint[]> clipTopScratch = new List<PlanPoint[]>(8);
            readonly List<PlanPoint[]> clipBottomScratch = new List<PlanPoint[]>(8);
            readonly List<PlanPoint[]> sideOccScratch = new List<PlanPoint[]>(12);
            // A finish can be split across roles (a wall finish on a wall, the same finish
            // on a floor), so one builder per finish **and role**. The key is a packed
            // (role, finish) long rather than a ValueTuple: it keeps this hot dictionary
            // on a primitive key with no new AOT generic instantiation.
            readonly Dictionary<long, VecBuilder> builders = new Dictionary<long, VecBuilder>();
            readonly List<long> builderOrder = new List<long>();
            /// <summary>First cell a face was minted for each finish: the unsplit group's level anchor.</summary>
            readonly Dictionary<int, StationCellKey> anchors = new Dictionary<int, StationCellKey>();

            public ChunkBuilder(IMeshCellSource session, int cx, int cy, int band, StationSurfaceRole role) {
                this.session = session;
                this.cx = cx; this.cy = cy; this.band = band;
                this.role = role;
                hasNonOccluding = role != StationSurfaceRole.Ceiling;
                plans = session.ActivePlanIndex(role);
                isSolidFn = IsSolid;
            }

            static long BuilderKey(StationSurfaceRole builtRole, int finishIndex, bool streetCap = false) =>
                ((long)(int)builtRole << 32) | ((streetCap ? 1L : 0L) << 40) | (uint)finishIndex;

            VecBuilder Builder(StationSurfaceRole builtRole, int finishIndex, bool streetCap = false) {
                var entry = BuilderKey(builtRole, finishIndex, streetCap);
                if (!builders.TryGetValue(entry, out var builder)) {
                    builders[entry] = builder = session.RentBuilder();
                    builderOrder.Add(entry);
                }
                return builder;
            }

            int Face(int x, int y, int z, StationFace face, int finishIndex, StationSurfaceRole faceRole, bool slope = false,
                int gfAxis = 0, int gfX = 0, int gfY = 0) {
                // The old unsplit group's level span came from its **first** face. The role
                // splits reuse that cell, so a wall or ceiling part of a chunk draws on
                // exactly the storey the whole chunk used to draw on.
                if (!anchors.ContainsKey(finishIndex)) anchors[finishIndex] = new StationCellKey(x, y, z);
                return session.FaceRecord(x, y, z, face, finishIndex, faceRole, slope, gfAxis, gfX, gfY);
            }

            StationSurfaceRole SurfaceRole(int x, int y, int z, int finishIndex, bool slope, bool top) {
                if (role != StationSurfaceRole.Cell) return role;
                var key = new StationCellKey(x, y, z);
                if (top && !slope && session.IsMasonryRoof(key)) return StationSurfaceRole.Roof;
                if (IsWallFinish(session.FinishId(finishIndex))) return StationSurfaceRole.Wall;
                if (session.IsWallCell(key)) return StationSurfaceRole.Wall;
                return StationSurfaceRole.Cell;
            }

            static bool IsWallFinish(string id) =>
                !string.IsNullOrEmpty(id) && id.StartsWith("wall.", StringComparison.Ordinal);

            bool IsSolid(int x, int y, int z) {
                var key = new StationCellKey(x, y, z);
                if (!session.IsPassSolid(key, band, role)) return false;
                if (session.IsHidden(key)) return false;
                if (session.IsFilled(key)) return false;
                if (hasNonOccluding && session.IsSuspended(key)) return false;
                return true;
            }

            bool Draws(int x, int y, int z) {
                var key = new StationCellKey(x, y, z);
                if (!session.IsPassSolid(key, band, role) && !session.IsFilled(key)) return false;
                if (hasNonOccluding && session.IsSuspended(key)) return false;
                return true;
            }

            StationSlopeCut CutAt(int x, int y, int z) => session.CutAt(new StationCellKey(x, y, z));

            public void PlanFillerCell(in StationMeshCell filler) {
                if (!filler.HasPlan) return;
                EmitPlanCell(filler, usePlanAxis: false);
            }

            List<PlanPoint[]> ShapePolysAt(int px, int py, int pz, double[] cellPlan, double[][] cellPatches, StationCellShape shape) {
                var outPolys = new List<PlanPoint[]>(2);
                if (cellPatches != null) {
                    for (int i = 0; i < cellPatches.Length; i++) {
                        if (cellPatches[i] != null && cellPatches[i].Length >= 6) {
                            var poly = StationBlockPlans.AbsolutePolygon(px, py, cellPatches[i]);
                            if (poly.Length >= 3) outPolys.Add(poly);
                        }
                    }
                    return outPolys;
                }
                var k = new StationCellKey(px, py, pz);
                if (cellPlan == null && shape.IsFull) {
                    var inset = session.InsetAt(k);
                    if (!inset.IsFull) {
                        outPolys.Add(new[] {
                            new PlanPoint(px + inset.X0, py + inset.Y0),
                            new PlanPoint(px + inset.X1, py + inset.Y0),
                            new PlanPoint(px + inset.X1, py + inset.Y1),
                            new PlanPoint(px + inset.X0, py + inset.Y1),
                        });
                        return outPolys;
                    }
                }
                var basePlan = cellPlan ?? StationBlockPlans.UnitSquare;
                if (!shape.IsFull && !(shape.IsTriangle && shape.Triangle != StationTriangleKind.Plan)) {
                    var fps = StationCellPlans.ShapeFootprints(basePlan, shape);
                    for (int i = 0; i < fps.Length; i++) {
                        var poly = StationBlockPlans.AbsolutePolygon(px, py, fps[i]);
                        if (poly.Length >= 3) outPolys.Add(poly);
                    }
                    return outPolys;
                }
                var single = StationBlockPlans.AbsolutePolygon(px, py, basePlan);
                if (single.Length >= 3) outPolys.Add(single);
                return outPolys;
            }

            bool VerticalOccludes(int nx, int ny, int nz, bool isOver) {
                var nk = new StationCellKey(nx, ny, nz);
                if (isOver) {
                    bool present = role == StationSurfaceRole.Plate
                        ? (session.IsBandSolid(nk, band) || session.IsFilled(nk))
                        : (Draws(nx, ny, nz) && session.IsEmitted(nk, band, role));
                    if (!present) return false;
                } else if (!Draws(nx, ny, nz)) {
                    return false;
                }
                if (hasNonOccluding && session.IsSuspended(nk)) return false;
                var s = session.ShapeAt(nk);
                if (s.IsTriangle && s.Triangle != StationTriangleKind.Plan) {
                    return isOver ? s.Triangle == StationTriangleKind.Upper : s.Triangle == StationTriangleKind.Lower;
                }
                return true;
            }

            List<PlanPoint[]> GatherPolysInBox(double x0, double y0, double x1, double y1, int nz, int mode, StationCellKey? selfKey, List<PlanPoint[]> outPolys) {
                // mode: 0 = side, 1 = top, 2 = bottom
                outPolys.Clear();
                if (plans != null) {
                    plans.EntriesInBox(x0, y0, x1, y1, nz, planQueryScratch);
                    for (int i = 0; i < planQueryScratch.Count; i++) {
                        var e = planQueryScratch[i];
                        if (mode == 0) {
                            if (!e.Cell.DefaultFinish && (!IsSolid(e.Cell.X, e.Cell.Y, nz) || session.HasSlope(e.Key))) continue;
                            var s = e.Cell.DefaultFinish ? StationCellShape.Full : session.ShapeAt(e.Key);
                            if (s.IsTriangle && s.Triangle != StationTriangleKind.Plan) continue;
                            if (!e.Cell.DefaultFinish && !s.Equals(e.Cell.Shape)) {
                                var overridden = ShapePolysAt(e.Cell.X, e.Cell.Y, nz, e.Cell.Plan, e.Cell.Patches, s);
                                for (int p = 0; p < overridden.Count; p++) outPolys.Add(overridden[p]);
                            } else {
                                for (int p = 0; p < e.Polys.Length; p++) outPolys.Add(e.Polys[p]);
                            }
                        } else {
                            if (!e.Cell.DefaultFinish && !VerticalOccludes(e.Cell.X, e.Cell.Y, nz, mode == 1)) continue;
                            if (!e.Cell.DefaultFinish) {
                                var s = session.ShapeAt(e.Key);
                                if (!s.Equals(e.Cell.Shape)) {
                                    var overridden = ShapePolysAt(e.Cell.X, e.Cell.Y, nz, e.Cell.Plan, e.Cell.Patches, s);
                                    for (int p = 0; p < overridden.Count; p++) outPolys.Add(overridden[p]);
                                    continue;
                                }
                            }
                            for (int p = 0; p < e.Polys.Length; p++) outPolys.Add(e.Polys[p]);
                        }
                    }
                }
                int bx0 = (int)Math.Floor(x0 - 0.05), bx1 = (int)Math.Floor(x1 + 0.05);
                int by0 = (int)Math.Floor(y0 - 0.05), by1 = (int)Math.Floor(y1 + 0.05);
                for (int bx = bx0; bx <= bx1; bx++) {
                    for (int by = by0; by <= by1; by++) {
                        var bk = new StationCellKey(bx, by, nz);
                        if (mode == 0) {
                            if (selfKey.HasValue && bk == selfKey.Value) continue;
                            if (!IsSolid(bx, by, nz) || session.HasSlope(bk)) continue;
                            if (plans != null && plans.HasPlanAt(bk)) continue;
                            var s = session.ShapeAt(bk);
                            if (s.IsTriangle && s.Triangle != StationTriangleKind.Plan) continue;
                            var polys = ShapePolysAt(bx, by, nz, null, null, s);
                            for (int p = 0; p < polys.Count; p++) outPolys.Add(polys[p]);
                        } else {
                            if (!VerticalOccludes(bx, by, nz, mode == 1)) continue;
                            if (plans != null && plans.HasPlanAt(bk)) continue;
                            var s = session.ShapeAt(bk);
                            var polys = ShapePolysAt(bx, by, nz, null, null, s);
                            for (int p = 0; p < polys.Count; p++) outPolys.Add(polys[p]);
                        }
                    }
                }
                return outPolys;
            }

            bool SolidAtWorld(double wx, double wy, int wz) {
                int bx = (int)Math.Floor(wx), by = (int)Math.Floor(wy);
                if (plans != null && plans.ContainsSolidPointInBucket(bx, by, wz, wx, wy, isSolidFn)) {
                    return true;
                }
                if (!IsSolid(bx, by, wz)) return false;
                if (plans != null && plans.HasPlanAt(new StationCellKey(bx, by, wz))) return false;
                return true;
            }

            double PlanTopAo(double cxm, double cym, int z, double cos, double sin) {
                int occl = 0;
                for (int dz = 1; dz <= 2; dz++) {
                    for (int dy = -1; dy <= 1; dy++) {
                        for (int dx = -1; dx <= 1; dx++) {
                            if (dx == 0 && dy == 0) continue;
                            if (SolidAtWorld(cxm + dx * cos - dy * sin, cym + dx * sin + dy * cos, z + dz)) occl++;
                        }
                    }
                }
                return Math.Max(0.45, 1.0 - 0.06 * occl);
            }

            double PlanWallAo(double mx, double my, int z, double nx, double ny) {
                int occl = 0;
                double ox = mx + nx * 0.5, oy = my + ny * 0.5;
                double tx = -ny, ty = nx;
                for (int dz = -1; dz <= 1; dz++) {
                    for (int t = -1; t <= 1; t++) {
                        if (t == 0 && dz == 0) continue;
                        if (SolidAtWorld(ox + tx * t, oy + ty * t, z + dz)) occl++;
                    }
                }
                return Math.Max(0.4, 1.0 - 0.09 * occl);
            }

            void EmitPlanCell(in StationMeshCell tile, bool usePlanAxis) {
                int x = tile.X, y = tile.Y, z = tile.Z;
                var k = tile.Key;
                var p = tile.Plan;
                if (p == null || p.Length < 8) return;
                session.NoteCellDrawn();

                int topI, bottomI, eI, wI, nI, sI;
                if (tile.DefaultFinish) {
                    int defIdx = session.DefaultFinishIndex();
                    topI = bottomI = eI = wI = nI = sI = defIdx;
                } else {
                    session.FinishIndexes(k, null, out topI, out bottomI, out eI, out wI, out nI, out sI, out _);
                }

                double angle = Math.Atan2(p[3] - p[1], p[2] - p[0]);
                double cos = Math.Cos(angle), sin = Math.Sin(angle);
                var ownShape = tile.DefaultFinish ? StationCellShape.Full : tile.Shape;
                var selfPolys = ShapePolysAt(x, y, z, p, tile.Patches, ownShape);
                if (selfPolys.Count == 0) return;

                double x0 = double.PositiveInfinity, y0 = double.PositiveInfinity;
                double x1 = double.NegativeInfinity, y1 = double.NegativeInfinity;
                double sx = 0, sy = 0;
                int sCount = 0;
                for (int pi = 0; pi < selfPolys.Count; pi++) {
                    var poly = selfPolys[pi];
                    StationBlockPlans.PolygonBounds(poly, out double px0, out double py0, out double px1, out double py1);
                    if (px0 < x0) x0 = px0;
                    if (py0 < y0) y0 = py0;
                    if (px1 > x1) x1 = px1;
                    if (py1 > y1) y1 = py1;
                    for (int vi = 0; vi < poly.Length; vi++) {
                        sx += poly[vi].X;
                        sy += poly[vi].Y;
                        sCount++;
                    }
                }
                double centerX = sCount > 0 ? sx / sCount : x + 0.5;
                double centerY = sCount > 0 ? sy / sCount : y + 0.5;
                var tileCopy = tile;

                bool SameFootprintVertical(int nz, bool isOver) {
                    if (!VerticalOccludes(x, y, nz, isOver)) return false;
                    var nk = new StationCellKey(x, y, nz);
                    if (plans != null && plans.TryGetPlan(nk, out var other) && !other.DefaultFinish) {
                        var os = session.ShapeAt(nk);
                        if (os.IsTriangle && os.Triangle != StationTriangleKind.Plan) {
                            return isOver ? os.Triangle == StationTriangleKind.Upper : os.Triangle == StationTriangleKind.Lower;
                        }
                        if (!os.Equals(ownShape)) return false;
                        return StationCellPlans.SameCellFootprint(x, y, p, tileCopy.Patches, other.X, other.Y, other.Plan, other.Patches);
                    }
                    if (usePlanAxis) return false;
                    var os0 = session.ShapeAt(nk);
                    return os0.IsFull && ownShape.IsFull && session.InsetAt(nk).IsFull && session.InsetAt(k).IsFull;
                }

                bool clipTopAll = SameFootprintVertical(z + 1, isOver: true);
                var clipTop = clipTopAll ? null : GatherPolysInBox(x0, y0, x1, y1, z + 1, 1, null, clipTopScratch);
                bool clipBottomAll = SameFootprintVertical(z - 1, isOver: false);
                var clipBottom = clipBottomAll ? null : GatherPolysInBox(x0, y0, x1, y1, z - 1, 2, null, clipBottomScratch);
                var gfField = !usePlanAxis && role == StationSurfaceRole.Ground && z == session.GroundZ ? session.GroundFaceField : null;
                if (gfField != null) {
                    if (!clipTopAll && gfField.Top != null) {
                        var gfTopTiles = gfField.Top.TilesInBox(x0, y0, x1, y1);
                        if (gfTopTiles.Count > 0) {
                            clipTop ??= clipTopScratch;
                            for (int ti = 0; ti < gfTopTiles.Count; ti++) {
                                var tp = gfTopTiles[ti].Polys;
                                for (int pi = 0; pi < tp.Length; pi++) clipTop.Add(tp[pi]);
                            }
                        }
                    }
                    if (!clipBottomAll && gfField.Bottom != null) {
                        var gfBotTiles = gfField.Bottom.TilesInBox(x0, y0, x1, y1);
                        if (gfBotTiles.Count > 0) {
                            clipBottom ??= clipBottomScratch;
                            for (int ti = 0; ti < gfBotTiles.Count; ti++) {
                                var tp = gfBotTiles[ti].Polys;
                                for (int pi = 0; pi < tp.Length; pi++) clipBottom.Add(tp[pi]);
                            }
                        }
                    }
                }

                bool isWedgeCell = ownShape.IsTriangle && ownShape.Triangle != StationTriangleKind.Plan;
                var planCut = !isWedgeCell && !tile.DefaultFinish && !tile.HasPatches ? CutAt(x, y, z) : null;

                // Fast interior check: for an unpatched full oriented quad, if all 4 same-axis
                // grid neighbors share exact opposite edges, all 4 side walls are 100% occluded
                // and we skip side gathering + UncoveredEdgeIntervals completely.
                bool allSidesOccluded = false;
                if (usePlanAxis && !isWedgeCell && planCut == null && tile.Patches == null &&
                    ownShape.IsFull && tile.Axis != 0 && selfPolys.Count == 1 && selfPolys[0].Length == 4 && plans != null) {
                    var quad = selfPolys[0];
                    allSidesOccluded = true;
                    for (int e = 0; e < 4; e++) {
                        int du = e == 1 ? 1 : e == 3 ? -1 : 0;
                        int dv = e == 2 ? 1 : e == 0 ? -1 : 0;
                        StationBlockAxis.AxisStep(x, y, z, tile.Axis, du, dv, out int nx, out int ny);
                        var nk = new StationCellKey(nx, ny, z);
                        if (!IsSolid(nx, ny, z) || session.HasSlope(nk) ||
                            !plans.TryGetPlan(nk, out var nc) || nc.DefaultFinish ||
                            nc.Patches != null || !nc.Shape.IsFull || nc.Axis != tile.Axis ||
                            nc.Plan == null || nc.Plan.Length < 8) {
                            allSidesOccluded = false;
                            break;
                        }
                        var vA = quad[e];
                        var vB = quad[(e + 1) & 3];
                        int oe = (e + 2) & 3;
                        int oeNext = (oe + 1) & 3;
                        double oAx = nx + nc.Plan[oe * 2], oAy = ny + nc.Plan[oe * 2 + 1];
                        double oBx = nx + nc.Plan[oeNext * 2], oBy = ny + nc.Plan[oeNext * 2 + 1];
                        if (Math.Abs(oAx - vB.X) > 1e-5 || Math.Abs(oAy - vB.Y) > 1e-5 ||
                            Math.Abs(oBx - vA.X) > 1e-5 || Math.Abs(oBy - vA.Y) > 1e-5) {
                            allSidesOccluded = false;
                            break;
                        }
                    }
                }

                var sideOccluders = allSidesOccluded
                    ? null
                    : GatherPolysInBox(x0, y0, x1, y1, z, 0, usePlanAxis ? (StationCellKey?)null : k, sideOccScratch);

                double? cachedTopAo = null;

                void EmitTri(StationFace face, PlanVertex a, PlanVertex b, PlanVertex c, PlanVertex normal, PlanStep step) {
                    int finishIdx = face switch {
                        StationFace.Top => topI,
                        StationFace.Bottom => bottomI,
                        StationFace.E => eI,
                        StationFace.W => wI,
                        StationFace.N => nI,
                        _ => sI,
                    };
                    bool isSlopeTri = isWedgeCell && Math.Abs(normal.Z) > 0.2 && Math.Abs(normal.Z) < 0.95;
                    bool isTopCap = face == StationFace.Top && !isSlopeTri;
                    bool streetCap = isTopCap && role == StationSurfaceRole.Cell && session.IsSplitGroundCap(x, y, z, band);
                    var faceRole = streetCap ? StationSurfaceRole.Cell : SurfaceRole(x, y, z, finishIdx, isSlopeTri, isTopCap);
                    var batch = Builder(faceRole, finishIdx, streetCap);

                    bool horizontal = Math.Abs(normal.Z) >= 0.5;
                    double tx = horizontal ? cos : -normal.Y;
                    double ty = horizontal ? sin : normal.X;
                    if (usePlanAxis) {
                        var axes = batch.FinishAxes ?? (batch.FinishAxes = new List<float>(batch.Uvs.Count + 6));
                        while (axes.Count < batch.Uvs.Count) axes.Add(0f);
                        float ftx = (float)tx, fty = (float)ty;
                        axes.Add(ftx); axes.Add(fty);
                        axes.Add(ftx); axes.Add(fty);
                        axes.Add(ftx); axes.Add(fty);
                    }

                    void PlanUvFor(PlanVertex v, out double u, out double w) {
                        if (!usePlanAxis) {
                            if (horizontal) { u = v.X - x; w = v.Y - y; }
                            else {
                                double horiz = Math.Abs(normal.X) >= Math.Abs(normal.Y) ? v.Y - y : v.X - x;
                                u = horiz; w = v.Z - z;
                            }
                            return;
                        }
                        if (tileCopy.PlanUv == null || tileCopy.PlanUv.Length < 2) {
                            u = v.X * tx + v.Y * ty;
                            w = horizontal ? v.Y * cos - v.X * sin : v.Z;
                            return;
                        }
                        double pi = tileCopy.PlanUv[0], pj = tileCopy.PlanUv[1];
                        double du = v.X - x - p[0], dv = v.Y - y - p[1];
                        double along = pi + du * cos + dv * sin;
                        double across = pj + dv * cos - du * sin;
                        if (horizontal) { u = along; w = across; }
                        else {
                            u = along * (tx * cos + ty * sin) + across * (ty * cos - tx * sin);
                            w = v.Z;
                        }
                    }

                    PlanUvFor(a, out double u0, out double v0);
                    PlanUvFor(b, out double u1, out double v1);
                    PlanUvFor(c, out double u2, out double v2);

                    float ao;
                    if (face == StationFace.Top || normal.Z > 0.5) {
                        cachedTopAo ??= PlanTopAo(centerX, centerY, z, cos, sin);
                        ao = (float)cachedTopAo.Value;
                    } else if (face == StationFace.Bottom && normal.Z < -0.9) {
                        ao = 0.6f;
                    } else {
                        double mx = (a.X + b.X + c.X) / 3.0;
                        double my = (a.Y + b.Y + c.Y) / 3.0;
                        double nLen = Math.Sqrt(normal.X * normal.X + normal.Y * normal.Y);
                        if (nLen < 1e-12) nLen = 1.0;
                        ao = (float)PlanWallAo(mx, my, z, normal.X / nLen, normal.Y / nLen);
                    }

                    var pickFace = isSlopeTri ? StationCellRules.TriangleSlopeFace(ownShape.Triangle, ownShape.Side) : face;
                    int faceIdx = Face(x, y, z, pickFace, finishIdx, faceRole, isSlopeTri);
                    PushTri(batch, a.X, a.Y, a.Z, b.X, b.Y, b.Z, c.X, c.Y, c.Z,
                        normal.X, normal.Y, normal.Z, ao, u0, v0, u1, v1, u2, v2, faceIdx);
                }

                if (isWedgeCell) {
                    int axisDeg = tile.Axis;
                    bool SameWedgeAt(int du, int dv) {
                        StationBlockAxis.AxisStep(x, y, z, axisDeg, du, dv, out int nx, out int ny);
                        var nk = new StationCellKey(nx, ny, z);
                        if (!IsSolid(nx, ny, z)) return false;
                        var ns = session.ShapeAt(nk);
                        int otherAxis = plans != null && plans.TryGetPlan(nk, out var oc) ? oc.Axis : 0;
                        return ns.Kind == StationShapeKind.Triangle && ns.Triangle == ownShape.Triangle &&
                               ns.Side == ownShape.Side && otherAxis == axisDeg;
                    }
                    bool alongX = ownShape.Side == StationWallSide.N || ownShape.Side == StationWallSide.S;
                    bool hideEnd0 = alongX ? SameWedgeAt(-1, 0) : SameWedgeAt(0, -1);
                    bool hideEnd1 = alongX ? SameWedgeAt(1, 0) : SameWedgeAt(0, 1);
                    StationPlanFaces.EmitWedgeFaces(x, y, z, p, ownShape.Triangle, ownShape.Side, EmitTri, null,
                        new PlanWedgeOptions {
                            ClipBaseAll = ownShape.Triangle == StationTriangleKind.Upper ? clipBottomAll : clipTopAll,
                            ClipBase = ownShape.Triangle == StationTriangleKind.Upper ? clipBottom : clipTop,
                            SideOccluders = sideOccluders,
                            HideEnd0 = hideEnd0,
                            HideEnd1 = hideEnd1,
                        });
                    return;
                }

                if (planCut != null) {
                    int axisDeg = tile.Axis;
                    var unitSquare = new[] {
                        new Pt(0, 0), new Pt(1, 0), new Pt(1, 1), new Pt(0, 1),
                    };
                    var localNeighbours = new List<StationSlopeCut>(4);
                    for (int ni = 0; ni < CardinalOffsets.Length; ni++) {
                        var (dx, dy) = CardinalOffsets[ni];
                        StationBlockAxis.AxisStep(x, y, z, axisDeg, dx, dy, out int nx, out int ny);
                        if (!IsSolid(nx, ny, z)) continue;
                        var nb = CutAt(nx, ny, z);
                        if (nb == null) continue;
                        var patches = new List<StationRampPatch>();
                        foreach (var patch in nb.PatchList) {
                            var shift = patch.Axis == 'x' ? dx : dy;
                            var lo = patch.Lo - (patch.Hi - patch.Lo) * shift;
                            var hi = patch.Hi - (patch.Hi - patch.Lo) * shift;
                            patches.Add(new StationRampPatch(patch.Axis, lo, hi,
                                patch.X0 + dx, patch.X1 + dx, patch.Y0 + dy, patch.Y1 + dy, patch.HasBase, patch.Base));
                        }
                        localNeighbours.Add(new StationSlopeCut {
                            Axis = nb.Axis, Lo = nb.Lo, Hi = nb.Hi,
                            HasBase = nb.HasBase, Base = nb.Base,
                            HasHalf = nb.HasHalf, Half = nb.Half,
                            Finish = nb.Finish, NoFill = nb.NoFill, OwnBody = nb.OwnBody,
                            Patches = patches.ToArray(),
                        });
                    }
                    var regions = RampSurfaceRegions(unitSquare, planCut, localNeighbours);
                    void MapPt(double u, double v, out double wx, out double wy) {
                        double w00 = (1.0 - u) * (1.0 - v), w10 = u * (1.0 - v), w11 = u * v, w01 = (1.0 - u) * v;
                        wx = x + w00 * p[0] + w10 * p[2] + w11 * p[4] + w01 * p[6];
                        wy = y + w00 * p[1] + w10 * p[3] + w11 * p[5] + w01 * p[7];
                    }
                    StationFace FaceForLocalNormal(double lnx, double lny) =>
                        Math.Abs(lnx) >= Math.Abs(lny)
                            ? (lnx >= 0 ? StationFace.E : StationFace.W)
                            : (lny >= 0 ? StationFace.N : StationFace.S);
                    for (int ri = 0; ri < regions.Count; ri++) {
                        var poly = regions[ri].Polygon;
                        var height = regions[ri].Height;
                        double sumX = 0, sumY = 0;
                        for (int vi = 0; vi < poly.Count; vi++) { sumX += poly[vi].X; sumY += poly[vi].Y; }
                        double cxm = sumX / poly.Count, cym = sumY / poly.Count;
                        double hMid = height(cxm, cym);
                        if (hMid <= 1e-9) continue;
                        MapPt(cxm, cym, out double wcx, out double wcy);
                        double gx = height(cxm + 1e-5, cym) - height(cxm - 1e-5, cym);
                        double gy = height(cxm, cym + 1e-5) - height(cxm, cym - 1e-5);
                        double wgx = gx * cos - gy * sin;
                        double wgy = gx * sin + gy * cos;
                        double norm = Math.Sqrt(wgx * wgx + wgy * wgy + 2e-5 * 2e-5);
                        var topNormal = new PlanVertex(-wgx / norm, -wgy / norm, 2e-5 / norm);
                        for (int vi = 0; vi < poly.Count; vi++) {
                            var pa = poly[vi];
                            var pb = poly[(vi + 1) % poly.Count];
                            double ha = height(pa.X, pa.Y), hb = height(pb.X, pb.Y);
                            MapPt(pa.X, pa.Y, out double wax, out double way);
                            MapPt(pb.X, pb.Y, out double wbx, out double wby);
                            if (!clipTopAll || hMid < 1.0 - 1e-9) {
                                EmitTri(StationFace.Top, new PlanVertex(wcx, wcy, z + hMid), new PlanVertex(wax, way, z + ha), new PlanVertex(wbx, wby, z + hb), topNormal, new PlanStep(0, 0, 1));
                            }
                            if (!clipBottomAll) {
                                EmitTri(StationFace.Bottom, new PlanVertex(wcx, wcy, z), new PlanVertex(wbx, wby, z), new PlanVertex(wax, way, z), new PlanVertex(0, 0, -1), new PlanStep(0, 0, -1));
                            }
                            double edx = pb.X - pa.X, edy = pb.Y - pa.Y;
                            double elen = Math.Sqrt(edx * edx + edy * edy);
                            if (elen < 1e-9) continue;
                            double lnx = edy / elen, lny = -edx / elen;
                            double mx = (pa.X + pb.X) * 0.5, my = (pa.Y + pb.Y) * 0.5;
                            bool onEdge = mx < 1e-8 || mx > 1.0 - 1e-8 || my < 1e-8 || my > 1.0 - 1e-8;
                            double outsideH = 0;
                            if (onEdge) {
                                int sdx = (int)Math.Round(lnx), sdy = (int)Math.Round(lny);
                                StationBlockAxis.AxisStep(x, y, z, axisDeg, sdx, sdy, out int nx, out int ny);
                                if (IsSolid(nx, ny, z)) {
                                    var other = CutAt(nx, ny, z);
                                    outsideH = other != null ? RampSurfaceHeight(other, mx - sdx, my - sdy) : 1.0;
                                }
                            } else {
                                outsideH = RampSurfaceHeight(planCut, mx + lnx * 1e-7, my + lny * 1e-7);
                            }
                            if (height(mx, my) <= outsideH + 1e-8) continue;
                            double wnx = lnx * cos - lny * sin;
                            double wny = lnx * sin + lny * cos;
                            var sideFace = FaceForLocalNormal(lnx, lny);
                            var step = new PlanStep((int)Math.Round(wnx), (int)Math.Round(wny), 0);
                            double loA = Math.Min(ha, outsideH), loB = Math.Min(hb, outsideH);
                            if (ha > loA + 1e-8 || hb > loB + 1e-8) {
                                EmitTri(sideFace, new PlanVertex(wax, way, z + loA), new PlanVertex(wbx, wby, z + loB), new PlanVertex(wbx, wby, z + hb), new PlanVertex(wnx, wny, 0), step);
                                EmitTri(sideFace, new PlanVertex(wax, way, z + loA), new PlanVertex(wbx, wby, z + hb), new PlanVertex(wax, way, z + ha), new PlanVertex(wnx, wny, 0), step);
                            }
                        }
                    }
                    return;
                }

                if (allSidesOccluded &&
                    (clipTopAll || clipTop == null || clipTop.Count == 0) &&
                    (clipBottomAll || clipBottom == null || clipBottom.Count == 0)) {
                    var quad = selfPolys[0];
                    if (!clipTopAll) {
                        var topN = new PlanVertex(0, 0, 1);
                        var topS = new PlanStep(0, 0, 1);
                        var p0 = new PlanVertex(quad[0].X, quad[0].Y, z + 1);
                        var p1 = new PlanVertex(quad[1].X, quad[1].Y, z + 1);
                        var p2 = new PlanVertex(quad[2].X, quad[2].Y, z + 1);
                        var p3 = new PlanVertex(quad[3].X, quad[3].Y, z + 1);
                        EmitTri(StationFace.Top, p0, p1, p2, topN, topS);
                        EmitTri(StationFace.Top, p0, p2, p3, topN, topS);
                    }
                    if (!clipBottomAll) {
                        var botN = new PlanVertex(0, 0, -1);
                        var botS = new PlanStep(0, 0, -1);
                        var p0 = new PlanVertex(quad[0].X, quad[0].Y, z);
                        var p1 = new PlanVertex(quad[1].X, quad[1].Y, z);
                        var p2 = new PlanVertex(quad[2].X, quad[2].Y, z);
                        var p3 = new PlanVertex(quad[3].X, quad[3].Y, z);
                        EmitTri(StationFace.Bottom, p0, p2, p1, botN, botS);
                        EmitTri(StationFace.Bottom, p0, p3, p2, botN, botS);
                    }
                    return;
                }

                StationPlanFaces.EmitFacesCore(x, y, z, p, tile.Patches, ownShape, EmitTri, null, null,
                    new PlanFaceOptions {
                        ClipTopAll = clipTopAll,
                        ClipTop = clipTop,
                        ClipBottomAll = clipBottomAll,
                        ClipBottom = clipBottom,
                        SideOccluders = sideOccluders,
                        SkipSides = allSidesOccluded,
                    });
            }

            public void EmitGroundFaceTiles(int chunkX, int chunkY) {
                var gfField = session.GroundFaceField;
                if (gfField == null || !gfField.HasAny) return;
                int gz = session.GroundZ;
                void EmitLayer(StationGroundFaceLayer layer) {
                    if (layer == null || !layer.TilesByChunk.TryGetValue((chunkX, chunkY), out var tiles) || tiles.Count == 0) return;
                    bool isTop = string.Equals(layer.Face, StationFinishFace.Top, StringComparison.Ordinal);
                    var face = isTop ? StationFace.Top : StationFace.Bottom;
                    int nz = gz + (isTop ? 1 : -1);
                    double faceZ = isTop ? gz + 1.0 : gz;
                    double normalZ = isTop ? 1.0 : -1.0;
                    var occScratch = isTop ? clipTopScratch : clipBottomScratch;
                    for (int ti = 0; ti < tiles.Count; ti++) {
                        var t = tiles[ti];
                        var occ = GatherPolysInBox(t.X0, t.Y0, t.X1, t.Y1, nz, isTop ? 1 : 2, null, occScratch);
                        IReadOnlyList<PlanPoint[]> visiblePolys = occ.Count > 0
                            ? (IReadOnlyList<PlanPoint[]>)StationBlockPlans.SubtractPolygons(t.Polys, occ)
                            : t.Polys;
                        if (visiblePolys.Count == 0) continue;
                        var p = t.Plan;
                        double angle = Math.Atan2(p[3] - p[1], p[2] - p[0]);
                        double cos = Math.Cos(angle), sin = Math.Sin(angle);
                        float ftx = (float)cos, fty = (float)sin;
                        int finishIdx = session.ResolveGroundFaceFinishIndex(t);
                        var batch = Builder(StationSurfaceRole.Ground, finishIdx);
                        float ao = isTop ? (float)PlanTopAo(t.Cx, t.Cy, gz, cos, sin) : 0.6f;
                        int cellX = (int)Math.Floor(t.Cx);
                        int cellY = (int)Math.Floor(t.Cy);
                        int faceIdx = Face(cellX, cellY, gz, face, finishIdx, StationSurfaceRole.Ground, false, t.Axis, t.X, t.Y);
                        void UvAt(double vx, double vy, out double u, out double v) {
                            if (t.PlanUv == null || t.PlanUv.Length < 2) {
                                u = vx * cos + vy * sin;
                                v = vy * cos - vx * sin;
                                return;
                            }
                            double du = vx - t.X - p[0], dv = vy - t.Y - p[1];
                            u = t.PlanUv[0] + du * cos + dv * sin;
                            v = t.PlanUv[1] + dv * cos - du * sin;
                        }
                        for (int pi = 0; pi < visiblePolys.Count; pi++) {
                            var poly = visiblePolys[pi];
                            if (poly == null || poly.Length < 3) continue;
                            double p0x = poly[0].X, p0y = poly[0].Y;
                            UvAt(p0x, p0y, out double u0, out double v0);
                            for (int i = 1; i + 1 < poly.Length; i++) {
                                double p1x = poly[i].X, p1y = poly[i].Y;
                                double p2x = poly[i + 1].X, p2y = poly[i + 1].Y;
                                UvAt(p1x, p1y, out double u1, out double v1);
                                UvAt(p2x, p2y, out double u2, out double v2);
                                var axes = batch.FinishAxes ?? (batch.FinishAxes = new List<float>(batch.Uvs.Count + 6));
                                while (axes.Count < batch.Uvs.Count) axes.Add(0f);
                                axes.Add(ftx); axes.Add(fty);
                                axes.Add(ftx); axes.Add(fty);
                                axes.Add(ftx); axes.Add(fty);
                                if (isTop) {
                                    PushTri(batch, p0x, p0y, faceZ, p1x, p1y, faceZ, p2x, p2y, faceZ,
                                        0, 0, normalZ, ao, u0, v0, u1, v1, u2, v2, faceIdx);
                                } else {
                                    PushTri(batch, p0x, p0y, faceZ, p2x, p2y, faceZ, p1x, p1y, faceZ,
                                        0, 0, normalZ, ao, u0, v0, u2, v2, u1, v1, faceIdx);
                                }
                            }
                        }
                    }
                }
                EmitLayer(gfField.Bottom);
                EmitLayer(gfField.Top);
            }

            public void Cell(StationCellKey key) {
                var x = key.X; var y = key.Y; var z = key.Z;
                if (!Draws(x, y, z)) return;
                if (session.IsHidden(key)) return;
                if (!session.IsEmitted(key, band, role)) return;
                if (session.TryGetMeshCell(key, out var meshTile) && meshTile.HasPlan) {
                    EmitPlanCell(meshTile, usePlanAxis: !meshTile.DefaultFinish);
                    return;
                }
                var cut = CutAt(x, y, z);
                var filled = session.IsFilled(key);
                var ownShape = session.ShapeAt(key);
                var gfField = role == StationSurfaceRole.Ground && z == session.GroundZ ? session.GroundFaceField : null;
                bool hasGroundFaceClip = gfField != null && ownShape.IsFull && session.InsetAt(key).IsFull &&
                    (gfField.Bottom?.HasTileNear(x, y) == true || gfField.Top?.HasTileNear(x, y) == true);
                if (cut == null && !filled &&
                    !(ownShape.IsTriangle && ownShape.Triangle != StationTriangleKind.Plan) &&
                    (hasGroundFaceClip || (plans != null &&
                        (plans.HasPlanNear(x, y, z) || plans.HasPlanNear(x, y, z + 1) || plans.HasPlanNear(x, y, z - 1))))) {
                    var inset = session.InsetAt(key);
                    double[] planQuad = inset.IsFull
                        ? StationBlockPlans.UnitSquare
                        : new[] { inset.X0, inset.Y0, inset.X1, inset.Y0, inset.X1, inset.Y1, inset.X0, inset.Y1 };
                    var synth = new StationMeshCell {
                        X = x, Y = y, Z = z, Solid = true, Shape = ownShape,
                        Plan = planQuad,
                    };
                    EmitPlanCell(synth, usePlanAxis: false);
                    return;
                }
                var above = new StationCellKey(x, y, z + 1);
                bool up;
                if (hasNonOccluding && session.IsSuspended(above)) up = true;
                else if (role == StationSurfaceRole.Plate) up = !(session.IsBandSolid(above, band) || session.IsFilled(above));
                else up = !(Draws(x, y, z + 1) && session.IsEmitted(above, band, role));
                var down = !Draws(x, y, z - 1);
                // A wedge's slope leaves the square above/below it half open: only a
                // wedge whose flat base faces the cell covers it ( below,  above).
                static bool ShapeCoversVertical(StationCellShape coverShape, StationCellShape baseShape, bool isOver) {
                    if (coverShape.IsFull) return true;
                    if (coverShape.Kind == StationShapeKind.Cuts) return false;
                    if (coverShape.Kind == StationShapeKind.Corner) return baseShape.Kind == StationShapeKind.Corner && baseShape.Side == coverShape.Side;
                    if (coverShape.Kind == StationShapeKind.Half) return baseShape.Kind == StationShapeKind.Half && baseShape.Side == coverShape.Side;
                    if (coverShape.Kind == StationShapeKind.CenterCorner) return baseShape.Kind == StationShapeKind.CenterCorner;
                    if (coverShape.Kind == StationShapeKind.CenterHalf) {
                        return baseShape.Kind == StationShapeKind.CenterCorner ||
                               (baseShape.Kind == StationShapeKind.CenterHalf && baseShape.IsCenterHalfY == coverShape.IsCenterHalfY);
                    }
                    bool samePlan = coverShape.Triangle == StationTriangleKind.Plan && baseShape.IsTriangle &&
                                    baseShape.Triangle == StationTriangleKind.Plan && coverShape.Side == baseShape.Side;
                    return (isOver ? coverShape.Triangle == StationTriangleKind.Upper : coverShape.Triangle == StationTriangleKind.Lower) || samePlan;
                }
                if (!up && !ShapeCoversVertical(session.ShapeAt(above), ownShape, true)) up = true;
                if (!down && !ShapeCoversVertical(session.ShapeAt(new StationCellKey(x, y, z - 1)), ownShape, false)) down = true;
                var e = SideOpen(x, y, z, x + 1, y, StationFace.W);
                var w = SideOpen(x, y, z, x - 1, y, StationFace.E);
                var n = SideOpen(x, y, z, x, y + 1, StationFace.S);
                var s = SideOpen(x, y, z, x, y - 1, StationFace.N);
                if (ownShape.Kind == StationShapeKind.CenterHalf) {
                    if (ownShape.IsCenterHalfY) { e = true; w = true; }
                    else { n = true; s = true; }
                } else if (ownShape.Kind == StationShapeKind.CenterCorner) {
                    e = true; w = true; n = true; s = true;
                }
                if (!up && !down && !e && !w && !n && !s && cut == null) return;
                resultCell(key, x, y, z, cut, filled, shape: ownShape, up, down, e, w, n, s);
            }

            void resultCell(StationCellKey key, int x, int y, int z, StationSlopeCut cut, bool filled, StationCellShape shape,
                bool up, bool down, bool e, bool w, bool n, bool s) {
                session.NoteCellDrawn();
                session.FinishIndexes(key, cut, out var topI, out var bottomI, out var eI, out var wI, out var nI, out var sI, out _);
                var truss = filled && cut != null && cut.HasHalf;
                if (shape.IsTriangle) {
                    // A ridge-locked run joins end to end with no face between its wedges.
                    bool SameAt(int nx, int ny) {
                        var other = session.ShapeAt(new StationCellKey(nx, ny, z));
                        return other.Kind == StationShapeKind.Triangle && other.Triangle == shape.Triangle && other.Side == shape.Side;
                    }
                    if (shape.Triangle != StationTriangleKind.Plan && (shape.Side == StationWallSide.E || shape.Side == StationWallSide.W)) {
                        if (SameAt(x, y + 1)) n = false;
                        if (SameAt(x, y - 1)) s = false;
                    } else if (shape.Triangle != StationTriangleKind.Plan) {
                        if (SameAt(x + 1, y)) e = false;
                        if (SameAt(x - 1, y)) w = false;
                    }
                    PushWedge(x, y, z, e, w, n, s, up, down, shape.Triangle, shape.Side, topI, bottomI, eI, wI, nI, sI);
                    return;
                }
                // The cross-sections this cell draws. A compound cut is the union of
                // whole quarter-rows; drawing both rows' profiles is exact because the
                // shared edge lies inside the piece.
                var sections = session.Sections;
                sections.Clear();
                var trussAxis = cut?.Axis ?? 'x';
                if (truss) sections.Add(BuildTrussProfile(trussAxis, cut.Half));
                else if (shape.Kind == StationShapeKind.Corner) {
                    var east = shape.Side == StationWallSide.E || shape.Side == StationWallSide.S;
                    var north = shape.Side == StationWallSide.N || shape.Side == StationWallSide.E;
                    sections.Add(BuildProfile(e, w, n, s,
                        new StationCellInset(east ? 0.5 : 0, east ? 1 : 0.5, north ? 0.5 : 0, north ? 1 : 0.5)));
                } else if (shape.Kind == StationShapeKind.CenterHalf) {
                    var inset = shape.IsCenterHalfY
                        ? new StationCellInset(0.25, 0.75, 0, 1)
                        : new StationCellInset(0, 1, 0.25, 0.75);
                    sections.Add(BuildProfile(e, w, n, s, inset));
                } else if (shape.Kind == StationShapeKind.CenterCorner) {
                    sections.Add(BuildProfile(e, w, n, s, new StationCellInset(0.25, 0.75, 0.25, 0.75)));
                } else if (shape.IsHalfWall) {
                    sections.Add(BuildThinProfile(shape.Side, e, w, n, s));
                } else if (shape.Kind == StationShapeKind.Cuts) {
                    foreach (var rect in StationCellRules.CutRectangles(shape.Mask)) {
                        sections.Add(BuildProfile(e, w, n, s, new StationCellInset(rect.X0, rect.X1, rect.Y0, rect.Y1)));
                    }
                } else {
                    sections.Add(BuildProfile(e, w, n, s, session.InsetAt(key)));
                }

                var nearSlope = cut != null || CutAt(x + 1, y, z) != null || CutAt(x - 1, y, z) != null ||
                                CutAt(x, y + 1, z) != null || CutAt(x, y - 1, z) != null;
                List<StationSlopeCut> neighbours = null;
                if (nearSlope) {
                    neighbours = new List<StationSlopeCut>(4);
                    for (int ni = 0; ni < CardinalOffsets.Length; ni++) {
                        var (dx, dy) = CardinalOffsets[ni];
                        if (!IsSolid(x + dx, y + dy, z)) continue;
                        var neighbour = CutAt(x + dx, y + dy, z);
                        var nFacing = dx > 0 ? StationFace.W : dx < 0 ? StationFace.E : dy > 0 ? StationFace.S : StationFace.N;
                        if (neighbour == null || !CoversSide(x + dx, y + dy, z, nFacing, session.InsetAt(key), shape, true)) continue;
                        var patches = new List<StationRampPatch>();
                        foreach (var patch in neighbour.PatchList) {
                            var shift = patch.Axis == 'x' ? dx : dy;
                            var lo = patch.Lo - (patch.Hi - patch.Lo) * shift;
                            var hi = patch.Hi - (patch.Hi - patch.Lo) * shift;
                            patches.Add(new StationRampPatch(patch.Axis, lo, hi,
                                patch.X0 + dx, patch.X1 + dx, patch.Y0 + dy, patch.Y1 + dy, patch.HasBase, patch.Base));
                        }
                        var copy = new StationSlopeCut {
                            Axis = neighbour.Axis, Lo = neighbour.Lo, Hi = neighbour.Hi,
                            HasBase = neighbour.HasBase, Base = neighbour.Base,
                            HasHalf = neighbour.HasHalf, Half = neighbour.Half,
                            Finish = neighbour.Finish, NoFill = neighbour.NoFill, OwnBody = neighbour.OwnBody,
                            Patches = patches.ToArray(),
                        };
                        neighbours.Add(copy);
                    }
                }
                if (cut != null || (neighbours != null && neighbours.Count > 0)) {
                    var topAo = up ? (float)TopAoAt(x, y, z) : 0f;
                    var surface = cut ?? new StationSlopeCut { Axis = 'x', Lo = 1, Hi = 1, Patches = Array.Empty<StationRampPatch>() };
                    foreach (var built in sections) {
                        var edges = built.Edges;
                        var outline = built.Outline;
                        var regions = RampSurfaceRegions(outline, surface, neighbours);
                        foreach (var region in regions) {
                            var polygon = region.Polygon;
                            var height = region.Height;
                            double sumX = 0, sumY = 0;
                            foreach (var point in polygon) { sumX += point.X; sumY += point.Y; }
                            var cxm = sumX / polygon.Count;
                            var cym = sumY / polygon.Count;
                            if (height(cxm, cym) <= 1e-9) continue;
                            var gx = height(cxm + 1e-5, cym) - height(cxm - 1e-5, cym);
                            var gy = height(cxm, cym + 1e-5) - height(cxm, cym - 1e-5);
                            var norm = Math.Sqrt(gx * gx + gy * gy + 2e-5 * 2e-5);
                            double nmx = -gx / norm, nmy = -gy / norm, nmz = 2e-5 / norm;
                            var topFace = -1;
                            var bottomFace = -1;
                            var topRole = SurfaceRole(x, y, z, topI, false, false);
                            var bottomRole = SurfaceRole(x, y, z, bottomI, false, false);
                            var topBuilder = Builder(topRole, topI);
                            var bottomBuilder = Builder(bottomRole, bottomI);
                            for (var i = 0; i < polygon.Count; i++) {
                                var p = polygon[i];
                                var q = polygon[(i + 1) % polygon.Count];
                                var hp = height(p.X, p.Y);
                                var hq = height(q.X, q.Y);
                                // A cut exposes its cap even if the uncut cell above is solid.
                                if (up || height(cxm, cym) < 1 - 1e-9) {
                                    if (topFace < 0) topFace = Face(x, y, z, StationFace.Top, topI, topRole);
                                    PushTri(topBuilder, x + cxm, y + cym, z + height(cxm, cym),
                                        x + p.X, y + p.Y, z + hp, x + q.X, y + q.Y, z + hq,
                                        nmx, nmy, nmz, topAo,
                                        cxm, cym, p.X, p.Y, q.X, q.Y, topFace);
                                }
                                if (down) {
                                    if (bottomFace < 0) bottomFace = Face(x, y, z, StationFace.Bottom, bottomI, bottomRole);
                                    PushTri(bottomBuilder, x + cxm, y + cym, z,
                                        x + q.X, y + q.Y, z, x + p.X, y + p.Y, z,
                                        0d, 0d, -1d, 0.6f,
                                        cxm, cym, q.X, q.Y, p.X, p.Y, bottomFace);
                                }
                                var dx = q.X - p.X;
                                var dy = q.Y - p.Y;
                                var len = Math.Sqrt(dx * dx + dy * dy);
                                if (len < 1e-9) continue;
                                var nx = dy / len;
                                var ny = -dx / len;
                                var mx = (p.X + q.X) / 2;
                                var my = (p.Y + q.Y) / 2;
                                var cellBoundary = mx < 1e-8 || mx > 1 - 1e-8 || my < 1e-8 || my > 1 - 1e-8;
                                ProfileEdge profileEdge = null;
                                foreach (var candidate in edges) {
                                    var ex = candidate.To.X - candidate.From.X;
                                    var ey = candidate.To.Y - candidate.From.Y;
                                    if (Math.Abs(ex * (my - candidate.From.Y) - ey * (mx - candidate.From.X)) < 1e-8 &&
                                        mx >= Math.Min(candidate.From.X, candidate.To.X) - 1e-8 &&
                                        mx <= Math.Max(candidate.From.X, candidate.To.X) + 1e-8 &&
                                        my >= Math.Min(candidate.From.Y, candidate.To.Y) - 1e-8 &&
                                        my <= Math.Max(candidate.From.Y, candidate.To.Y) + 1e-8) { profileEdge = candidate; break; }
                                }
                                var external = profileEdge != null;
                                if (external && !profileEdge.Exposed) continue;
                                double OtherHeight(double px, double py) {
                                    if (!external) return RampSurfaceHeight(surface, px, py);
                                    if (!cellBoundary) return 0;
                                    var ddx = (int)Math.Round(nx);
                                    var ddy = (int)Math.Round(ny);
                                    if (!IsSolid(x + ddx, y + ddy, z)) return 0;
                                    var oFacing = ddx > 0 ? StationFace.W : ddx < 0 ? StationFace.E : ddy > 0 ? StationFace.S : StationFace.N;
                                    if (!CoversSide(x + ddx, y + ddy, z, oFacing, session.InsetAt(key), shape, true)) return 0;
                                    var other = CutAt(x + ddx, y + ddy, z);
                                    return other != null ? RampSurfaceHeight(other, px - ddx, py - ddy) : 1;
                                }
                                var outside = OtherHeight(mx + nx * 1e-7, my + ny * 1e-7);
                                if (height(mx, my) <= outside + 1e-8) continue;
                                var lp = OtherHeight(p.X + nx * 1e-7 + dx * 1e-7, p.Y + ny * 1e-7 + dy * 1e-7);
                                var lq = OtherHeight(q.X + nx * 1e-7 - dx * 1e-7, q.Y + ny * 1e-7 - dy * 1e-7);
                                var sideIndex = StationFaces.SideOf((float)nx, (float)ny) switch {
                                    StationWallSide.N => nI,
                                    StationWallSide.E => eI,
                                    StationWallSide.S => sI,
                                    _ => wI,
                                };
                                var sideRole = SurfaceRole(x, y, z, sideIndex, false, false);
                                var sideFace = Face(x, y, z, StationFaces.FaceOfSide(StationFaces.SideOf((float)nx, (float)ny)), sideIndex, sideRole);
                                PushQuad(Builder(sideRole, sideIndex),
                                    x + p.X, y + p.Y, z + Math.Min(hp, lp),
                                    x + q.X, y + q.Y, z + Math.Min(hq, lq),
                                    x + q.X, y + q.Y, z + hq,
                                    x + p.X, y + p.Y, z + hp,
                                    nx, ny, 0, 0.8f, 0f, 0f, (float)len, (float)Math.Max(hp, hq), sideFace);
                            }
                        }
                    }
                    return;
                }

                // Ordinary uncut cells: the original profile and face-culling path.
                for (int si = 0; si < sections.Count; si++) {
                    var built = sections[si];
                    var edges = built.Edges;
                    var shapePoints = built.Outline;
                    for (var i = 0; i < edges.Length; i++) {
                        var edge = edges[i];
                        if (!edge.Exposed) continue;
                        var p = shapePoints[i];
                        var q = shapePoints[(i + 1) % shapePoints.Length];
                        var side = StationFaces.SideOf((float)edge.Nx, (float)edge.Ny);
                        var finish = side switch { StationWallSide.N => nI, StationWallSide.E => eI, StationWallSide.S => sI, _ => wI };
                        var face = StationFaces.FaceOfSide(side);
                        var ao = WallAo(x, y, z, edge.Nx, edge.Ny);
                        var sideRole = SurfaceRole(x, y, z, finish, false, false);
                        PushQuad(Builder(sideRole, finish), x + p.X, y + p.Y, z, x + q.X, y + q.Y, z,
                            x + q.X, y + q.Y, z + 1, x + p.X, y + p.Y, z + 1,
                            edge.Nx, edge.Ny, 0, (float)ao, 0f, 0f, (float)Math.Sqrt((q.X - p.X) * (q.X - p.X) + (q.Y - p.Y) * (q.Y - p.Y)), 1f,
                            Face(x, y, z, face, finish, sideRole));
                    }
                    if (!up && !down) continue;
                    var centroid = built.Centroid;
                    var topAo = up ? (float)TopAoAt(x, y, z) : 0f;
                    // A pick record describes a **drawn** surface: only mint it when the
                    // first triangle of that face is actually pushed (an occluded cap
                    // must not appear in `Faces`).
                    var topFace = -1;
                    var bottomFace = -1;
                    StationSurfaceRole topRole = default;
                    StationSurfaceRole bottomRole = default;
                    VecBuilder topBuilder = null;
                    VecBuilder bottomBuilder = null;
                    if (up) {
                        bool streetCap = role == StationSurfaceRole.Cell && session.IsSplitGroundCap(x, y, z, band);
                        topRole = streetCap ? StationSurfaceRole.Cell : SurfaceRole(x, y, z, topI, false, true);
                        topBuilder = Builder(topRole, topI, streetCap);
                    }
                    if (down) {
                        bottomRole = SurfaceRole(x, y, z, bottomI, false, false);
                        bottomBuilder = Builder(bottomRole, bottomI);
                    }
                    for (var i = 0; i < shapePoints.Length; i++) {
                        var p = shapePoints[i];
                        var q = shapePoints[(i + 1) % shapePoints.Length];
                        if (up) {
                            if (topFace < 0) topFace = Face(x, y, z, StationFace.Top, topI, topRole);
                            PushTri(topBuilder, x + centroid.X, y + centroid.Y, z + 1,
                                x + p.X, y + p.Y, z + 1, x + q.X, y + q.Y, z + 1,
                                0d, 0d, 1d, topAo,
                                centroid.X, centroid.Y, p.X, p.Y, q.X, q.Y, topFace);
                        }
                        if (down) {
                            if (bottomFace < 0) bottomFace = Face(x, y, z, StationFace.Bottom, bottomI, bottomRole);
                            PushTri(bottomBuilder, x + centroid.X, y + centroid.Y, z,
                                x + q.X, y + q.Y, z, x + p.X, y + p.Y, z,
                                0d, 0d, -1d, 0.6f,
                                centroid.X, centroid.Y, q.X, q.Y, p.X, p.Y, bottomFace);
                        }
                    }
                }
            }

            /* ------------------------------------------------------  wedge */

            void PushWedge(int x, int y, int z, bool e, bool w, bool n, bool s, bool up, bool down,
                StationTriangleKind kind, StationWallSide side, int topI, int bottomI, int eI, int wI, int nI, int sI) {
                var frame = TriFrame(side);
                var upper = kind == StationTriangleKind.Upper;
                (double, double, double) At(double u, double v, double h) =>
                    (x + frame.Ox + frame.Ux * u + frame.Vx * v, y + frame.Oy + frame.Uy * u + frame.Vy * v, z + h);

                int FinishOf(double nx, double ny, double nz) {
                    var ax = Math.Abs(nx);
                    var ay = Math.Abs(ny);
                    var az = Math.Abs(nz);
                    if (az >= ax && az >= ay) return nz >= 0 ? topI : bottomI;
                    return StationFaces.SideOf((float)nx, (float)ny) switch {
                        StationWallSide.N => nI,
                        StationWallSide.E => eI,
                        StationWallSide.S => sI,
                        _ => wI,
                    };
                }

                void Face3((double x, double y, double z)[] points, double[] normal, float ao) {
                    var finish = FinishOf(normal[0], normal[1], normal[2]);
                    var face = StationFaces.OfNormal((float)normal[0], (float)normal[1], (float)normal[2]);
                    // A wedge's full-height face and triangular ends are wall sides; its
                    // flat base is a horizontal surface, and the 45 slope is the piece's own
                    // face (never a storey top).
                    var top = normal[2] > 0.3;
                    var faceRole = SurfaceRole(x, y, z, finish, false, top);
                    PushFace(Builder(faceRole, finish), points, normal, ao, Face(x, y, z, face, finish, faceRole));
                }

                var open = new Dictionary<StationWallSide, bool> {
                    { StationWallSide.N, n }, { StationWallSide.E, e }, { StationWallSide.S, s }, { StationWallSide.W, w },
                };
                if (kind == StationTriangleKind.Plan) {
                    var (cx, cy) = StationCellRules.PlanTriangleCorner(side);
                    (double, double, double) a = (x + cx, y + cy, z), b = (x + 1 - cx, y + cy, z), c = (x + cx, y + 1 - cy, z);
                    (double, double, double) d = (x + cx, y + cy, z + 1), g = (x + 1 - cx, y + cy, z + 1), f = (x + cx, y + 1 - cy, z + 1);
                    var nx = 2d * cx - 1;
                    var ny = 2d * cy - 1;
                    if (up) Face3(new[] { d, g, f }, new[] { 0d, 0d, 1d }, (float)TopAoAt(x, y, z));
                    if (down) Face3(new[] { a, b, c }, new[] { 0d, 0d, -1d }, 0.6f);
                    if (cx == 1 ? e : w) Face3(new[] { a, c, f, d }, new[] { nx, 0d, 0d }, (float)WallAo(x, y, z, nx, 0));
                    if (cy == 1 ? n : s) Face3(new[] { a, b, g, d }, new[] { 0d, ny, 0d }, (float)WallAo(x, y, z, 0, ny));

                    var diagonal = new[] { -nx / Math.Sqrt(2), -ny / Math.Sqrt(2), 0d };
                    var slot = StationCellRules.TriangleSlopeFace(kind, side);
                    var finish = slot == StationFace.E ? eI : wI;
                    var diagonalRole = SurfaceRole(x, y, z, finish, false, false);
                    PushFace(Builder(diagonalRole, finish), new[] { b, c, f, g }, diagonal,
                        (float)WallAo(x, y, z, -nx, -ny), Face(x, y, z, slot, finish, diagonalRole));
                    return;
                }
                // 1. The full-height face on the side the block hugs.
                if (open[side]) {
                    var normal = new[] { -frame.Ux, -frame.Uy, 0d };
                    Face3(new[] { At(0, 0, 0), At(0, 1, 0), At(0, 1, 1), At(0, 0, 1) }, normal,
                        (float)WallAo(x, y, z, normal[0], normal[1]));
                }
                // 2. The flat square: the piece's base in the X-Y plane.
                var baseShown = upper ? down : up;
                var baseHeight = upper ? 0d : 1d;
                if (baseShown) {
                    var normal = new[] { 0d, 0d, upper ? -1d : 1d };
                    var ao = upper ? 0.6f : (float)TopAoAt(x, y, z);
                    Face3(new[] { At(0, 0, baseHeight), At(1, 0, baseHeight), At(1, 1, baseHeight), At(0, 1, baseHeight) }, normal, ao);
                }
                // 3. The two triangular ends, one on each cell face across the ridge.
                var ends = frame.Vx == 1
                    ? new[] { (w, new[] { -1d, 0, 0 }), (e, new[] { 1d, 0, 0 }) }
                    : new[] { (s, new[] { 0d, -1d, 0 }), (n, new[] { 0d, 1d, 0 }) };
                foreach (var (shown, normal) in ends) {
                    if (!shown) continue;
                    var v = normal[0] + normal[1] > 0 ? 1d : 0d;
                    var ao = (float)WallAo(x, y, z, normal[0], normal[1]);
                    Face3(upper
                        ? new[] { At(0, v, 0), At(1, v, 0), At(0, v, 1) }
                        : new[] { At(0, v, 0), At(0, v, 1), At(1, v, 1) }, normal, ao);
                }
                // 4. The 45 slope itself: always drawn, and its own finish slot.
                var slopeAo = upper ? (float)TopAoAt(x, y, z) : (float)WallAo(x, y, z, frame.Ux, frame.Uy);
                var slopeFinish = upper ? topI : bottomI;
                var slopeRole = SurfaceRole(x, y, z, slopeFinish, true, false);
                PushFace(Builder(slopeRole, slopeFinish), upper
                        ? new[] { At(0, 0, 1), At(1, 0, 0), At(1, 1, 0), At(0, 1, 1) }
                        : new[] { At(0, 0, 0), At(1, 0, 1), At(1, 1, 1), At(0, 1, 0) },
                    WedgeSlopeNormal(kind, side), slopeAo,
                    Face(x, y, z, StationCellRules.TriangleSlopeFace(kind, side), slopeFinish, slopeRole, slope: true));
            }

            /* --------------------------------------------------- profile helpers */

            static readonly (int dx, int dy)[] CardinalOffsets = { (1, 0), (-1, 0), (0, 1), (0, -1) };

            public void Flush() {
                for (int i = 0; i < builderOrder.Count; i++) {
                    var entry = builderOrder[i];
                    var builder = builders[entry];
                    try {
                        if (builder.Triangles == 0) continue;
                        var finishIndex = (int)(entry & 0xffffffffL);
                        var finishId = session.FinishId(finishIndex);
                        var role = (StationSurfaceRole)(int)((entry >> 32) & 0xffL);
                        var streetCap = (entry & (1L << 40)) != 0;
                        var hasAnchor = anchors.TryGetValue(finishIndex, out var anchor);
                        if (builder.FinishAxes != null && builder.FinishAxes.Count > 0) {
                            while (builder.FinishAxes.Count < builder.Uvs.Count) builder.FinishAxes.Add(0f);
                        }
                        if (session.UsesContinuousUv(finishId)) builder.ProjectFinishUvs();
                        if (session.StreamDirect) {
                            var group = builder.BuildMetadataOnly(cx, cy, band, role, finishId, anchor, hasAnchor, session);
                            if (streetCap) group.LevelBands = new[] { band, session.GroundDisplayBand() };
                            var axes = builder.FinishAxes != null && builder.FinishAxes.Count > 0 ? builder.FinishAxes : null;
                            session.EmitStreamedGroup(group, new StationCellMeshBuffers(
                                builder.Positions, builder.Normals, builder.Colors, builder.Uvs, builder.Indices, axes));
                        } else {
                            var group = builder.Build(cx, cy, band, role, finishId, anchor, hasAnchor, session);
                            if (streetCap) group.LevelBands = new[] { band, session.GroundDisplayBand() };
                            session.EmitGroup(group);
                        }
                    } finally {
                        session.ReturnBuilder(builder);
                    }
                }
                builders.Clear();
                builderOrder.Clear();
            }

            Profile BuildProfile(bool e, bool w, bool n, bool s, StationCellInset inset) {
                var mask = (e ? 1 : 0) | (w ? 2 : 0) | (n ? 4 : 0) | (s ? 8 : 0);
                var blockProfiles = session.BlockProfiles;
                if (inset.IsFull && blockProfiles[mask] != null) return blockProfiles[mask];
                // Corner i is the start of side i: NW, SW, SE, NE.
                (double x, double y) Corner(int i) => (
                    i == 2 || i == 3 ? inset.X1 : inset.X0,
                    i == 0 || i == 3 ? inset.Y1 : inset.Y0);
                var open = new[] { w || inset.X0 > 0, s || inset.Y0 > 0, e || inset.X1 < 1, n || inset.Y1 < 1 };
                var edges = new ProfileEdge[4];
                for (var i = 0; i < 4; i++) {
                    var from = Corner(i);
                    var to = Corner((i + 1) % 4);
                    var dx = to.x - from.x;
                    var dy = to.y - from.y;
                    var m = Math.Sqrt(dx * dx + dy * dy);
                    if (m == 0) m = 1;
                    edges[i] = new ProfileEdge(from, to, dy / m, -dx / m, open[i]);
                }
                var profile = new Profile(edges);
                if (inset.IsFull) blockProfiles[mask] = profile;
                return profile;
            }

            Profile BuildTrussProfile(char axis, double half) {
                var lo = 0.5 - half;
                var hi = 0.5 + half;
                (double x, double y)[] corners = axis == 'x'
                    ? new[] { (0d, hi), (0d, lo), (1d, lo), (1d, hi) }
                    : new[] { (lo, 1d), (lo, 0d), (hi, 0d), (hi, 1d) };
                var edges = new ProfileEdge[4];
                for (var i = 0; i < 4; i++) {
                    var from = corners[i];
                    var to = corners[(i + 1) % 4];
                    var dx = to.x - from.x;
                    var dy = to.y - from.y;
                    var m = Math.Sqrt(dx * dx + dy * dy);
                    if (m == 0) m = 1;
                    edges[i] = new ProfileEdge(from, to, dy / m, -dx / m, true);
                }
                return new Profile(edges);
            }

            Profile BuildThinProfile(StationWallSide side, bool e, bool w, bool n, bool s) {
                var turns = SideTurns(side);
                var solid = new Dictionary<StationWallSide, bool> { { StationWallSide.N, n }, { StationWallSide.E, e }, { StationWallSide.S, s }, { StationWallSide.W, w } };
                var canon = BuildProfile(
                    solid[SideTurned(StationWallSide.E, turns)],
                    solid[SideTurned(StationWallSide.W, turns)],
                    true,
                    solid[side], StationCellInset.Full);
                var edges = new ProfileEdge[canon.Edges.Length];
                for (var i = 0; i < edges.Length; i++) {
                    var edge = canon.Edges[i];
                    var from = TurnPoint(edge.From.X, edge.From.Y * HalfWallT, turns);
                    var to = TurnPoint(edge.To.X, edge.To.Y * HalfWallT, turns);
                    var turned = TurnNormal(edge.Nx, edge.Ny * HalfWallT, turns);
                    var m = Math.Sqrt(turned.nx * turned.nx + turned.ny * turned.ny);
                    if (m == 0) m = 1;
                    edges[i] = new ProfileEdge(from, to, turned.nx / m, turned.ny / m, edge.Exposed);
                }
                return new Profile(edges);
            }

            /* ----------------------------------------------------- neighbour tests */

            bool CoversSide(int nx, int ny, int nz, StationFace facing, StationCellInset current, StationCellShape currentShape, bool ignoreSlope = false) {
                var neighbourKey = new StationCellKey(nx, ny, nz);
                var inset = session.InsetAt(neighbourKey);
                if (!inset.IsFull) {
                    if ((facing == StationFace.E && inset.X1 < 1) || (facing == StationFace.W && inset.X0 > 0) ||
                        (facing == StationFace.N && inset.Y1 < 1) || (facing == StationFace.S && inset.Y0 > 0)) return false;
                    if (facing == StationFace.E || facing == StationFace.W) {
                        if (inset.Y0 > current.Y0 || inset.Y1 < current.Y1) return false;
                    } else if (inset.X0 > current.X0 || inset.X1 < current.X1) return false;
                }
                if (!ignoreSlope && session.HasSlope(neighbourKey)) return false;
                var shape = session.ShapeAt(neighbourKey);
                if (shape.IsFull) return true;
                if (shape.IsTriangle) {
                    if (shape.Triangle != StationTriangleKind.Plan) return shape.Side == StationFaces.Side(facing);
                    var (cx, cy) = StationCellRules.PlanTriangleCorner(shape.Side);
                    return facing == (cx == 1 ? StationFace.E : StationFace.W) ||
                           facing == (cy == 1 ? StationFace.N : StationFace.S);
                }
                if (shape.Kind == StationShapeKind.Corner || shape.Kind == StationShapeKind.CenterCorner) return false;
                if (shape.Kind == StationShapeKind.Cuts) return false;
                if (shape.Kind == StationShapeKind.CenterHalf) {
                    var along = shape.IsCenterHalfY
                        ? (facing == StationFace.N || facing == StationFace.S)
                        : (facing == StationFace.E || facing == StationFace.W);
                    return along && currentShape.Kind == StationShapeKind.CenterHalf && currentShape.IsCenterHalfY == shape.IsCenterHalfY;
                }
                if (shape.Side == StationFaces.Side(facing)) return true;
                // A panel hugs `side`; a facing across the run is along its ridge.
                var ridge = shape.Side == StationWallSide.E || shape.Side == StationWallSide.W
                    ? facing == StationFace.N || facing == StationFace.S
                    : facing == StationFace.E || facing == StationFace.W;
                return ridge && currentShape.Kind == StationShapeKind.Half && currentShape.Side == shape.Side;
            }

            bool SideOpen(int x, int y, int z, int nx, int ny, StationFace facing) {
                if (!IsSolid(nx, ny, z)) return true;
                var currentKey = new StationCellKey(x, y, z);
                var current = session.InsetAt(currentKey);
                return !CoversSide(nx, ny, z, facing, current, session.ShapeAt(currentKey));
            }

            /* ---------------------------------------------------------------- AO */

            double WallAo(int x, int y, int z, double nx, double ny) {
                var occl = 0;
                var ax = nx != 0 ? x + (int)Math.Round(nx) : x;
                var ay = ny != 0 ? y + (int)Math.Round(ny) : y;
                var alongX = nx != 0 ? 0 : 1;
                var alongY = nx != 0 ? 0 : 0;
                for (var dz = -1; dz <= 1; dz++) {
                    for (var t = -1; t <= 1; t++) {
                        if (t == 0 && dz == 0) continue;
                        if (IsSolid(ax + alongX * t, ay + alongY * t, z + dz)) occl++;
                    }
                }
                return Math.Max(0.4, 1 - 0.09 * occl);
            }

            double TopAoAt(int x, int y, int z) {
                var occl = 0;
                for (var dz = 1; dz <= 2; dz++) {
                    for (var dy = -1; dy <= 1; dy++) {
                        for (var dx = -1; dx <= 1; dx++) {
                            if (dx == 0 && dy == 0) continue;
                            if (IsSolid(x + dx, y + dy, z + dz)) occl++;
                        }
                    }
                }
                return Math.Max(0.45, 1 - 0.06 * occl);
            }
        }

        /* --------------------------------------------------------- profile data */

        internal sealed class VecBuilder {
            public readonly List<float> Positions = new List<float>();
            public readonly List<float> Normals = new List<float>();
            public readonly List<float> Colors = new List<float>();
            public readonly List<float> Uvs = new List<float>();
            public List<float> FinishAxes;

            public void ProjectFinishUvs() {
                // Positions are still in document axes, including for streamed meshes
                // and exploded trays. Coplanar vertices therefore share the same UV.
                for (int i = 0; i < Uvs.Count / 2; i++) {
                    int t = i * 2;
                    if (FinishAxes != null && t + 1 < FinishAxes.Count &&
                        (FinishAxes[t] != 0f || FinishAxes[t + 1] != 0f)) continue;
                    int o = i * 3;
                    float nx = Math.Abs(Normals[o]);
                    float ny = Math.Abs(Normals[o + 1]);
                    float nz = Math.Abs(Normals[o + 2]);
                    bool horizontal = nz >= Math.Max(nx, ny);
                    Uvs[t] = Positions[o + (horizontal || ny > nx ? 0 : 1)];
                    Uvs[t + 1] = Positions[o + (horizontal ? 1 : 2)];
                }
            }
            public readonly List<int> Indices = new List<int>();
            public readonly List<int> TriangleFace = new List<int>();

            public int Triangles => Indices.Count / 3;

            public void Clear() {
                Positions.Clear();
                Normals.Clear();
                Colors.Clear();
                Uvs.Clear();
                FinishAxes?.Clear();
                Indices.Clear();
                TriangleFace.Clear();
            }

            public StationCellMeshGroup Build(int chunkX, int chunkY, int storey, StationSurfaceRole role, string finishId,
                StationCellKey anchor, bool hasAnchor, IMeshCellSource source) {
                var count = Positions.Count / 3;
                var triFaces = TriangleFace.ToArray();
                var localFaces = new List<StationCellFaceRecord>(Math.Min(triFaces.Length, 32));
                var localMap = new Dictionary<int, int>(Math.Min(triFaces.Length, 32));
                var localTriFaces = new int[triFaces.Length];
                for (int t = 0; t < triFaces.Length; t++) {
                    int globalIdx = triFaces[t];
                    if (globalIdx < 0) {
                        localTriFaces[t] = -1;
                        continue;
                    }
                    if (!localMap.TryGetValue(globalIdx, out int localIdx)) {
                        localIdx = localFaces.Count;
                        localFaces.Add(source.GetFaceRecord(globalIdx));
                        localMap[globalIdx] = localIdx;
                    }
                    localTriFaces[t] = localIdx;
                }
                bool hasAxes = FinishAxes != null && FinishAxes.Count > 0;
                var group = new StationCellMeshGroup {
                    ChunkX = chunkX, ChunkY = chunkY, Storey = storey, Role = role, FinishId = finishId,
                    Anchor = anchor, HasAnchor = hasAnchor,
                    Positions = new Vector3[count],
                    Normals = new Vector3[count],
                    Colors = new Color[count],
                    Uvs = new Vector2[count],
                    FinishAxes = hasAxes ? new Vector2[count] : null,
                    Indices = Indices.ToArray(),
                    TriangleFaces = triFaces,
                    LocalFaces = localFaces.ToArray(),
                    LocalTriangleFaces = localTriFaces,
                    RetainedVertexCount = count,
                    RetainedTriangleCount = Indices.Count / 3,
                };
                for (var i = 0; i < count; i++) {
                    group.Positions[i] = new Vector3(Positions[i * 3], Positions[i * 3 + 1], Positions[i * 3 + 2]);
                    group.Normals[i] = new Vector3(Normals[i * 3], Normals[i * 3 + 1], Normals[i * 3 + 2]);
                    group.Colors[i] = new Color(Colors[i * 3], Colors[i * 3 + 1], Colors[i * 3 + 2], 1f);
                    group.Uvs[i] = new Vector2(Uvs[i * 2], Uvs[i * 2 + 1]);
                    if (hasAxes) {
                        int a2 = i * 2;
                        group.FinishAxes[i] = a2 + 1 < FinishAxes.Count
                            ? new Vector2(FinishAxes[a2], FinishAxes[a2 + 1])
                            : Vector2.zero;
                    }
                }
                var bounds = new Bounds();
                if (count > 0) {
                    bounds.SetMinMax(group.Positions[0], group.Positions[0]);
                    for (var i = 1; i < count; i++) bounds.Encapsulate(group.Positions[i]);
                }
                group.Bounds = bounds;
                return group;
            }

            public StationCellMeshGroup BuildMetadataOnly(int chunkX, int chunkY, int storey, StationSurfaceRole role, string finishId,
                StationCellKey anchor, bool hasAnchor, IMeshCellSource source) {
                var count = Positions.Count / 3;
                var triCount = TriangleFace.Count;
                var localFaces = new List<StationCellFaceRecord>(Math.Min(triCount, 32));
                var localMap = new Dictionary<int, int>(Math.Min(triCount, 32));
                var localTriFaces = new int[triCount];
                for (int t = 0; t < triCount; t++) {
                    int globalIdx = TriangleFace[t];
                    if (globalIdx < 0) {
                        localTriFaces[t] = -1;
                        continue;
                    }
                    if (!localMap.TryGetValue(globalIdx, out int localIdx)) {
                        localIdx = localFaces.Count;
                        localFaces.Add(source.GetFaceRecord(globalIdx));
                        localMap[globalIdx] = localIdx;
                    }
                    localTriFaces[t] = localIdx;
                }
                var bounds = new Bounds();
                if (count > 0) {
                    var p0 = new Vector3(Positions[0], Positions[1], Positions[2]);
                    bounds.SetMinMax(p0, p0);
                    for (var i = 1; i < count; i++) {
                        int o = i * 3;
                        bounds.Encapsulate(new Vector3(Positions[o], Positions[o + 1], Positions[o + 2]));
                    }
                }
                return new StationCellMeshGroup {
                    ChunkX = chunkX, ChunkY = chunkY, Storey = storey, Role = role, FinishId = finishId,
                    Anchor = anchor, HasAnchor = hasAnchor,
                    LocalFaces = localFaces.ToArray(),
                    LocalTriangleFaces = localTriFaces,
                    Bounds = bounds,
                    RetainedVertexCount = count,
                    RetainedTriangleCount = Indices.Count / 3,
                };
            }
        }

        internal readonly struct Pt {
            public readonly double X, Y;
            public Pt(double x, double y) { X = x; Y = y; }
        }

        internal sealed class ProfileEdge {
            public readonly Pt From, To;
            public readonly double Nx, Ny;
            public readonly bool Exposed;
            public ProfileEdge((double x, double y) from, (double x, double y) to, double nx, double ny, bool exposed) {
                From = new Pt(from.x, from.y); To = new Pt(to.x, to.y); Nx = nx; Ny = ny; Exposed = exposed;
            }
        }

        internal sealed class Profile {
            public readonly ProfileEdge[] Edges;
            public readonly Pt[] Outline;
            public readonly Pt Centroid;
            public Profile(ProfileEdge[] edges) {
                Edges = edges;
                Outline = new Pt[edges.Length];
                for (var i = 0; i < edges.Length; i++) Outline[i] = edges[i].From;
                Centroid = MeshSession.Centroid(Outline);
            }
        }

        const double HalfWallT = 0.5;

        static Pt[] Outline(Profile profile) {
            var points = new Pt[profile.Edges.Length];
            for (var i = 0; i < points.Length; i++) points[i] = new Pt(profile.Edges[i].From.X, profile.Edges[i].From.Y);
            return points;
        }

        static int SideTurns(StationWallSide side) => side switch {
            StationWallSide.S => 0,
            StationWallSide.W => 1,
            StationWallSide.N => 2,
            _ => 3,
        };

        static StationWallSide SideTurned(StationWallSide side, int turns) {
            var result = side;
            for (var i = 0; i < turns; i++) result = StationFaces.Clockwise(result);
            return result;
        }

        static (double x, double y) TurnPoint(double x, double y, int turns) => turns switch {
            1 => (y, 1 - x),
            2 => (1 - x, 1 - y),
            3 => (1 - y, x),
            _ => (x, y),
        };

        static (double nx, double ny) TurnNormal(double nx, double ny, int turns) => turns switch {
            1 => (ny, -nx),
            2 => (-nx, -ny),
            3 => (-ny, nx),
            _ => (nx, ny),
        };

        internal readonly struct TriFrameData {
            public readonly double Ox, Oy, Ux, Uy, Vx, Vy;
            public TriFrameData(double ox, double oy, double ux, double uy, double vx, double vy) {
                Ox = ox; Oy = oy; Ux = ux; Uy = uy; Vx = vx; Vy = vy;
            }
        }

        static TriFrameData TriFrame(StationWallSide side) => side switch {
            StationWallSide.E => new TriFrameData(1, 0, -1, 0, 0, 1),
            StationWallSide.W => new TriFrameData(0, 0, 1, 0, 0, 1),
            StationWallSide.N => new TriFrameData(0, 1, 0, -1, 1, 0),
            _ => new TriFrameData(0, 0, 0, 1, 1, 0),
        };

        static double[] WedgeSlopeNormal(StationTriangleKind kind, StationWallSide side) {
            var frame = TriFrame(side);
            var s = Math.Sqrt(0.5);
            var up = kind == StationTriangleKind.Upper ? 1 : -1;
            return new[] { frame.Ux * s, frame.Uy * s, up * s };
        }

        /* ------------------------------------------------------------- pushing */

        /// <summary>Push one convex face, wound CCW from outside whatever order the corners came in.</summary>
        internal static void PushFace(VecBuilder builder, (double x, double y, double z)[] points, double[] normal, float ao, int face) {
            double turn = 0;
            for (var i = 0; i < points.Length; i++) {
                var p = points[i];
                var q = points[(i + 1) % points.Length];
                turn += (p.y * q.z - p.z * q.y) * normal[0]
                      + (p.z * q.x - p.x * q.z) * normal[1]
                      + (p.x * q.y - p.y * q.x) * normal[2];
            }
            var ring = turn >= 0 ? points : Reverse(points);
            if (ring.Length == 3) {
                var uvs = FaceUv(ring, normal);
                PushTri(builder, ring[0].x, ring[0].y, ring[0].z, ring[1].x, ring[1].y, ring[1].z,
                    ring[2].x, ring[2].y, ring[2].z, normal, ao, uvs, face);
                return;
            }
            var u = Math.Sqrt(Sqr(ring[1].x - ring[0].x, ring[1].y - ring[0].y, ring[1].z - ring[0].z));
            var v = Math.Sqrt(Sqr(ring[2].x - ring[1].x, ring[2].y - ring[1].y, ring[2].z - ring[1].z));
            PushQuad(builder,
                ring[0].x, ring[0].y, ring[0].z, ring[1].x, ring[1].y, ring[1].z,
                ring[2].x, ring[2].y, ring[2].z, ring[3].x, ring[3].y, ring[3].z,
                normal[0], normal[1], normal[2], ao, 0f, 0f, (float)u, (float)v, face);
        }

        static (double, double)[] FaceUv((double x, double y, double z)[] points, double[] normal) {
            var p0 = points[0];
            var ex = new[] { points[1].x - p0.x, points[1].y - p0.y, points[1].z - p0.z };
            var len = Math.Sqrt(ex[0] * ex[0] + ex[1] * ex[1] + ex[2] * ex[2]);
            if (len == 0) len = 1;
            for (var i = 0; i < 3; i++) ex[i] /= len;
            var fx = new[] {
                normal[1] * ex[2] - normal[2] * ex[1],
                normal[2] * ex[0] - normal[0] * ex[2],
                normal[0] * ex[1] - normal[1] * ex[0],
            };
            var uvs = new (double, double)[points.Length];
            for (var i = 0; i < points.Length; i++) {
                var p = points[i];
                uvs[i] = (
                    (p.x - p0.x) * ex[0] + (p.y - p0.y) * ex[1] + (p.z - p0.z) * ex[2],
                    (p.x - p0.x) * fx[0] + (p.y - p0.y) * fx[1] + (p.z - p0.z) * fx[2]);
            }
            return uvs;
        }

        static double Sqr(double x, double y, double z) => x * x + y * y + z * z;

        static (double x, double y, double z)[] Reverse((double x, double y, double z)[] points) {
            var result = new (double, double, double)[points.Length];
            for (var i = 0; i < points.Length; i++) result[i] = points[points.Length - 1 - i];
            return result;
        }

        internal static void PushQuad(VecBuilder builder,
            double p0x, double p0y, double p0z, double p1x, double p1y, double p1z,
            double p2x, double p2y, double p2z, double p3x, double p3y, double p3z,
            double nx, double ny, double nz, float ao, float u0, float v0, float u1, float v1, int face) {
            var baseIndex = builder.Positions.Count / 3;
            builder.Positions.Add((float)p0x); builder.Positions.Add((float)p0y); builder.Positions.Add((float)p0z);
            builder.Positions.Add((float)p1x); builder.Positions.Add((float)p1y); builder.Positions.Add((float)p1z);
            builder.Positions.Add((float)p2x); builder.Positions.Add((float)p2y); builder.Positions.Add((float)p2z);
            builder.Positions.Add((float)p3x); builder.Positions.Add((float)p3y); builder.Positions.Add((float)p3z);
            for (var i = 0; i < 4; i++) {
                builder.Normals.Add((float)nx); builder.Normals.Add((float)ny); builder.Normals.Add((float)nz);
                builder.Colors.Add(ao); builder.Colors.Add(ao); builder.Colors.Add(ao);
            }
            builder.Uvs.Add(u0); builder.Uvs.Add(v0);
            builder.Uvs.Add(u1); builder.Uvs.Add(v0);
            builder.Uvs.Add(u1); builder.Uvs.Add(v1);
            builder.Uvs.Add(u0); builder.Uvs.Add(v1);
            builder.Indices.Add(baseIndex); builder.Indices.Add(baseIndex + 1); builder.Indices.Add(baseIndex + 2);
            builder.Indices.Add(baseIndex); builder.Indices.Add(baseIndex + 2); builder.Indices.Add(baseIndex + 3);
            builder.TriangleFace.Add(face);
            builder.TriangleFace.Add(face);
        }

        internal static void PushTri(VecBuilder builder,
            double p0x, double p0y, double p0z, double p1x, double p1y, double p1z, double p2x, double p2y, double p2z,
            double[] normal, float ao, (double u, double v)[] uvs, int face) =>
            PushTri(builder, p0x, p0y, p0z, p1x, p1y, p1z, p2x, p2y, p2z,
                normal[0], normal[1], normal[2], ao,
                uvs[0].u, uvs[0].v, uvs[1].u, uvs[1].v, uvs[2].u, uvs[2].v, face);

        internal static void PushTri(VecBuilder builder,
            double p0x, double p0y, double p0z, double p1x, double p1y, double p1z, double p2x, double p2y, double p2z,
            double nx, double ny, double nz, float ao,
            double u0, double v0, double u1, double v1, double u2, double v2, int face) {
            var baseIndex = builder.Positions.Count / 3;
            builder.Positions.Add((float)p0x); builder.Positions.Add((float)p0y); builder.Positions.Add((float)p0z);
            builder.Positions.Add((float)p1x); builder.Positions.Add((float)p1y); builder.Positions.Add((float)p1z);
            builder.Positions.Add((float)p2x); builder.Positions.Add((float)p2y); builder.Positions.Add((float)p2z);
            float fnx = (float)nx, fny = (float)ny, fnz = (float)nz;
            for (var i = 0; i < 3; i++) {
                builder.Normals.Add(fnx); builder.Normals.Add(fny); builder.Normals.Add(fnz);
                builder.Colors.Add(ao); builder.Colors.Add(ao); builder.Colors.Add(ao);
            }
            builder.Uvs.Add((float)u0); builder.Uvs.Add((float)v0);
            builder.Uvs.Add((float)u1); builder.Uvs.Add((float)v1);
            builder.Uvs.Add((float)u2); builder.Uvs.Add((float)v2);
            builder.Indices.Add(baseIndex); builder.Indices.Add(baseIndex + 1); builder.Indices.Add(baseIndex + 2);
            builder.TriangleFace.Add(face);
        }

        /* ---------------------------------------------------------- ramp surface */

        internal sealed class SurfaceRegion {
            public readonly List<Pt> Polygon;
            public readonly Func<double, double, double> Height;
            public SurfaceRegion(List<Pt> polygon, Func<double, double, double> height) {
                Polygon = polygon; Height = height;
            }
        }

        readonly struct Plane {
            public readonly double X, Y, C;
            public Plane(double x, double y, double c) { X = x; Y = y; C = c; }
        }

        const double RampEps = 1e-9;

        static double PlaneValue(Plane plane, Pt point) => plane.X * point.X + plane.Y * point.Y + plane.C;

        static List<Pt> ClipPlane(List<Pt> polygon, Plane plane, int sign) {
            var output = new List<Pt>(polygon.Count + 2);
            for (var i = 0; i < polygon.Count; i++) {
                var a = polygon[i];
                var b = polygon[(i + 1) % polygon.Count];
                var va = sign * PlaneValue(plane, a);
                var vb = sign * PlaneValue(plane, b);
                if (va >= -RampEps) output.Add(a);
                if ((va > RampEps && vb < -RampEps) || (va < -RampEps && vb > RampEps)) {
                    var t = va / (va - vb);
                    output.Add(new Pt(a.X + (b.X - a.X) * t, a.Y + (b.Y - a.Y) * t));
                }
            }
            return output;
        }

        /// <summary>Port of `rampSurfaceRegions`: split at every footprint, clamp and plane intersection.</summary>
        internal static List<SurfaceRegion> RampSurfaceRegions(Pt[] outline, StationSlopeCut cut,
            List<StationSlopeCut> partitions) {
            var patches = cut.PatchList;
            var planes = new List<Plane> { new Plane(0, 0, 0), new Plane(0, 0, 1) };
            var boundaries = new List<Plane>();
            var allPatches = new List<StationRampPatch>(patches);
            foreach (var partition in partitions) allPatches.AddRange(partition.PatchList);
            foreach (var patch in allPatches) {
                planes.Add(new Plane(patch.Axis == 'x' ? patch.Hi - patch.Lo : 0, patch.Axis == 'y' ? patch.Hi - patch.Lo : 0, patch.Lo));
                if (patch.HasBase) planes.Add(new Plane(0, 0, patch.Base));
                boundaries.Add(new Plane(1, 0, -patch.X0));
                boundaries.Add(new Plane(1, 0, -patch.X1));
                boundaries.Add(new Plane(0, 1, -patch.Y0));
                boundaries.Add(new Plane(0, 1, -patch.Y1));
            }
            for (var i = 0; i < planes.Count; i++) {
                for (var j = 0; j < i; j++) {
                    boundaries.Add(new Plane(planes[i].X - planes[j].X, planes[i].Y - planes[j].Y, planes[i].C - planes[j].C));
                }
            }
            var polygons = new List<List<Pt>> { new List<Pt>(outline) };
            foreach (var plane in boundaries) {
                var next = new List<List<Pt>>();
                foreach (var polygon in polygons) {
                    var values = new List<double>(polygon.Count);
                    var min = double.MaxValue;
                    var max = double.MinValue;
                    foreach (var point in polygon) {
                        var value = PlaneValue(plane, point);
                        values.Add(value);
                        if (value < min) min = value;
                        if (value > max) max = value;
                    }
                    if (min < -RampEps && max > RampEps) {
                        next.Add(ClipPlane(polygon, plane, 1));
                        next.Add(ClipPlane(polygon, plane, -1));
                    } else next.Add(polygon);
                }
                polygons = next;
            }
            var result = new List<SurfaceRegion>(polygons.Count);
            foreach (var polygon in polygons) {
                if (polygon.Count < 3) continue;
                double sumX = 0, sumY = 0;
                foreach (var point in polygon) { sumX += point.X; sumY += point.Y; }
                var cx = sumX / polygon.Count;
                var cy = sumY / polygon.Count;
                var selected = new Plane(0, 0, 1);
                foreach (var patch in patches) {
                    if (cx < patch.X0 - RampEps || cx > patch.X1 + RampEps || cy < patch.Y0 - RampEps || cy > patch.Y1 + RampEps) continue;
                    var candidate = new Plane(patch.Axis == 'x' ? patch.Hi - patch.Lo : 0, patch.Axis == 'y' ? patch.Hi - patch.Lo : 0, patch.Lo);
                    if (patch.HasBase && PlaneValue(candidate, new Pt(cx, cy)) < patch.Base) candidate = new Plane(0, 0, patch.Base);
                    if (PlaneValue(candidate, new Pt(cx, cy)) < PlaneValue(selected, new Pt(cx, cy))) selected = candidate;
                }
                if (PlaneValue(selected, new Pt(cx, cy)) < 0) selected = new Plane(0, 0, 0);
                var plane = selected;
                result.Add(new SurfaceRegion(polygon, (x, y) => Math.Max(0, Math.Min(1, plane.X * x + plane.Y * y + plane.C))));
            }
            return result;
        }

        /// <summary>Height on the other side of an internal footprint edge (`rampSurfaceHeight`).</summary>
        internal static double RampSurfaceHeight(StationSlopeCut cut, double x, double y) {
            var h = 1.0;
            foreach (var patch in cut.PatchList) {
                if (x < patch.X0 || x > patch.X1 || y < patch.Y0 || y > patch.Y1) continue;
                var at = patch.Lo + (patch.Hi - patch.Lo) * (patch.Axis == 'x' ? x : y);
                if (patch.HasBase) at = Math.Max(patch.Base, at);
                h = Math.Min(h, at);
            }
            return Math.Max(0, h);
        }

        /* ------------------------------------------------------------- centroid */

        internal static Pt Centroid(Pt[] points) {
            double area = 0, cx = 0, cy = 0;
            for (var i = 0; i < points.Length; i++) {
                var p = points[i];
                var q = points[(i + 1) % points.Length];
                var cross = p.X * q.Y - q.X * p.Y;
                area += cross;
                cx += (p.X + q.X) * cross;
                cy += (p.Y + q.Y) * cross;
            }
            if (Math.Abs(area) < 1e-12) {
                double sx = 0, sy = 0;
                foreach (var point in points) { sx += point.X; sy += point.Y; }
                return new Pt(sx / points.Length, sy / points.Length);
            }
            return new Pt(cx / (3 * area), cy / (3 * area));
        }
    }
}





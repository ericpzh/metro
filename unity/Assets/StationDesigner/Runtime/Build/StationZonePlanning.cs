using System;
using System.Collections.Generic;
using Metro.Sim;

namespace Metro.Build {
    /// <summary>
    /// The 分区 palette's own ids (`sim/zones.ts` `ZONE_PAINT_LIST`) and the three rules the
    /// brush reads off them: a fare zone writes the cell's `zone` label, a room purpose writes
    /// `room`, and **无分区** (`none`) is a *reading*, not a record — the brush that produces it
    /// takes a label off (`eraseZoneCells`) instead of writing one.
    /// </summary>
    public static class StationZoneIds {
        /// <summary>The eraser's id: the state an unpainted cell already reads.</summary>
        public const string None = "none";

        /// <summary>The three room purposes: they live in `Cell.room`, not `Cell.zone`.</summary>
        static readonly string[] Rooms = { "store", "toilet", "office" };

        public static bool IsRoom(string id) {
            if (string.IsNullOrEmpty(id)) return false;
            for (int i = 0; i < Rooms.Length; i++) {
                if (string.Equals(Rooms[i], id, StringComparison.Ordinal)) return true;
            }
            return false;
        }

        /// <summary>
        /// True for the brush that removes a label: the 无分区 tile (`none`), no brush at all,
        /// and the secondary button (the zone tool arms the eraser for it, `ZoneTool.onDown`).
        /// </summary>
        public static bool IsErase(string id) =>
            string.IsNullOrEmpty(id) || string.Equals(id, None, StringComparison.Ordinal);

        /// <summary>True for a fare zone: a paint id that is neither the eraser nor a room.</summary>
        public static bool IsFare(string id) => !IsErase(id) && !IsRoom(id);
    }

    /// <summary>
    /// One zone gesture's world: the port of `build/model/Zones.ts`'s `floorOf` plus the two
    /// indexes it reads (`solidKeys` and `thinWallSideMap`), built once per document.
    ///
    /// A cell the document speaks for **is** its record: floor when the record is a walkable
    /// solid whose top face is at least partly exposed and which is not a ceiling plate. A
    /// coordinate the document speaks for nowhere is the **street** at grade — floor unless a
    /// ramp corridor, an exit pad or a bored rail opens it (`groundHoleAt`). Nothing here
    /// writes, and nothing here reads the scene.
    /// </summary>
    public sealed class StationZoneWorld {
        readonly StationIndex backingIndex;
        readonly Dictionary<StationCellKey, StationCellRecord> byKey;
        readonly HashSet<StationCellKey> solids;
        readonly Dictionary<StationCellKey, StationCellShape> shapes;
        HashSet<(int X, int Y)> groundHoles;
        bool moduleGroundHolesBuilt;

        /// <summary>The one plane the document stores inverted (`StationPaintSnapshot.GroundZ`).</summary>
        public int GroundZ = StationPaintSnapshot.GroundZ;

        public int LevelBase;
        public int StoreyHeight = 5;
        public IReadOnlyList<StationFloorDef> Floors;

        StationZoneWorld(Dictionary<StationCellKey, StationCellRecord> records) {
            byKey = records;
            solids = new HashSet<StationCellKey>();
            shapes = new Dictionary<StationCellKey, StationCellShape>();
            groundHoles = new HashSet<(int, int)>();
            moduleGroundHolesBuilt = true;
        }

        StationZoneWorld(StationIndex index) {
            backingIndex = index;
            var doc = index?.Document;
            LevelBase = doc?.LevelBase ?? 0;
            StoreyHeight = doc?.StoreyHeight ?? 5;
            Floors = doc?.Floors;
        }

        /// <summary>Index a committed document, backed directly by <see cref="StationIndex"/> with lazy ground holes.</summary>
        public static StationZoneWorld Build(StationIndex index) {
            if (index == null) return Build((StationDocument)null);
            return new StationZoneWorld(index);
        }

        /// <summary>Index a document without module-derived street holes (tests, tools without a session).</summary>
        public static StationZoneWorld Build(StationDocument document) {
            var records = new Dictionary<StationCellKey, StationCellRecord>();
            var world = new StationZoneWorld(records) {
                LevelBase = document?.LevelBase ?? 0,
                StoreyHeight = document?.StoreyHeight ?? 5,
                Floors = document?.Floors,
            };
            if (document == null) return world;
            foreach (var cell in document.Cells) {
                if (cell == null) continue;
                records[cell.Key] = cell;
                if (!cell.IsSolid) {
                    if (cell.Z == world.GroundZ) world.groundHoles.Add((cell.X, cell.Y));
                    continue;
                }
                world.solids.Add(cell.Key);
                var shape = StationCellRules.ShapeOf(cell.Tags);
                if (!shape.IsFull) world.shapes[cell.Key] = shape;
            }
            return world;
        }

        void EnsureModuleGroundHoles() {
            if (moduleGroundHolesBuilt) return;
            moduleGroundHolesBuilt = true;
            groundHoles = new HashSet<(int, int)>();
            if (backingIndex == null) return;
            AddIndexedModuleGroundHoles(backingIndex, GroundZ, groundHoles);
        }

        static void AddIndexedModuleGroundHoles(StationIndex index, int groundZ, HashSet<(int X, int Y)> holes) {
            var tracks = index.ModulesOfType("track");
            for (int i = 0; i < tracks.Count; i++) {
                var module = tracks[i];
                if (module == null || !StationFootprints.TrackCutsGround(module, groundZ)) continue;
                foreach (var at in StationTunnelRules.Footprint(module))
                    holes.Add(((int)Math.Round(at.X), (int)Math.Round(at.Y)));
            }
            AddRunGroundHoles(index.ModulesOfType("stair"), groundZ, holes);
            AddRunGroundHoles(index.ModulesOfType("escalator"), groundZ, holes);
            AddRunGroundHoles(index.ModulesOfType("walkway"), groundZ, holes);
            var lifts = index.ModulesOfType("lift");
            for (int i = 0; i < lifts.Count; i++) {
                var module = lifts[i];
                if (module == null) continue;
                int lo = (int)Math.Round(Math.Min(module.From?.Z ?? module.Z, module.To?.Z ?? module.Z));
                int hi = (int)Math.Round(Math.Max(module.From?.Z ?? module.Z, module.To?.Z ?? module.Z));
                if (lo < groundZ && hi > groundZ) {
                    int size = StationFootprints.LiftSize(module);
                    for (int lx = 0; lx < size; lx++)
                        for (int ly = 0; ly < size; ly++)
                            holes.Add((module.X + lx, module.Y + ly));
                }
            }
            var exits = index.ModulesOfType("exit");
            if (exits.Count > 0 && index.Document != null) {
                for (int i = 0; i < exits.Count; i++) {
                    var module = exits[i];
                    if (module == null) continue;
                    var style = module.Config.Text("style");
                    if (style == "doorway" || style == "virtual") continue;
                    foreach (var at in StationFootprints.ExitOpeningCells(index.Document.Modules, module, groundZ))
                        AddGroundHole(at, groundZ, holes);
                }
            }
        }

        static void AddRunGroundHoles(IReadOnlyList<StationModuleRecord> runs, int groundZ, HashSet<(int X, int Y)> holes) {
            for (int i = 0; i < runs.Count; i++) {
                var module = runs[i];
                if (module == null) continue;
                foreach (var at in StationFootprints.Footprint(module)) AddGroundHole(at, groundZ, holes);
            }
        }

        /// <summary>
        /// Collect every street-level hole in <paramref name="document"/> — both explicit
        /// <c>void</c> records at <paramref name="groundZ"/> and module-derived openings
        /// (tracks, ramps, lifts, head-house exits).
        /// </summary>
        public static HashSet<(int X, int Y)> CollectGroundHoles(StationDocument document,
            int groundZ = StationPaintSnapshot.GroundZ) {
            var holes = new HashSet<(int, int)>();
            if (document == null) return holes;
            AddGroundHoles(document, groundZ, holes);
            return holes;
        }

        /// <summary>
        /// `groundHoleAt`: the street plane is open where the document dug a hole and where a
        /// module's own footprint occupies it — a ground-level rail bed, a run landing, an exit
        /// pad. `StationFootprints.IsGroundHole` is the same question as a point query; this is
        /// the set form so a drag rectangle can ask it once per cell.
        /// </summary>
        void AddModuleGroundHoles(StationDocument document) =>
            AddGroundHoles(document, GroundZ, groundHoles);

        static void AddGroundHoles(StationDocument document, int groundZ, HashSet<(int X, int Y)> holes) {
            foreach (var cell in document.Cells) {
                if (cell == null || cell.Z != groundZ || cell.IsSolid) continue;
                holes.Add((cell.X, cell.Y));
            }
            foreach (var module in document.Modules) {
                if (module == null) continue;
                switch (module.Type) {
                    case "track": {
                        if (!StationFootprints.TrackCutsGround(module, groundZ)) break;
                        foreach (var at in StationTunnelRules.Footprint(module))
                            holes.Add(((int)Math.Round(at.X), (int)Math.Round(at.Y)));
                        break;
                    }
                    case "stair":
                    case "escalator":
                    case "walkway": {
                        foreach (var at in StationFootprints.Footprint(module)) AddGroundHole(at, groundZ, holes);
                        break;
                    }
                    case "lift": {
                        int lo = (int)Math.Round(Math.Min(module.From?.Z ?? module.Z, module.To?.Z ?? module.Z));
                        int hi = (int)Math.Round(Math.Max(module.From?.Z ?? module.Z, module.To?.Z ?? module.Z));
                        if (lo < groundZ && hi > groundZ) {
                            int size = StationFootprints.LiftSize(module);
                            for (int lx = 0; lx < size; lx++)
                                for (int ly = 0; ly < size; ly++)
                                    holes.Add((module.X + lx, module.Y + ly));
                        }
                        break;
                    }
                    case "exit": {
                        var style = module.Config.Text("style");
                        if (style == "doorway" || style == "virtual") break;
                        foreach (var at in StationFootprints.ExitOpeningCells(document.Modules, module, groundZ))
                            AddGroundHole(at, groundZ, holes);
                        break;
                    }
                }
            }
        }

        static void AddGroundHole(StationPoint at, int groundZ, HashSet<(int X, int Y)> holes) {
            int x = (int)Math.Round(at.X);
            int y = (int)Math.Round(at.Y);
            if (Math.Abs(at.Z - groundZ) < 1e-9) holes.Add((x, y));
        }

        public StationCellRecord Find(int x, int y, int z) => Find(new StationCellKey(x, y, z));

        public StationCellRecord Find(StationCellKey key) =>
            backingIndex != null ? backingIndex.GetCell(key) : (byKey.TryGetValue(key, out var cell) ? cell : null);

        public bool IsSolid(StationCellKey key) =>
            backingIndex != null ? (backingIndex.GetCell(key)?.IsSolid == true) : solids.Contains(key);

        /// <summary>Is the street plane open at <c>(x,y)</c> (`groundHoleAt`)?</summary>
        public bool IsGroundHole(int x, int y) {
            if (backingIndex != null) {
                var c = backingIndex.GetCell(x, y, GroundZ);
                if (c != null && !c.IsSolid) return true;
                EnsureModuleGroundHoles();
                return groundHoles.Contains((x, y));
            }
            return groundHoles.Contains((x, y));
        }

        /// <summary>
        /// `floorOf`: may the 分区 brush paint this coordinate? An authored record answers for
        /// itself (`isFloorCell`); anywhere else is the street, which is floor at grade unless a
        /// module opened a hole in it.
        /// </summary>
        public bool IsFloor(StationCellKey key) {
            var cell = Find(key);
            if (cell != null) return IsFloorCell(cell);
            return key.Z == GroundZ && OpenAbove(key.X, key.Y, key.Z) && !IsGroundHole(key.X, key.Y);
        }

        public bool IsFloor(int x, int y, int z) => IsFloor(new StationCellKey(x, y, z));

        /// <summary>
        /// `isFloorCell`: a solid whose top face is walkable and at least partly exposed, or a
        /// track bed at the foot of its own column. A ceiling plate is the ceiling however
        /// exposed its top; a half wall, corner or cut piece is not floor itself — but it leaves
        /// the floor under it partly open, which is why <see cref="OpenAbove"/> reads the shape
        /// of the course above rather than its mere existence.
        /// </summary>
        bool IsFloorCell(StationCellRecord cell) {
            if (cell == null || !cell.IsSolid) return false;
            if (StationZoneLimits.IsCeilingPlate(cell, LevelBase, StoreyHeight, Floors)) return false;
            var shape = ShapeAt(cell.Key);
            if (shape.Kind == StationShapeKind.Half || shape.Kind == StationShapeKind.Corner ||
                shape.Kind == StationShapeKind.CenterHalf || shape.Kind == StationShapeKind.CenterCorner ||
                shape.Kind == StationShapeKind.Cuts ||
                (shape.Kind == StationShapeKind.Triangle && shape.Triangle == StationTriangleKind.Upper)) return false;
            if (!OpenAbove(cell.X, cell.Y, cell.Z)) return false;
            var top = string.IsNullOrEmpty(cell.FinishTop) ? StationFinishIds.DefaultMaterial : cell.FinishTop;
            var id = StationFinishIds.BaseId(top);
            bool trackBed = string.Equals(id, StationZoneLimits.TrackBedFinish, StringComparison.Ordinal);
            bool walks = StationZoneLimits.FloorSpeed(top) > 0;
            return walks || (trackBed && !IsSolid(new StationCellKey(cell.X, cell.Y, cell.Z - 1)));
        }

        /// <summary>The course above leaves the top face at least partly exposed.</summary>
        bool OpenAbove(int x, int y, int z) {
            var key = new StationCellKey(x, y, z + 1);
            if (!IsSolid(key)) {
                if (z + 1 == GroundZ && !IsGroundHole(x, y)) return false;
                return true;
            }
            var shape = ShapeAt(key);
            if (shape.IsFull) return false;
            return shape.Kind == StationShapeKind.Half || shape.Kind == StationShapeKind.Corner ||
                   shape.Kind == StationShapeKind.CenterHalf || shape.Kind == StationShapeKind.CenterCorner ||
                   shape.Kind == StationShapeKind.Cuts ||
                   (shape.Kind == StationShapeKind.Triangle && shape.Triangle == StationTriangleKind.Lower);
        }

        StationCellShape ShapeAt(StationCellKey key) {
            if (backingIndex != null) {
                var c = backingIndex.GetCell(key);
                return c != null ? StationCellRules.ShapeOf(c.Tags) : StationCellShape.Full;
            }
            return shapes.TryGetValue(key, out var s) ? s : StationCellShape.Full;
        }

        /// <summary>
        /// Would this record be **bare street** if its labels came off? `eraseZoneCells` drops
        /// such a record outright: with no label, no finish and no tag left, absence *is* the
        /// street, and the coordinate reads 站外 either way.
        /// </summary>
        public bool IsBareStreet(StationCellRecord cell) {
            if (cell == null || !cell.IsSolid) return false;
            if (cell.Z != GroundZ) return false;
            if (cell.Finish.Count > 0 || cell.Tags.Count > 0) return false;
            return !IsGroundHole(cell.X, cell.Y);
        }
    }

    /// <summary>The two finish families the floor rule reads, the ceiling-plate rule, and outdoor surface lifts.</summary>
    public static class StationZoneLimits {
        public const string TrackBedFinish = "floor.track";
        public const string CoverSoilFinish = "floor.soil";
        public const string SuspendedCeilingTag = "suspended-ceiling";
        public const string OpeningCeilingTag = "opening-ceiling";
        public const string PaintedGroundTag = "painted-ground";
        public const string WallTag = "wall";
        public const string AutoWallTag = "auto-wall";
        /// <summary>Extra Z offset to keep zone overlays and previews above road decks and paint markings.</summary>
        public const double RoadOverlayLift = 0.04;

        /// <summary>
        /// True for an explicit <c>GROUND_Z</c> cell that only exists in the document because of an
        /// underground edit on B1 (painting B1's ceiling underside or a B1 wall course reaching
        /// <c>z = 0</c>) and carries no explicit non-street surface zone or room.
        /// </summary>
        public static bool IsUndergroundArtifactAtGround(StationCellRecord cell, StationCellShape shape,
            int groundZ = StationPaintSnapshot.GroundZ) {
            if (cell == null || cell.Z != groundZ) return false;
            if (!string.IsNullOrEmpty(cell.Room)) return false;
            if (!string.IsNullOrEmpty(cell.Zone) &&
                !string.Equals(cell.Zone, "outside", StringComparison.Ordinal)) return false;
            if (cell.HasTag(PaintedGroundTag)) return true;
            if (!string.IsNullOrEmpty(cell.FinishOf(StationFinishFace.Bottom))) return true;
            if (shape.IsFull && (cell.HasTag(WallTag) || cell.HasTag(AutoWallTag))) return true;
            return false;
        }

        /// <summary>
        /// True when an <c>opening-ceiling</c> tag at <paramref name="z"/> sits in the overhead
        /// ceiling band of its storey (<c>z - storeyBand(z) &gt;= 3</c>), matching <c>ceilingCells.ts</c>
        /// and <c>build/model/Zones.ts</c>. Upper-storey floor slabs tagged by a ramp carving below
        /// (<c>z - storeyBand(z) &lt; 3</c>) remain walkable floors.
        /// </summary>
        public static bool IsOpeningCeilingPlate(int z, int levelBase = 0, int storeyHeight = 5,
            IReadOnlyList<StationFloorDef> floors = null) {
            int band = StationFloors.Band(z, floors, levelBase, storeyHeight);
            int bandH = StationFloors.BandHeight(band, floors, levelBase, storeyHeight);
            int minClear = Math.Min(3, Math.Max(1, bandH - 1));
            return z - band >= minClear;
        }

        /// <summary>True when a cell is a ceiling plate rather than a walkable floor.</summary>
        public static bool IsCeilingPlate(StationCellRecord cell, int levelBase = 0, int storeyHeight = 5,
            IReadOnlyList<StationFloorDef> floors = null) {
            if (cell == null) return false;
            if (cell.HasTag(SuspendedCeilingTag)) return true;
            return cell.HasTag(OpeningCeilingTag) && IsOpeningCeilingPlate(cell.Z, levelBase, storeyHeight, floors);
        }

        /// <summary>
        /// `floorSpeed`: the finish table's two zero-speed floors are the track bed and cover
        /// soil; every other finish (including an unknown id's `floor.concrete` fallback) walks.
        /// </summary>
        public static double FloorSpeed(string finish) {
            var id = StationFinishIds.BaseId(finish);
            if (string.Equals(id, TrackBedFinish, StringComparison.Ordinal)) return 0;
            if (string.Equals(id, CoverSoilFinish, StringComparison.Ordinal)) return 0;
            return 1;
        }

        /// <summary>
        /// Height offset above a floor block's top face (<c>z + 1</c>) needed for zone overlays,
        /// labels, and brush previews to clear raised outdoor paving, lawns, and roads.
        /// </summary>
        public static double SurfaceLift(StationIndex index, int x, int y, int z) =>
            StationZoneSurfaceLiftIndex.Build(index).LiftAt(x, y, z);
    }

    /// <summary>
    /// Per-call lookup of outdoor paving tiles (<c>sidewalk</c>, <c>lawn</c>) and <c>road</c> decks
    /// so zone overlays, labels, and brush previews sit cleanly above ground-level surfaces.
    /// </summary>
    public readonly struct StationZoneSurfaceLiftIndex {
        static IReadOnlyList<StationModuleRecord> cachedSidewalks;
        static IReadOnlyList<StationModuleRecord> cachedLawns;
        static IReadOnlyList<StationModuleRecord> cachedRoads;
        static StationZoneSurfaceLiftIndex cachedInstance;
        static bool hasCachedInstance;

        readonly Dictionary<StationCellKey, double> tiles;
        readonly HashSet<int> tileZs;
        readonly Dictionary<int, List<StationModuleRecord>> roadsByZ;

        StationZoneSurfaceLiftIndex(
            Dictionary<StationCellKey, double> tiles,
            HashSet<int> tileZs,
            Dictionary<int, List<StationModuleRecord>> roadsByZ) {
            this.tiles = tiles;
            this.tileZs = tileZs;
            this.roadsByZ = roadsByZ;
        }

        public static StationZoneSurfaceLiftIndex Build(StationIndex index) {
            if (index == null) return default;
            var sidewalks = index.ModulesOfType("sidewalk");
            var lawns = index.ModulesOfType("lawn");
            var roads = index.ModulesOfType("road");
            if (hasCachedInstance &&
                ReferenceEquals(sidewalks, cachedSidewalks) &&
                ReferenceEquals(lawns, cachedLawns) &&
                ReferenceEquals(roads, cachedRoads)) {
                return cachedInstance;
            }
            int tileCount = sidewalks.Count + lawns.Count;
            if (tileCount == 0 && roads.Count == 0) {
                cachedSidewalks = sidewalks;
                cachedLawns = lawns;
                cachedRoads = roads;
                cachedInstance = default;
                hasCachedInstance = true;
                return default;
            }
            Dictionary<StationCellKey, double> map = null;
            HashSet<int> zSet = null;
            if (tileCount > 0) {
                map = new Dictionary<StationCellKey, double>(tileCount);
                zSet = new HashSet<int>();
                AddTiles(map, zSet, sidewalks);
                AddTiles(map, zSet, lawns);
            }
            Dictionary<int, List<StationModuleRecord>> byZ = null;
            if (roads.Count > 0) {
                byZ = new Dictionary<int, List<StationModuleRecord>>(2);
                for (int i = 0; i < roads.Count; i++) {
                    var r = roads[i];
                    if (r == null) continue;
                    if (!byZ.TryGetValue(r.Z, out var list)) byZ[r.Z] = list = new List<StationModuleRecord>(8);
                    list.Add(r);
                }
            }
            var built = new StationZoneSurfaceLiftIndex(map, zSet, byZ);
            cachedSidewalks = sidewalks;
            cachedLawns = lawns;
            cachedRoads = roads;
            cachedInstance = built;
            hasCachedInstance = true;
            return built;
        }

        static void AddTiles(Dictionary<StationCellKey, double> map, HashSet<int> zSet, IReadOnlyList<StationModuleRecord> modules) {
            for (int i = 0; i < modules.Count; i++) {
                var m = modules[i];
                if (m == null) continue;
                double h = m.Config.Bool("flat")
                    ? StationFootprints.OutdoorSurfaceFlatHeight
                    : StationFootprints.OutdoorSurfaceHeight;
                var key = new StationCellKey(m.X, m.Y, m.Z);
                zSet.Add(m.Z);
                if (!map.TryGetValue(key, out var existing) || h > existing) map[key] = h;
            }
        }

        public double LiftAt(int x, int y, int z) {
            if (tiles != null && tileZs.Contains(z) && tiles.TryGetValue(new StationCellKey(x, y, z), out var tileLift)) {
                return tileLift;
            }
            if (roadsByZ != null && roadsByZ.TryGetValue(z, out var zRoads)) {
                double px = x + 0.5;
                double py = y + 0.5;
                for (int i = 0; i < zRoads.Count; i++) {
                    var r = zRoads[i];
                    if (px >= r.X && px < r.X + r.Width && py >= r.Y && py < r.Y + r.Depth) {
                        return StationZoneLimits.RoadOverlayLift;
                    }
                }
            }
            return 0;
        }
    }

    /// <summary>
    /// One 分区 gesture's verdict: the floor the rectangle covers, the non-floor it skips, and
    /// the cell writes the release would make. The ghost draws <see cref="Floor"/> and
    /// <see cref="Accepted"/>; the release commits <see cref="ToPatch"/>.
    /// </summary>
    public sealed class StationZonePlan {
        /// <summary>Every cell the gesture covered that is floor — what the tint shows.</summary>
        public readonly List<StationCellKey> Floor = new List<StationCellKey>();
        /// <summary>The floor cells whose label really changes.</summary>
        public readonly List<StationCellKey> Accepted = new List<StationCellKey>();
        /// <summary>The covered cells that are not floor: a wall coping, a ceiling, a hole.</summary>
        public readonly List<StationCellKey> Ignored = new List<StationCellKey>();
        /// <summary>The writes the release would make, in the gesture's own order.</summary>
        public readonly List<StationCellWrite> Writes = new List<StationCellWrite>();
        /// <summary>Sparse oriented zone-tile writes/erases painted in the active build orientation.</summary>
        public readonly List<StationZoneTileWrite> ZoneTileWrites = new List<StationZoneTileWrite>();
        /// <summary>The armed brush id (`unpaid`, `paid`, `store`, … or `none` for 无分区).</summary>
        public string Paint = "";
        public bool Erase;
        /// <summary>A stable code when the whole gesture is refused (`not-floor`, `nothing-to-do`).</summary>
        public string Reason = "";

        public bool HasWork => Accepted.Count > 0 || ZoneTileWrites.Count > 0;
        public int Changed => Writes.Count + ZoneTileWrites.Count;

        /// <summary>The same writes as a patch, for `StationEditSession.TryApplyCells`.</summary>
        public StationCellPatch ToPatch() {
            var patch = new StationCellPatch();
            foreach (var write in Writes) patch.Add(write);
            foreach (var zt in ZoneTileWrites) patch.AddZoneTile(zt);
            return patch;
        }
    }

    /// <summary>
    /// The 分区 brush's pure planner (plan 27 §6), a port of `build/model/Zones.ts`'s
    /// `paintZone` / `paintZoneCells` / `eraseZoneCells` and the floor filter the zone tool
    /// drags through (`zoneFloorKeys`).
    ///
    /// A fare zone is written to `zone` and **clears** `room`; a room purpose is written to
    /// `room` and leaves the fare label alone (a store inside 站外 reads its own tint over that
    /// plane); 无分区 takes both away, and a record with nothing else on it is dropped back to
    /// the street. Nothing here validates anything else, and nothing here writes: the records
    /// are patched by <see cref="Metro.Persistence.StationCellEdits"/>.
    /// </summary>
    public static class StationZonePlanner {
        /// <summary>The shared 10,000-cell budget every drag respects (plan 27 §3).</summary>
        public const int MaxCells = StationCellPlanner.MaxDragCells;

        /// <summary>
        /// Plan one rectangle (or a single cell, the quick-tap case) of the armed brush. Only
        /// floor is asked about, so a drag across a wall row tints the floor it crosses and
        /// drops the copings it also swept.
        /// </summary>
        public static StationZonePlan Plan(StationZoneWorld world, IEnumerable<StationCellKey> cells, string paint) {
            var plan = new StationZonePlan { Paint = paint ?? StationZoneIds.None };
            plan.Erase = StationZoneIds.IsErase(plan.Paint);
            if (world == null || cells == null) { plan.Reason = "no-world"; return plan; }
            var seen = new HashSet<StationCellKey>();
            bool room = !plan.Erase && StationZoneIds.IsRoom(plan.Paint);
            int covered = 0;
            foreach (var cell in cells) {
                if (++covered > MaxCells) return new StationZonePlan { Paint = plan.Paint, Erase = plan.Erase, Reason = "over-limit" };
                if (!seen.Add(cell)) continue;
                if (!world.IsFloor(cell)) { plan.Ignored.Add(cell); continue; }
                plan.Floor.Add(cell);
                var record = world.Find(cell);
                var write = WriteFor(world, cell, record, plan.Paint, plan.Erase, room);
                if (write == null) continue;
                plan.Accepted.Add(cell);
                plan.Writes.Add(write);
            }
            if (plan.Writes.Count == 0 && plan.Reason.Length == 0) {
                plan.Reason = plan.Floor.Count == 0 ? "not-floor" : "nothing-to-do";
            }
            return plan;
        }

        /// <summary>
        /// Plan an oriented zone paint/erase gesture in the player's active build orientation (`axis`).
        /// Tiles matching the underlying floor block 1-to-1 write directly to `Cell`; cross-orientation
        /// tiles (or tiles overlapping cross-orientation `zoneTiles`) write sparse `ZoneTileWrites`.
        /// </summary>
        public static StationZonePlan PlanOriented(
            StationZoneWorld world,
            StationIndex index,
            IEnumerable<StationCellKey> tiles,
            int axis,
            string paint) {
            int normAxis = StationBlockAxis.AxisDegrees(axis);
            var doc = index?.Document;
            var existingTiles = doc?.ZoneTiles;
            bool hasExistingTiles = existingTiles != null && existingTiles.Count > 0;
            bool hasPlans = index?.PlanIndex != null && index.PlanIndex.HasPlans;
            if (normAxis == 0 && !hasExistingTiles && !hasPlans) {
                return Plan(world, tiles, paint);
            }

            var plan = new StationZonePlan { Paint = paint ?? StationZoneIds.None };
            plan.Erase = StationZoneIds.IsErase(plan.Paint);
            if (world == null || tiles == null) { plan.Reason = "no-world"; return plan; }
            bool isRoom = !plan.Erase && StationZoneIds.IsRoom(plan.Paint);

            var uniqueTiles = new List<StationCellKey>();
            var seenTiles = new HashSet<StationCellKey>();
            var targetZs = new HashSet<int>();
            int covered = 0;
            foreach (var tile in tiles) {
                if (++covered > MaxCells) {
                    return new StationZonePlan { Paint = plan.Paint, Erase = plan.Erase, Reason = "over-limit" };
                }
                if (seenTiles.Add(tile)) {
                    uniqueTiles.Add(tile);
                    targetZs.Add(tile.Z);
                }
            }

            var floorBuckets = new Dictionary<(int Bx, int By, int Z), List<(StationCellRecord Cell, List<PlanPoint[]> Polys, double X0, double Y0, double X1, double Y1)>>();
            var explicitAtGround = new HashSet<(int, int)>();
            if (doc != null) {
                var pages = doc.CellPages;
                for (int p = 0; p < pages.PageCount; p++) {
                    var span = pages.PageSpan(p);
                    for (int i = 0; i < span.Length; i++) {
                        var c = span[i];
                        if (c == null || !targetZs.Contains(c.Z)) continue;
                        if (c.Z == world.GroundZ && !c.HasPlan) explicitAtGround.Add((c.X, c.Y));
                        if (!world.IsFloor(c.Key)) continue;
                        var polys = StationZoneTiles.CellWorldPolygons(c);
                        if (polys.Count == 0) continue;
                        double x0 = double.PositiveInfinity, y0 = double.PositiveInfinity;
                        double x1 = double.NegativeInfinity, y1 = double.NegativeInfinity;
                        for (int k = 0; k < polys.Count; k++) {
                            StationBlockPlans.PolygonBounds(polys[k], out double px0, out double py0, out double px1, out double py1);
                            if (px0 < x0) x0 = px0; if (py0 < y0) y0 = py0;
                            if (px1 > x1) x1 = px1; if (py1 > y1) y1 = py1;
                        }
                        var fe = (c, polys, x0, y0, x1, y1);
                        int bx0 = (int)Math.Floor(x0 - 0.05), bx1 = (int)Math.Floor(x1 + 0.05);
                        int by0 = (int)Math.Floor(y0 - 0.05), by1 = (int)Math.Floor(y1 + 0.05);
                        for (int bx = bx0; bx <= bx1; bx++) {
                            for (int by = by0; by <= by1; by++) {
                                var bk = (bx, by, c.Z);
                                if (!floorBuckets.TryGetValue(bk, out var list)) floorBuckets[bk] = list = new List<(StationCellRecord, List<PlanPoint[]>, double, double, double, double)>();
                                list.Add(fe);
                            }
                        }
                    }
                }
            }

            var tileIdx = StationZoneTiles.TileIndex.Build(existingTiles);
            var existingByKey = new Dictionary<StationZoneTileKey, (StationZoneTileRecord Rec, int Index)>();
            if (existingTiles != null) {
                for (int i = 0; i < existingTiles.Count; i++) {
                    var t = existingTiles[i];
                    if (t != null && t.IsValid) existingByKey[t.Key] = (t, i);
                }
            }

            var overlapCells = new List<StationCellRecord>();
            var seenFloorKeys = new HashSet<StationCellKey>();
            for (int t = 0; t < uniqueTiles.Count; t++) {
                var tileKey = uniqueTiles[t];
                var poly = StationZoneTiles.TilePolygon(normAxis, tileKey.X, tileKey.Y, tileKey.Z);
                StationBlockPlans.PolygonBounds(poly, out double x0, out double y0, out double x1, out double y1);
                int bx0 = (int)Math.Floor(x0 - 0.05), bx1 = (int)Math.Floor(x1 + 0.05);
                int by0 = (int)Math.Floor(y0 - 0.05), by1 = (int)Math.Floor(y1 + 0.05);
                overlapCells.Clear();
                seenFloorKeys.Clear();
                for (int bx = bx0; bx <= bx1; bx++) {
                    for (int by = by0; by <= by1; by++) {
                        if (!floorBuckets.TryGetValue((bx, by, tileKey.Z), out var list)) continue;
                        for (int i = 0; i < list.Count; i++) {
                            var fe = list[i];
                            if (!seenFloorKeys.Add(fe.Cell.Key)) continue;
                            if (fe.X1 <= x0 + 1e-8 || x1 <= fe.X0 + 1e-8 || fe.Y1 <= y0 + 1e-8 || y1 <= fe.Y0 + 1e-8) continue;
                            for (int fp = 0; fp < fe.Polys.Count; fp++) {
                                if (StationZoneTiles.IntersectConvex(poly, fe.Polys[fp]) != null) {
                                    overlapCells.Add(fe.Cell);
                                    break;
                                }
                            }
                        }
                    }
                }

                bool hasVirginGround = false;
                if (tileKey.Z == world.GroundZ) {
                    int gx0 = (int)Math.Floor(x0), gx1 = (int)Math.Floor(x1 - 1e-8);
                    int gy0 = (int)Math.Floor(y0), gy1 = (int)Math.Floor(y1 - 1e-8);
                    for (int gx = gx0; gx <= gx1 && !hasVirginGround; gx++) {
                        for (int gy = gy0; gy <= gy1; gy++) {
                            if (explicitAtGround.Contains((gx, gy))) continue;
                            if (!world.IsFloor(gx, gy, tileKey.Z)) continue;
                            var gPoly = new[] {
                                new PlanPoint(gx, gy),
                                new PlanPoint(gx + 1, gy),
                                new PlanPoint(gx + 1, gy + 1),
                                new PlanPoint(gx, gy + 1),
                            };
                            if (StationZoneTiles.IntersectConvex(poly, gPoly) != null) {
                                hasVirginGround = true;
                                break;
                            }
                        }
                    }
                }

                if (overlapCells.Count == 0 && !hasVirginGround) {
                    plan.Ignored.Add(tileKey);
                    continue;
                }
                plan.Floor.Add(tileKey);

                var nearExisting = tileIdx != null ? tileIdx.EntriesInBox(x0, y0, x1, y1, tileKey.Z) : null;
                bool hasCrossAxisTile = false;
                if (nearExisting != null) {
                    for (int i = 0; i < nearExisting.Count; i++) {
                        if (nearExisting[i].Tile.Axis != normAxis &&
                            StationZoneTiles.IntersectConvex(poly, nearExisting[i].Poly) != null) {
                            hasCrossAxisTile = true;
                            break;
                        }
                    }
                }

                bool sameAxis1To1 = false;
                if (!hasCrossAxisTile) {
                    if (normAxis == 0) {
                        sameAxis1To1 = true;
                        for (int i = 0; i < overlapCells.Count; i++) {
                            var c = overlapCells[i];
                            if (c.HasPlan || c.X != tileKey.X || c.Y != tileKey.Y || c.Z != tileKey.Z) {
                                sameAxis1To1 = false;
                                break;
                            }
                        }
                    } else if (!hasVirginGround && overlapCells.Count == 1) {
                        var c = overlapCells[0];
                        sameAxis1To1 = c.Axis == normAxis && c.X == tileKey.X && c.Y == tileKey.Y && c.Z == tileKey.Z;
                    }
                }

                var ztKey = new StationZoneTileKey(normAxis, tileKey.X, tileKey.Y, tileKey.Z);
                bool hasPrev = existingByKey.TryGetValue(ztKey, out var prevInfo);

                if (sameAxis1To1) {
                    var record = world.Find(tileKey);
                    var write = WriteFor(world, tileKey, record, plan.Paint, plan.Erase, isRoom);
                    if (write != null) {
                        plan.Accepted.Add(tileKey);
                        plan.Writes.Add(write);
                    }
                    if (hasPrev) {
                        plan.ZoneTileWrites.Add(StationZoneTileWrite.Erase(ztKey));
                    }
                    continue;
                }

                if (plan.Erase) {
                    if (hasPrev && !string.IsNullOrEmpty(prevInfo.Rec.Room)) {
                        if (!string.IsNullOrEmpty(prevInfo.Rec.Zone)) {
                            plan.ZoneTileWrites.Add(StationZoneTileWrite.Set(ztKey, prevInfo.Rec.Zone, ""));
                        } else {
                            plan.ZoneTileWrites.Add(StationZoneTileWrite.Erase(ztKey));
                        }
                        plan.Accepted.Add(tileKey);
                        continue;
                    }
                    bool underlyingPainted = false;
                    for (int i = 0; i < overlapCells.Count; i++) {
                        if (!string.IsNullOrEmpty(overlapCells[i].Zone) || !string.IsNullOrEmpty(overlapCells[i].Room)) {
                            underlyingPainted = true;
                            break;
                        }
                    }
                    if (!underlyingPainted && nearExisting != null) {
                        for (int i = 0; i < nearExisting.Count; i++) {
                            var nt = nearExisting[i].Tile;
                            if (nt.Key == ztKey) continue;
                            if ((!string.IsNullOrEmpty(nt.Zone) && !string.Equals(nt.Zone, StationZoneIds.None, StringComparison.Ordinal)) ||
                                !string.IsNullOrEmpty(nt.Room)) {
                                if (StationZoneTiles.IntersectConvex(poly, nearExisting[i].Poly) != null) {
                                    underlyingPainted = true;
                                    break;
                                }
                            }
                        }
                    }
                    if (underlyingPainted) {
                        bool coveredByLater = false;
                        if (hasPrev && nearExisting != null) {
                            for (int i = 0; i < nearExisting.Count; i++) {
                                if (nearExisting[i].Index > prevInfo.Index &&
                                    StationZoneTiles.IntersectConvex(poly, nearExisting[i].Poly) != null) {
                                    coveredByLater = true;
                                    break;
                                }
                            }
                        }
                        if (!(hasPrev && string.Equals(prevInfo.Rec.Zone, StationZoneIds.None, StringComparison.Ordinal) &&
                              string.IsNullOrEmpty(prevInfo.Rec.Room) && !coveredByLater)) {
                            plan.ZoneTileWrites.Add(StationZoneTileWrite.Set(ztKey, StationZoneIds.None, ""));
                            plan.Accepted.Add(tileKey);
                        }
                    } else if (hasPrev) {
                        plan.ZoneTileWrites.Add(StationZoneTileWrite.Erase(ztKey));
                        plan.Accepted.Add(tileKey);
                    }
                    continue;
                }

                string nextZone = isRoom ? (hasPrev ? prevInfo.Rec.Zone : "") : plan.Paint;
                string nextRoom = isRoom ? plan.Paint : "";
                bool coveredByLaterPaint = false;
                if (hasPrev && nearExisting != null) {
                    for (int i = 0; i < nearExisting.Count; i++) {
                        if (nearExisting[i].Index > prevInfo.Index &&
                            StationZoneTiles.IntersectConvex(poly, nearExisting[i].Poly) != null) {
                            coveredByLaterPaint = true;
                            break;
                        }
                    }
                }
                if (hasPrev &&
                    string.Equals(prevInfo.Rec.Zone, nextZone, StringComparison.Ordinal) &&
                    string.Equals(prevInfo.Rec.Room, nextRoom, StringComparison.Ordinal) &&
                    !coveredByLaterPaint) {
                    continue;
                }
                plan.ZoneTileWrites.Add(StationZoneTileWrite.Set(ztKey, nextZone, nextRoom));
                plan.Accepted.Add(tileKey);
            }

            if (!plan.HasWork && plan.Reason.Length == 0) {
                plan.Reason = plan.Floor.Count == 0 ? "not-floor" : "nothing-to-do";
            }
            return plan;
        }

        /// <summary>
        /// `paintZone`'s bucket: flood the connected floor of the pressed cell's own zone at
        /// its level and repaint that whole patch. The same-zone test is what bounds the walk,
        /// so an existing zone line stops the flood and a region can be repainted once its
        /// boundary is drawn. The eraser and the room brushes have no bucket in the reference
        /// (`eraseZoneCells` takes a list, a room is drawn as a rectangle), so they are refused
        /// with a stable code rather than guessed at.
        /// </summary>
        public static StationZonePlan Bucket(StationZoneWorld world, StationCellKey start, string paint) {
            var plan = new StationZonePlan { Paint = paint ?? StationZoneIds.None };
            plan.Erase = StationZoneIds.IsErase(plan.Paint);
            if (world == null) { plan.Reason = "no-world"; return plan; }
            if (plan.Erase || StationZoneIds.IsRoom(plan.Paint)) { plan.Reason = "not-bucketable"; return plan; }
            var first = world.Find(start);
            if (first == null || !world.IsFloor(start)) { plan.Reason = "not-floor"; return plan; }
            var startZone = first.Zone ?? "";
            var seen = new HashSet<StationCellKey> { start };
            var stack = new List<StationCellKey> { start };
            var region = new List<StationCellKey>();
            while (stack.Count > 0) {
                int last = stack.Count - 1;
                var current = stack[last];
                stack.RemoveAt(last);
                var record = world.Find(current);
                if (record == null || !world.IsFloor(current)) continue;
                region.Add(current);
                for (int n = 0; n < 4; n++) {
                    int dx = n == 0 ? 1 : n == 1 ? -1 : 0;
                    int dy = n == 2 ? 1 : n == 3 ? -1 : 0;
                    var next = new StationCellKey(current.X + dx, current.Y + dy, current.Z);
                    if (seen.Contains(next)) continue;
                    var neighbour = world.Find(next);
                    if (neighbour == null || string.CompareOrdinal(neighbour.Zone ?? "", startZone) != 0) continue;
                    seen.Add(next);
                    stack.Add(next);
                }
            }
            foreach (var cell in region) {
                var record = world.Find(cell);
                plan.Floor.Add(cell);
                var write = WriteFor(world, cell, record, plan.Paint, false, false);
                if (write == null) continue;
                plan.Accepted.Add(cell);
                plan.Writes.Add(write);
            }
            if (plan.Writes.Count == 0) plan.Reason = "nothing-to-do";
            return plan;
        }

        /// <summary>
        /// The write one floor cell needs for the armed brush, or null when it already reads
        /// that way. A cell the document does not hold is **materialised**: virgin street gets a
        /// record so it can carry a label, which is the one place the brush writes where the
        /// document had nothing (`paintZoneCells`'s tail).
        /// </summary>
        static StationCellWrite WriteFor(StationZoneWorld world, StationCellKey cell, StationCellRecord record,
            string paint, bool erase, bool room) {
            if (erase) {
                if (record == null) return null;
                bool hasZone = !string.IsNullOrEmpty(record.Zone);
                bool hasRoom = !string.IsNullOrEmpty(record.Room);
                if (!hasZone && !hasRoom) return null;
                // `eraseZoneCells`: a cell carrying a room purpose loses **only** that purpose
                // (a paid store stays paid); a fare label is what the other branch takes away.
                if (hasRoom) {
                    if (!hasZone && world.IsBareStreet(record)) return StationCellWrite.Drop(cell);
                    return StationCellWrite.Labels(cell, null, "");
                }
                if (world.IsBareStreet(record)) return StationCellWrite.Drop(cell);
                return StationCellWrite.Labels(cell, "", null);
            }
            if (room) {
                if (record != null) {
                    if (string.Equals(record.Room ?? "", paint, StringComparison.Ordinal)) return null;
                    return StationCellWrite.Labels(cell, null, paint);
                }
                // Virgin street keeps the 站外 fare label it reads as a plane, and gains the room.
                return StationCellWrite.Labels(cell, cell.Z == world.GroundZ ? "outside" : null, paint);
            }
            if (record != null) {
                if (string.Equals(record.Zone ?? "", paint, StringComparison.Ordinal) &&
                    string.IsNullOrEmpty(record.Room)) return null;
                return StationCellWrite.Labels(cell, paint, "");
            }
            return StationCellWrite.Labels(cell, paint, "");
        }
    }
}

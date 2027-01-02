using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using Metro.Build;
using Metro.Sim;
using Metro.View;
using UnityEngine;

namespace Metro.App.Views {
    /// <summary>
    /// Which module family a saved type belongs to (plan 13 §3).
    ///
    /// The binding report used to call every type it did not know `no-view:
    /// no-renderer:<type>`: 3,689 authored Zoo modules across 30 types, while all but one
    /// of those types already resolve through `ModuleViews.Resolve` to a live
    /// `RuntimeCatalogue` prefab. The gap was that no renderer claimed them, so this table
    /// is the single place that answers "who draws this type" for the four groups the plan
    /// names: street/platform surfaces, street furniture, concourse equipment and live
    /// displays.
    /// </summary>
    public static class StationModuleClaims {
        public const string Surfaces = "surfaces";
        public const string Street = "street";
        public const string Equipment = "equipment";
        public const string Displays = "displays";
        /// <summary>
        /// The above-ground structures generated from their saved dimensions: 屋顶 and 柱.
        /// Plan 22 §1 — neither had an owner, so all 308 Tanwei roofs and 73 pillars reported
        /// `no-renderer` and drew nothing.
        /// </summary>
        public const string Structure = "structure";

        /// <summary>Types drawn by `StationSurfaceModuleRenderer` (tiled, batched).</summary>
        static readonly HashSet<string> surfaces = new HashSet<string>(StringComparer.Ordinal) {
            "sidewalk", "lawn", "tactile", "floor-mark",
        };

        /// <summary>Types drawn by `StationStreetModuleRenderer` (prefabs + the track run).</summary>
        static readonly HashSet<string> street = new HashSet<string>(StringComparer.Ordinal) {
            "exit", "guidepost", "vent", "rail-signal", "traffic-light", "street-lamp", "track", "parked-vehicle", "parking-lot", "parking-gate", "busstop", "tunnel-fixture",
        };

        /// <summary>Types drawn by `StationEquipmentModuleRenderer` (one prefab instance each).</summary>
        static readonly HashSet<string> equipment = new HashSet<string>(StringComparer.Ordinal) {
            "light", "cctv", "desk", "xray-scanner", "metal-detector", "extinguisher", "exit-light", "bin", "bench", "shelf",
            "electrical-cabinet", "tvm", "sink", "urinal", "mirror", "vending", "checkout", "booth", "glass", "ac-unit", "court", "building",
        };

        /// <summary>Types drawn by `StationDisplayModuleRenderer` (one prefab instance each).</summary>
        static readonly HashSet<string> displays = new HashSet<string>(StringComparer.Ordinal) {
            "billboard", "tv", "clock", "calligraphy", "monitor", "linemap",
        };

        /// <summary>Types drawn by `StationStructureModuleRenderer` (generated from the record).</summary>
        static readonly HashSet<string> structure = new HashSet<string>(StringComparer.Ordinal) {
            "roof", "pillar", "hanger",
        };

        public static bool Owns(string type) => type != null && GroupOf(type) != null;

        public static string GroupOf(string type) {
            if (string.IsNullOrEmpty(type)) return null;
            if (surfaces.Contains(type)) return Surfaces;
            if (street.Contains(type)) return Street;
            if (equipment.Contains(type)) return Equipment;
            if (displays.Contains(type)) return Displays;
            if (structure.Contains(type)) return Structure;
            return null;
        }

        public static IEnumerable<string> TypesOf(string role) {
            switch (role) {
                case Surfaces: return surfaces;
                case Street: return street;
                case Equipment: return equipment;
                case Displays: return displays;
                case Structure: return structure;
                default: return Array.Empty<string>();
            }
        }

        /// <summary>Every claimed type, for the renderer whitelist and the coverage test.</summary>
        public static IEnumerable<string> AllTypes {
            get {
                foreach (var type in surfaces) yield return type;
                foreach (var type in street) yield return type;
                foreach (var type in equipment) yield return type;
                foreach (var type in displays) yield return type;
                foreach (var type in structure) yield return type;
            }
        }
    }

    /// <summary>
    /// Shared machinery for the catalogue-backed family renderers: resolve a module to its
    /// catalogue entry, place it with the shared conversion, keep the built state per world
    /// (the host reuses renderer singletons across staged worlds) and free only the worlds
    /// that are actually disposed.
    /// </summary>
    public abstract class StationModuleGroupRenderer : IStationViewRenderer, IStationLocalViewRenderer {
        public sealed class BuiltModule {
            public string ModuleId;
            public string Type;
            public GameObject View;
            public string Key;
            public bool CeilingHung;
            public bool MeasuredAttach;
            public float AttachHeight;
            public double Underside;
        }

        public sealed class WorldState {
            public StationWorldView World;
            public readonly List<BuiltModule> Modules = new List<BuiltModule>();
            public readonly Dictionary<string, BuiltModule> ById = new Dictionary<string, BuiltModule>(StringComparer.Ordinal);
            public readonly Dictionary<long, List<BuiltModule>> CeilingByColumn = new Dictionary<long, List<BuiltModule>>();
            public readonly List<Mesh> Meshes = new List<Mesh>();
            public readonly List<Material> Materials = new List<Material>();
            public readonly List<Texture> Textures = new List<Texture>();
            public readonly Dictionary<string, Material> TvmMaterials = new Dictionary<string, Material>(StringComparer.Ordinal);
            public readonly Dictionary<string, Texture2D> TvmMarquees = new Dictionary<string, Texture2D>(StringComparer.Ordinal);
            public string TvmCity = "guangzhou";
            public int Count;
            /// <summary>
            /// This world's street-artwork connection (plan 16 §5.3): the painted exit
            /// fascia and guidepost plates bound by `StationExitArtwork`. It belongs to the
            /// world, not the renderer, because the renderer singleton stages the candidate
            /// world before the outgoing one is disposed.
            /// </summary>
            public StationExitArtworkScope Faces;
            /// <summary>
            /// This world's 站名 inscriptions (18 §4). Like <see cref="Faces"/> it belongs to
            /// the world, not the renderer singleton, because a candidate world is staged
            /// before the outgoing one is disposed.
            /// </summary>
            public StationCalligraphyArtwork.Scope Calligraphy;
            /// <summary>This world's billboard posters (18 §2): bound per saved slug.</summary>
            public StationDisplayArtwork.Scope Displays;
            /// <summary>This world's live rail-signal (信号机) aspect bindings and owned green-lens material.</summary>
            public StationRailSignalArtwork.Scope RailSignals;
            /// <summary>This world's live standalone traffic-light (交通信号灯) aspect and countdown bindings.</summary>
            public StationTrafficLightArtwork.Scope TrafficLights;
            /// <summary>This world's city-styled parked-vehicle bus livery &amp; Chinese license plate cache.</summary>
            public StreetVehicleStyling.Scope StreetVehicles;
            /// <summary>
            /// This world's station finish library, acquired only when a head-house floor needs
            /// the source's `floor.concrete` finish (18 §6). Owned by this world, so a staged
            /// candidate never shares it with the outgoing station.
            /// </summary>
            public StationFinishLibrary Finishes;
            /// <summary>
            /// This world's palette, minted on first need and owned by the world. It must not live
            /// on the renderer: the host reuses renderer singletons across staged worlds, and the
            /// outgoing world's disposal would destroy the palette the new world is drawing with.
            /// </summary>
            public StationMaterials Palette;
            public Material ArchitecturalGlass, GlazingSteel;
            public Material CurtainGlassOuter, CurtainGlassInner, CurtainSteel, CurtainCap, CurtainGasket, CurtainSpacer;
            public Material MirrorGlass;
            /// <summary>
            /// Web-matched booth material set extracted from <see cref="RuntimeCatalogue"/> prefabs
            /// plus owned fallback/unlit slots, cached once per world.
            /// </summary>
            public BoothModuleViews.BoothPalette BoothPalette;
        }

        protected readonly struct StagedCeilingMove {
            public readonly BuiltModule Built;
            public readonly float NewElevation;
            public readonly float DeltaElevation;
            public readonly double NewUnderside;

            public StagedCeilingMove(BuiltModule built, float newElevation, float deltaElevation, double newUnderside) {
                Built = built;
                NewElevation = newElevation;
                DeltaElevation = deltaElevation;
                NewUnderside = newUnderside;
            }
        }

        protected sealed class StagedPlacedItem {
            public ModuleFacts Module;
            public BuiltModule Built;
            public StationViewRecord Record;
        }

        sealed class StagedPrefabGroupDelta : IStationLocalRendererStage {
            readonly StationModuleGroupRenderer owner;
            readonly WorldState state;
            readonly ModuleFacts[] station;
            readonly HashSet<string> retiredIds;
            readonly List<StagedCeilingMove> ceilingMoves;
            readonly List<StagedPlacedItem> stagedItems;
            bool committed;

            public StagedPrefabGroupDelta(
                StationModuleGroupRenderer owner,
                WorldState state,
                ModuleFacts[] station,
                HashSet<string> retiredIds,
                List<StagedCeilingMove> ceilingMoves,
                List<StagedPlacedItem> stagedItems) {
                this.owner = owner;
                this.state = state;
                this.station = station;
                this.retiredIds = retiredIds;
                this.ceilingMoves = ceilingMoves;
                this.stagedItems = stagedItems;
            }

            public void Commit(StationWorldView world, StationLocalViewCommit commit) {
                committed = true;
                if (retiredIds != null && retiredIds.Count > 0) {
                    owner.OnLocalModulesRetired(world, state, retiredIds);
                    world.RetireRecordsWhere(rec => rec.Role == owner.Role && retiredIds.Contains(rec.ModuleId),
                        commit, retireViewObjects: true);
                    bool anyRetiredCeiling = false;
                    foreach (var id in retiredIds) {
                        if (state.ById.TryGetValue(id, out var bm) && bm != null && bm.CeilingHung) {
                            anyRetiredCeiling = true;
                        }
                        state.ById.Remove(id);
                    }
                    state.Modules.RemoveAll(m => retiredIds.Contains(m.ModuleId));
                    if (anyRetiredCeiling) {
                        foreach (var pair in state.CeilingByColumn) {
                            pair.Value.RemoveAll(m => retiredIds.Contains(m.ModuleId));
                        }
                    }
                }

                if (ceilingMoves != null && ceilingMoves.Count > 0) {
                    var records = world.Records;
                    for (int m = 0; m < ceilingMoves.Count; m++) {
                        var move = ceilingMoves[m];
                        var built = move.Built;
                        if (built?.View == null) continue;
                        var pos = built.View.transform.position;
                        built.View.transform.position = new Vector3(pos.x, move.NewElevation, pos.z);
                        built.Underside = move.NewUnderside;
                        for (int r = 0; r < records.Count; r++) {
                            var rec = records[r];
                            if (rec != null && rec.Role == owner.Role && rec.View == built.View) {
                                if (rec.HasBounds) {
                                    var b = rec.Bounds;
                                    rec.Bounds = new StationBox(b.X0, b.Y0, b.Z0 + move.DeltaElevation,
                                        b.X1, b.Y1, b.Z1 + move.DeltaElevation);
                                }
                                commit.UpdatedRecords.Add(rec);
                                break;
                            }
                        }
                    }
                }

                HashSet<string> committedIds = null;
                if (stagedItems != null && stagedItems.Count > 0) {
                    var roleRoot = world.RoleRoot(owner.Role);
                    committedIds = new HashSet<string>(StringComparer.Ordinal);
                    for (int i = 0; i < stagedItems.Count; i++) {
                        var item = stagedItems[i];
                        item.Built.View.transform.SetParent(roleRoot, false);
                        state.Modules.Add(item.Built);
                        if (!string.IsNullOrEmpty(item.Built.ModuleId)) state.ById[item.Built.ModuleId] = item.Built;
                        if (item.Built.CeilingHung) {
                            long col = StationLocalDeltaContext.PackColumn(item.Module.X, item.Module.Y);
                            if (!state.CeilingByColumn.TryGetValue(col, out var list)) {
                                state.CeilingByColumn[col] = list = new List<BuiltModule>(2);
                            }
                            list.Add(item.Built);
                        }
                        world.AddLocalRecord(item.Record, commit);
                        owner.OnLocalModuleCommitted(world, station, state, item.Module, item.Built.View);
                        if (!string.IsNullOrEmpty(item.Module.Id)) committedIds.Add(item.Module.Id);
                    }
                }
                state.Count = state.Modules.Count;
                if (committedIds != null && committedIds.Count > 0) {
                    owner.OnLocalCommitFinished(world, state, committedIds);
                }
            }

            public void Dispose() {
                if (committed || stagedItems == null) return;
                for (int i = 0; i < stagedItems.Count; i++) {
                    if (stagedItems[i]?.Built?.View != null) Destroy(stagedItems[i].Built.View);
                }
                stagedItems.Clear();
            }
        }

        protected readonly List<WorldState> states = new List<WorldState>();
        protected abstract string Group { get; }
        public abstract string Role { get; }

        /// <summary>The newest live world's state (null before a build).</summary>
        public WorldState Current {
            get {
                for (var i = states.Count - 1; i >= 0; i--) {
                    var state = states[i];
                    if (state.World != null && !state.World.IsDisposed && state.World.IsActivated) return state;
                }
                for (var i = states.Count - 1; i >= 0; i--) {
                    var state = states[i];
                    if (state.World != null && !state.World.IsDisposed) return state;
                }
                return null;
            }
        }

        protected WorldState StateOf(StationWorldView world) {
            for (var i = states.Count - 1; i >= 0; i--) {
                if (states[i].World == world) return states[i];
            }
            return null;
        }

        public int BuiltCount => Current?.Count ?? 0;

        public void Build(StationViewBuildContext context) {
            if (context == null) throw new ArgumentNullException(nameof(context));
            Purge();
            var state = new WorldState { World = context.World };
            states.Add(state);
            if (context.Catalogue == null) {
                context.ReportUnresolved("missing-asset", "renderer", Role, "No RuntimeCatalogue on the station host.");
                return;
            }
            var records = context.Document.Modules;
            var facts = new ModuleFacts[records.Count];
            for (int i = 0; i < facts.Length; i++) facts[i] = records[i].Facts;
            BuildGroup(context, facts, state);
        }

        /// <summary>Draw this renderer's own types out of the document's module list.</summary>
        protected abstract void BuildGroup(StationViewBuildContext context, ModuleFacts[] station, WorldState state);

        /// <summary>True when the saved type belongs to this renderer's group.</summary>
        protected bool Owns(string type) => StationModuleClaims.GroupOf(type) == Group;

        protected virtual bool IsLocalPrefabSupported(string type) => true;

        protected virtual bool UsesCeilingMountInLocal(ModuleFacts module) =>
            module.CeilingAnchored || StationFootprints.IsCeilingHung(module);

        protected virtual void ExpandLocalDirtyIds(
            StationLocalDeltaContext context, WorldState state,
            HashSet<string> removedIds, HashSet<string> dirtyIds) { }

        protected virtual void OnLocalModulesRetired(
            StationWorldView world, WorldState state, HashSet<string> retiredIds) { }

        protected virtual void OnLocalModuleCommitted(
            StationWorldView world, ModuleFacts[] station, WorldState state, ModuleFacts module, GameObject root) { }

        protected virtual void OnLocalCommitFinished(
            StationWorldView world, WorldState state, HashSet<string> committedIds) { }

        public virtual bool TryStageLocalDelta(
            StationLocalDeltaContext context,
            out IStationLocalRendererStage stage,
            out string fallbackReason) {
            var state = StateOf(context.World);
            if (state == null) {
                stage = null;
                fallbackReason = "no-group-state:" + Role;
                return false;
            }
            return TryStagePrefabGroupDelta(context, state, out stage, out fallbackReason);
        }

        protected bool TryStagePrefabGroupDelta(
            StationLocalDeltaContext context,
            WorldState state,
            out IStationLocalRendererStage stage,
            out string fallbackReason) =>
            TryStagePrefabGroupDeltaExcluding(context, state, null, out stage, out fallbackReason);

        protected bool TryStagePrefabGroupDeltaExcluding(
            StationLocalDeltaContext context,
            WorldState state,
            HashSet<string> excludeIds,
            out IStationLocalRendererStage stage,
            out string fallbackReason,
            bool retireExcludedInState = true) {
            stage = null;
            fallbackReason = null;

            var removedIds = new HashSet<string>(StringComparer.Ordinal);
            var dirtyIds = new HashSet<string>(StringComparer.Ordinal);
            HashSet<(int X, int Y, int Z)> touchedSurfaceCells = null;
            var delta = context.Delta;

            for (int i = 0; i < delta.RemovedModules.Count; i++) {
                var id = delta.RemovedModules[i];
                if (!context.PrevIndex.TryGetModule(id, out var oldMod) || oldMod == null) continue;
                if (StationSurfaceRules.IsSurface(oldMod.Type)) {
                    (touchedSurfaceCells ??= new HashSet<(int, int, int)>()).Add((oldMod.X, oldMod.Y, oldMod.Z));
                }
                if (excludeIds != null && excludeIds.Contains(id)) continue;
                if (!Owns(oldMod.Type)) continue;
                if (!IsLocalPrefabSupported(oldMod.Type)) {
                    fallbackReason = "local-module-family:" + oldMod.Type;
                    return false;
                }
                removedIds.Add(id);
            }
            for (int i = 0; i < delta.ChangedModules.Count; i++) {
                var mod = delta.ChangedModules[i];
                if (mod == null) continue;
                if (StationSurfaceRules.IsSurface(mod.Type)) {
                    (touchedSurfaceCells ??= new HashSet<(int, int, int)>()).Add((mod.X, mod.Y, mod.Z));
                    if (context.PrevIndex.TryGetModule(mod.Id, out var prevSurf) && prevSurf != null) {
                        touchedSurfaceCells.Add((prevSurf.X, prevSurf.Y, prevSurf.Z));
                    }
                }
                if (!Owns(mod.Type)) continue;
                if (excludeIds != null && excludeIds.Contains(mod.Id)) {
                    if (retireExcludedInState && state.ById.ContainsKey(mod.Id)) removedIds.Add(mod.Id);
                    continue;
                }
                if (!IsLocalPrefabSupported(mod.Type)) {
                    fallbackReason = "local-module-family:" + mod.Type;
                    return false;
                }
                dirtyIds.Add(mod.Id);
            }

            if (touchedSurfaceCells != null && touchedSurfaceCells.Count > 0) {
                int minX = int.MaxValue, maxX = int.MinValue;
                int minY = int.MaxValue, maxY = int.MinValue;
                int minZ = int.MaxValue, maxZ = int.MinValue;
                foreach (var c in touchedSurfaceCells) {
                    if (c.X < minX) minX = c.X;
                    if (c.X > maxX) maxX = c.X;
                    if (c.Y < minY) minY = c.Y;
                    if (c.Y > maxY) maxY = c.Y;
                    if (c.Z < minZ) minZ = c.Z;
                    if (c.Z > maxZ) maxZ = c.Z;
                }
                const int Margin = 8;
                int bMinX = minX - Margin, bMaxX = maxX + Margin;
                int bMinY = minY - Margin, bMaxY = maxY + Margin;
                foreach (var ownedType in StationModuleClaims.TypesOf(Group)) {
                    if (!IsLocalPrefabSupported(ownedType)) continue;
                    var list = context.NextIndex.ModulesOfType(ownedType);
                    for (int i = 0; i < list.Count; i++) {
                        var m = list[i];
                        if (m == null) continue;
                        if (m.Z < minZ || m.Z > maxZ || m.X < bMinX || m.X > bMaxX || m.Y < bMinY || m.Y > bMaxY) continue;
                        if (removedIds.Contains(m.Id) || dirtyIds.Contains(m.Id)) continue;
                        if (excludeIds != null && excludeIds.Contains(m.Id)) continue;
                        if (StationOutdoorSurfaceLift.OverlapsAnyCell(m.Facts, m, touchedSurfaceCells)) {
                            dirtyIds.Add(m.Id);
                        }
                    }
                }
            }

            ExpandLocalDirtyIds(context, state, removedIds, dirtyIds);

            int storeyHeight = Math.Max(1, context.NextDocument.StoreyHeight);
            List<StagedCeilingMove> ceilingMoves = null;
            if (context.CeilingSupportChanged && state.CeilingByColumn.Count > 0) {
                var mounts = context.GetNextCeilingMounts();
                foreach (long col in context.TouchedCeilingColumns) {
                    if (!state.CeilingByColumn.TryGetValue(col, out var list)) continue;
                    for (int i = 0; i < list.Count; i++) {
                        var built = list[i];
                        if (built == null || built.View == null) continue;
                        if (excludeIds != null && excludeIds.Contains(built.ModuleId)) continue;
                        if (removedIds.Contains(built.ModuleId) || dirtyIds.Contains(built.ModuleId)) continue;
                        if (!context.NextIndex.TryGetModule(built.ModuleId, out var modRecord) || modRecord == null) continue;
                        var mount = mounts.Resolve(modRecord.Facts, StationCeilingMounts.FallbackFor(modRecord.Facts, context.NextDocument));
                        if (Math.Abs(mount.Underside - built.Underside) <= 1e-5) continue;
                        float oldY = built.View.transform.position.y;
                        float newY = built.MeasuredAttach
                        ? (float)mount.Underside - StationCeilingMounts.CeilingMountClearance - built.AttachHeight
                        : oldY;
                        (ceilingMoves ??= new List<StagedCeilingMove>()).Add(
                            new StagedCeilingMove(built, newY, newY - oldY, mount.Underside));
                    }
                }
            }

            if (removedIds.Count == 0 && dirtyIds.Count == 0 && ceilingMoves == null) return true;

            var catalogue = context.World.Catalogue;
            if (dirtyIds.Count > 0 && catalogue == null) {
                fallbackReason = "no-catalogue:" + Role;
                return false;
            }

            var retiredIds = new HashSet<string>(removedIds, StringComparer.Ordinal);
            List<StagedPlacedItem> stagedItems = null;
            var station = dirtyIds.Count > 0
                ? (Owns("tv") ? context.GetNextFactsOfTypes("tv") : Array.Empty<ModuleFacts>())
                : null;
            var grid = StationLevelGrid.FromDocument(context.NextDocument);

            try {
                foreach (var id in dirtyIds) {
                    retiredIds.Add(id);
                    if (!context.NextIndex.TryGetModule(id, out var modRecord) || modRecord == null || !Owns(modRecord.Type)) continue;
                    var module = modRecord.Facts;
                    var visual = ModuleViews.Resolve(module, station, catalogue, context.NextDocument?.City);
                    if (visual.Kind == ModuleViewKind.None) continue;
                    if (!visual.HasModel) {
                        context.ReportUnresolved("module-group", module.Type, module.Id,
                            "unresolved:" + (visual.Detail.Length > 0 ? visual.Detail : "no-view"));
                        continue;
                    }
                    if (!catalogue.TryGet(visual.Key, out var entry) || entry.prefab == null) {
                        context.ReportUnresolved("module-group", module.Type, module.Id, "unresolved:no-prefab:" + visual.Key);
                        continue;
                    }

                    var go = UnityEngine.Object.Instantiate(entry.prefab, context.StagingRoot, false);
                    StationCommonMaterials.UpgradePrefabHierarchy(go, entry.prefab.name);
                    go.name = (string.IsNullOrEmpty(module.Id) ? "module" : module.Id) + " " + module.Type;
                    StationEditTrace.AddInstantiatedPrefab();

                    BuiltModule built;
                    StationViewRecord viewRecord;
                    if (UsesCeilingMountInLocal(module)) {
                        var mount = context.GetNextCeilingMounts().Resolve(module, StationCeilingMounts.FallbackFor(module, context.NextDocument));
                        var rotation = ModulePlacement.Rotation(module);
                        var pivot = Pivot(module, entry);
                        bool measured = TryAttachHeight(entry, visual.Key, out float attach);
                        float elevation = measured
                    ? (float)mount.Underside - StationCeilingMounts.CeilingMountClearance - attach
                    : pivot.y;
                        go.transform.SetPositionAndRotation(new Vector3(pivot.x, elevation, pivot.z), rotation);
                        var bands = StationModuleLevels.Of(module, grid);
                        int levelMin = bands.Length > 0 ? bands[0] : StationModuleLevels.Band(grid, module.Z);
                        int levelMax = bands.Length > 0 ? bands[bands.Length - 1] : levelMin;
                        bool hasBounds = TryDocumentBounds(go.transform, context.World.Root, out var bounds);
                        built = new BuiltModule {
                            ModuleId = module.Id, Type = module.Type, View = go, Key = visual.Key,
                            CeilingHung = true, MeasuredAttach = measured, AttachHeight = attach, Underside = mount.Underside,
                        };
                        viewRecord = new StationViewRecord {
                            Role = Role, ModuleId = module.Id, Part = "ceiling-fixture", View = go,
                            Bounds = hasBounds ? bounds : BoxOf(module), HasBounds = true,
                            LevelMin = levelMin, LevelMax = levelMax, LevelBands = bands,
                        };
                    } else if (module.Type == "court" || module.Type == "building") {
                        go.transform.SetPositionAndRotation(ModulePlacement.Resolve(modRecord, entry, context.NextIndex), ModulePlacement.Rotation(module));
                        int band = StationModuleLevels.Band(grid, module.Z);
                        bool hasBounds = TryDocumentBounds(go.transform, context.World.Root, out var bounds);
                        built = new BuiltModule { ModuleId = module.Id, Type = module.Type, View = go, Key = visual.Key };
                        viewRecord = new StationViewRecord {
                            Role = Role, ModuleId = module.Id, Part = visual.Key, View = go,
                            Bounds = hasBounds ? bounds : default, HasBounds = hasBounds,
                            LevelMin = band, LevelMax = band, LevelBands = new[] { band },
                        };
                    } else {
                        go.transform.SetPositionAndRotation(ModulePlacement.Resolve(modRecord, entry, context.NextIndex), ModulePlacement.Rotation(module));
                        built = new BuiltModule { ModuleId = module.Id, Type = module.Type, View = go, Key = visual.Key };
                        viewRecord = new StationViewRecord {
                            Role = Role, ModuleId = module.Id, View = go,
                            LevelMin = module.Z, LevelMax = module.Z + 1,
                        };
                    }
                    (stagedItems ??= new List<StagedPlacedItem>()).Add(new StagedPlacedItem {
                        Module = module, Built = built, Record = viewRecord,
                    });
                }
                stage = new StagedPrefabGroupDelta(this, state, station, retiredIds, ceilingMoves, stagedItems);
                return true;
            } catch {
                if (stagedItems != null) {
                    for (int i = 0; i < stagedItems.Count; i++) {
                        if (stagedItems[i]?.Built?.View != null) Destroy(stagedItems[i].Built.View);
                    }
                }
                throw;
            }
        }

        /// <summary>
        /// Resolve one module's catalogue entry; returns false and reports why not.
        /// A **deliberate** no-view (the second half of a 电视 pair, whose partner draws
        /// the shared housing) returns false with a null diagnostic: it is the design,
        /// not a gap, and the binding report must keep it on the `deliberate:` side.
        /// </summary>
        protected bool TryResolve(StationViewBuildContext context, ModuleFacts module, IReadOnlyList<ModuleFacts> station,
            out RuntimeCatalogue.Entry entry, out string key, out string diagnostic) {
            entry = null;
            key = null;
            diagnostic = null;
            var visual = ModuleViews.Resolve(module, station, context.Catalogue, context.Document?.City);
            if (visual.Kind == ModuleViewKind.None) return false;
            if (!visual.HasModel) {
                diagnostic = "unresolved:" + (visual.Detail.Length > 0 ? visual.Detail : "no-view");
                return false;
            }
            if (!context.Catalogue.TryGet(visual.Key, out entry) || entry.prefab == null) {
                diagnostic = "unresolved:no-prefab:" + visual.Key;
                return false;
            }
            key = visual.Key;
            return true;
        }

        /// <summary>
        /// The root pivot for a module: the shared cell-centre placement, moved to the run
        /// centre for a module wider or deeper than one cell. The source pivots a run at
        /// `mod.x + .5 + rotateLocal(rot, (w-1)/2, 0)`, so a two-cell billboard must not be
        /// dropped half a cell to the side.
        /// </summary>
        protected static Vector3 Pivot(ModuleFacts module, RuntimeCatalogue.Entry entry) =>
            ModulePlacement.Position(module, entry) + StationCoordinates.Point(RunCentreOffset(module));

        static Vector3 RunCentreOffset(ModuleFacts module) => ModulePlacement.RunCentre(module);

        /// <summary>Instantiate a prefab at the module's pivot and register it for picking.</summary>
        protected BuiltModule Place(StationViewBuildContext context, ModuleFacts module, RuntimeCatalogue.Entry entry,
            string key, WorldState state, string part = "") {
            var parent = context.RoleRoot(Role);
            var go = UnityEngine.Object.Instantiate(entry.prefab, parent, false);
            StationCommonMaterials.UpgradePrefabHierarchy(go, entry.prefab.name);
            go.name = (string.IsNullOrEmpty(module.Id) ? "module" : module.Id) + " " + module.Type;
            go.transform.SetPositionAndRotation(ModulePlacement.Resolve(context.Index.GetModule(module.Id), entry, context.Index), ModulePlacement.Rotation(module));
            context.World.RegisterModule(Role, module.Id, go, part, null, module.Z, module.Z + 1);
            var built = new BuiltModule { ModuleId = module.Id, Type = module.Type, View = go, Key = key };
            state.Modules.Add(built);
            if (!string.IsNullOrEmpty(module.Id)) state.ById[module.Id] = built;
            state.Count++;
            return built;
        }

        /// <summary>
        /// The prefab's own attachment point — the top of its rendered geometry, in prefab
        /// space — measured once per catalogue key. A hung piece has to be aligned by this
        /// rather than by the catalogue's group offset (RCA 15 §1).
        /// </summary>
        readonly Dictionary<string, float> attachHeights = new Dictionary<string, float>(StringComparer.Ordinal);

        protected bool PlaceCeilingFixture(StationViewBuildContext context, ModuleFacts module, ModuleFacts[] station,
            WorldState state, StationCeilingMounts mounts, int storeyHeight,
            Action<ModuleFacts, StationCeilingMounts.Mount, StationBox, bool> placed = null) {
            if (!TryResolve(context, module, station, out var entry, out var key, out var diagnostic)) {
                if (diagnostic != null) context.ReportUnresolved("module-group", module.Type, module.Id, diagnostic);
                return true;
            }
            var mount = mounts.Resolve(module, StationCeilingMounts.FallbackFor(module, context.Document));
            var parent = context.RoleRoot(Role);
            var go = UnityEngine.Object.Instantiate(entry.prefab, parent, false);
            StationCommonMaterials.UpgradePrefabHierarchy(go, entry.prefab.name);
            go.name = (string.IsNullOrEmpty(module.Id) ? "module" : module.Id) + " " + module.Type;
            // The shared pivot rotates the rectangular prefab into its saved light orientation.
            var rotation = ModulePlacement.Rotation(module);
            var pivot = Pivot(module, entry);
            float attach;
            bool measured = TryAttachHeight(entry, key, out attach);
            float elevation = pivot.y;
            if (measured) {
                elevation = (float)mount.Underside - StationCeilingMounts.CeilingMountClearance - attach;
            } else {
                context.ReportUnresolved("ceiling-fixture-bounds", module.Type, module.Id,
                    "the prefab exposes no readable mesh bounds, so its attachment point cannot be aligned to " +
                    mount.Underside.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture) +
                    " m; the catalogue offset is used unchanged.");
            }
            go.transform.SetPositionAndRotation(new Vector3(pivot.x, elevation, pivot.z), rotation);
            var built = new BuiltModule {
                ModuleId = module.Id, Type = module.Type, View = go, Key = key,
                CeilingHung = true, MeasuredAttach = measured, AttachHeight = attach, Underside = mount.Underside,
            };
            state.Modules.Add(built);
            if (!string.IsNullOrEmpty(module.Id)) state.ById[module.Id] = built;
            long col = StationLocalDeltaContext.PackColumn(module.X, module.Y);
            if (!state.CeilingByColumn.TryGetValue(col, out var colList)) {
                state.CeilingByColumn[col] = colList = new List<BuiltModule>(2);
            }
            colList.Add(built);
            state.Count++;
            var grid = StationLevelGrid.FromDocument(context.Document);
            var bands = StationModuleLevels.Of(module, grid);
            int levelMin = bands.Length > 0 ? bands[0] : StationModuleLevels.Band(grid, module.Z);
            int levelMax = bands.Length > 0 ? bands[bands.Length - 1] : levelMin;
            bool hasBounds = TryDocumentBounds(go.transform, context.Root, out var bounds);
            if (hasBounds) {
                context.World.RegisterModule(Role, module.Id, go, "ceiling-fixture", bounds, levelMin, levelMax, bands);
            } else {
                context.World.RegisterModule(Role, module.Id, go, "ceiling-fixture", BoxOf(module), levelMin, levelMax, bands);
            }
            StationCeilingMounts.Trace(module.Id,
                "saved z=" + module.Z + " ceilingAnchored=" + module.CeilingAnchored + " support=" + mount.SupportName +
                " local=" + mount.Local.ToString("0.###", CultureInfo.InvariantCulture) +
                " underside=" + mount.Underside.ToString("0.###", CultureInfo.InvariantCulture) +
                " attach=" + attach.ToString("0.###", CultureInfo.InvariantCulture) +
                " rootElevation=" + elevation.ToString("0.###", CultureInfo.InvariantCulture) +
                " bands=" + string.Join(",", bands) + " key=" + key);
            placed?.Invoke(module, mount, hasBounds ? bounds : BoxOf(module), hasBounds);
            return true;
        }

        /// <summary>The prefab's attachment point: the top of its geometry in prefab space.</summary>
        protected bool TryAttachHeight(RuntimeCatalogue.Entry entry, string key, out float attach) {
            attach = 0f;
            if (!string.IsNullOrEmpty(key) && attachHeights.TryGetValue(key, out attach)) return true;
            if (entry?.prefab == null) return false;
            if (!OpeningModuleViews.MeshBoundsIn(entry.prefab.transform, entry.prefab.transform, out var bounds)) return false;
            attach = bounds.max.y;
            if (!string.IsNullOrEmpty(key)) attachHeights[key] = attach;
            return true;
        }


        /// <summary>Document-axis bounds of one module, for records that carry a box.</summary>
        protected static StationBox BoxOf(ModuleFacts module) {
            float width = Mathf.Max(1f, module.Width);
            float depth = Mathf.Max(1f, module.Depth);
            return new StationBox(
                module.X, module.Y, module.Z,
                module.X + width, module.Y + depth, module.Z + 1f);
        }

        /// <summary>
        /// The rendered document box of a placed instance, measured from the mesh bounds
        /// of its parts. <see cref="MeshFilter.sharedMesh"/> is read rather than
        /// <c>Renderer.bounds</c> so it is valid while the staged world root is still
        /// inactive (RCA 14 §2.3 asks for bounds from actual vertices).
        /// </summary>
        protected static bool TryDocumentBounds(Transform content, Transform root, out StationBox bounds) {
            bounds = default;
            if (!OpeningModuleViews.MeshBoundsIn(content, root, out var local)) return false;
            var min = new Vector3(float.MaxValue, float.MaxValue, float.MaxValue);
            var max = new Vector3(float.MinValue, float.MinValue, float.MinValue);
            for (int corner = 0; corner < 8; corner++) {
                var point = new Vector3(
                    (corner & 1) == 0 ? local.min.x : local.max.x,
                    (corner & 2) == 0 ? local.min.y : local.max.y,
                    (corner & 4) == 0 ? local.min.z : local.max.z);
                var document = StationCoordinates.WorldToDocument(root.TransformPoint(point));
                min = Vector3.Min(min, document);
                max = Vector3.Max(max, document);
            }
            bounds = new StationBox(min.x, min.y, min.z, max.x, max.y, max.z);
            return !bounds.IsEmpty;
        }

        /// <summary>Drop the states of worlds that are already disposed; never a live one.</summary>
        protected void Purge() {
            for (int i = states.Count - 1; i >= 0; i--) {
                var state = states[i];
                if (state.World != null && !state.World.IsDisposed) continue;
                foreach (var mesh in state.Meshes) if (mesh) Destroy(mesh);
                foreach (var material in state.Materials) if (material) Destroy(material);
                foreach (var texture in state.Textures) if (texture) Destroy(texture);
                if (state.Finishes != null) {
                    state.Finishes.Dispose();
                    state.Finishes = null;
                }
                if (state.RailSignals != null) {
                    state.RailSignals.Dispose();
                    state.RailSignals = null;
                }
                if (state.TrafficLights != null) {
                    state.TrafficLights.Dispose();
                    state.TrafficLights = null;
                }
                if (state.StreetVehicles != null) {
                    state.StreetVehicles.Dispose();
                    state.StreetVehicles = null;
                }
                state.Meshes.Clear();
                state.Materials.Clear();
                state.Textures.Clear();
                state.TvmMaterials.Clear();
                state.TvmMarquees.Clear();
                state.Modules.Clear();
                state.ById.Clear();
                state.CeilingByColumn.Clear();
                states.RemoveAt(i);
            }
        }

        public virtual void Release() {
            // Plan 16 §5.3: a world's street-artwork scope is released with the world that
            // owns it. `StationWorldView.Dispose` marks the world disposed before calling
            // this, so only the world going away is touched; the staged candidate the host
            // is still building keeps its own scope. This also covers an EditMode/test world
            // that was never activated, whose `OnDestroy` Unity does not call.
            for (int i = states.Count - 1; i >= 0; i--) {
                var state = states[i];
                if (state.World != null && !state.World.IsDisposed) continue;
                if (state.Faces != null) {
                    try { StationExitArtwork.ReleaseScope(state.Faces); } catch (Exception) { /* teardown must not block the next station */ }
                    state.Faces = null;
                }
                if (state.Calligraphy != null) {
                    try { StationCalligraphyArtwork.ReleaseScope(state.Calligraphy); } catch (Exception) { /* teardown must not block the next station */ }
                    state.Calligraphy = null;
                }
                if (state.Displays != null) {
                    try { StationDisplayArtwork.ReleaseScope(state.Displays); } catch (Exception) { /* teardown must not block the next station */ }
                    state.Displays = null;
                }
                if (state.RailSignals != null) {
                    try { state.RailSignals.Dispose(); } catch (Exception) { /* teardown must not block the next station */ }
                    state.RailSignals = null;
                }
                if (state.TrafficLights != null) {
                    try { state.TrafficLights.Dispose(); } catch (Exception) { /* teardown must not block the next station */ }
                    state.TrafficLights = null;
                }
            }
            Purge();
        }

        protected static void Destroy(UnityEngine.Object value) {
            if (!value) return;
            if (Application.isPlaying) UnityEngine.Object.Destroy(value);
            else UnityEngine.Object.DestroyImmediate(value);
        }
    }

    /// <summary>
    /// GPU-instanced paving chunk batch (`lawn` / `sidewalk`): holds a single shared prefab mesh
    /// plus per-tile world transforms instead of duplicating tile geometry via `Mesh.CombineMeshes`.
    /// A zero-triangle proxy `MeshRenderer` on the same GameObject lets `StationVisibilityTarget`
    /// drive visibility (`enabled`) and Base/Ghost/Clear/Section materials unchanged.
    /// </summary>
    public sealed class StationInstancedSurfaceBatch : MonoBehaviour {
        internal const int MaxInstancesPerDraw = 1023;

        public Mesh SharedMesh;
        public Mesh MidDetailMesh;
        public float MidDetailDistance;
        public float MaxDrawDistance;
        public bool SkipWhenOtherLevel;
        public bool SkipOnLowDetail;
        public int SubmeshIndex;
        public MeshRenderer ProxyRenderer;
        public UnityEngine.Rendering.ShadowCastingMode ShadowCasting = UnityEngine.Rendering.ShadowCastingMode.Off;
        public bool FollowTransformOffset;
        [NonSerialized] public Bounds WorldBounds;
        [NonSerialized] internal int LastMeshLod = -1;
        [NonSerialized] internal int LastLodViewVersion = -1;
        [NonSerialized] internal bool LastLodOtherLevel;
        [NonSerialized] internal Vector3 LastLodOffset;
        [NonSerialized] internal GameObject CachedGameObject;
        [NonSerialized] internal Transform CachedTransform;
        [NonSerialized] internal Material LastCheckedMaterial;
        [NonSerialized] internal Mesh LastCheckedMesh;
        [NonSerialized] internal bool CachedUseMeshLods;
        [NonSerialized] internal float CachedInstanceSize = -1f;
        [NonSerialized] StationVisibilityTarget cachedVisibilityTarget;

        void Awake() {
            CachedGameObject = gameObject;
            CachedTransform = transform;
        }

        void RefreshCachedHandles() {
            CachedGameObject = gameObject;
            CachedTransform = transform;
            LastCheckedMesh = SharedMesh;
            CachedUseMeshLods = SharedMesh != null && SharedMesh.lodCount > 1;
            CachedInstanceSize = (SharedMesh != null && Matrices != null && Matrices.Length > 0)
                ? StationPrefabMeshTemplate.TransformBounds(SharedMesh.bounds, Matrices[0]).size.magnitude
                : -1f;
            LastCheckedMaterial = null;
            if (ProxyRenderer != null) {
                var mat = ProxyRenderer.sharedMaterial;
                if (mat != null) {
                    if (!mat.enableInstancing) mat.enableInstancing = true;
                    LastCheckedMaterial = mat;
                }
            }
        }

        internal StationVisibilityTarget ResolveVisibilityTarget() {
            if (cachedVisibilityTarget != null) return cachedVisibilityTarget;
            if (FollowTransformOffset) return null;
            cachedVisibilityTarget = GetComponentInParent<StationVisibilityTarget>(true);
            return cachedVisibilityTarget;
        }
        [NonSerialized] public int LastGlobalSubmitFrame = -1;
        [NonSerialized] public Matrix4x4[] Matrices = Array.Empty<Matrix4x4>();
        [NonSerialized] public Matrix4x4[][] DrawSlices = Array.Empty<Matrix4x4[]>();
        [NonSerialized] public int[] SourceStart = Array.Empty<int>();
        [NonSerialized] public int[] SourceCount = Array.Empty<int>();
        [NonSerialized] HashSet<int> hiddenSources;
        [NonSerialized] Matrix4x4[][] offsetSlices;
        [NonSerialized] Vector3 appliedOffset;
        [NonSerialized] bool hasAppliedOffset;

        public void ConfigureMatrices(
            Mesh sharedMesh,
            int submeshIndex,
            MeshRenderer proxyRenderer,
            List<Matrix4x4> matrices,
            bool followTransformOffset) {
            SharedMesh = sharedMesh;
            LastMeshLod = LastLodViewVersion = -1;
            LastLodOtherLevel = false;
            SubmeshIndex = submeshIndex;
            ProxyRenderer = proxyRenderer;
            FollowTransformOffset = followTransformOffset;
            hiddenSources = null;
            offsetSlices = null;
            hasAppliedOffset = false;
            SourceStart = Array.Empty<int>();
            SourceCount = Array.Empty<int>();
            int n = matrices != null ? matrices.Count : 0;
            if (n == 0) {
                Matrices = Array.Empty<Matrix4x4>();
                DrawSlices = Array.Empty<Matrix4x4[]>();
                WorldBounds = default;
                RefreshCachedHandles();
                return;
            }
            Matrices = matrices.ToArray();
            if (sharedMesh != null) {
                var localBounds = sharedMesh.bounds;
                var wb = StationPrefabMeshTemplate.TransformBounds(localBounds, Matrices[0]);
                for (int i = 1; i < n; i++) {
                    wb.Encapsulate(StationPrefabMeshTemplate.TransformBounds(localBounds, Matrices[i]));
                }
                WorldBounds = wb;
            } else {
                WorldBounds = default;
            }
            RefreshCachedHandles();
            RebuildDrawSlices();
        }

        /// <summary>
        /// Configure a visual-only distance-culled 3D lawn grass chunk with Close/Mid LOD meshes.
        /// </summary>
        public void ConfigureGrass(
            Mesh closeMesh,
            Mesh midMesh,
            MeshRenderer proxyRenderer,
            Bounds worldBounds,
            List<Matrix4x4> matrices) {
            SharedMesh = closeMesh;
            MidDetailMesh = midMesh;
            MidDetailDistance = StationLawnGrass.CloseLodDistance;
            MaxDrawDistance = StationLawnGrass.HighMaxDrawDistance;
            SkipWhenOtherLevel = true;
            SkipOnLowDetail = true;
            LastMeshLod = LastLodViewVersion = -1;
            LastLodOtherLevel = false;
            SubmeshIndex = 0;
            ProxyRenderer = proxyRenderer;
            FollowTransformOffset = false;
            WorldBounds = worldBounds;
            hiddenSources = null;
            offsetSlices = null;
            hasAppliedOffset = false;
            SourceStart = Array.Empty<int>();
            SourceCount = Array.Empty<int>();
            int n = matrices != null ? matrices.Count : 0;
            if (n == 0) {
                Matrices = Array.Empty<Matrix4x4>();
                DrawSlices = Array.Empty<Matrix4x4[]>();
                RefreshCachedHandles();
                return;
            }
            Matrices = matrices.ToArray();
            RefreshCachedHandles();
            RebuildDrawSlices();
        }

        public Matrix4x4[][] ResolveDrawSlices() {
            if (!FollowTransformOffset || DrawSlices == null || DrawSlices.Length == 0) return DrawSlices;
            var tr = CachedTransform != null ? CachedTransform : (CachedTransform = transform);
            var pos = tr.position;
            if (hasAppliedOffset && pos == appliedOffset && offsetSlices != null) return offsetSlices;
            if (offsetSlices == null || offsetSlices.Length != DrawSlices.Length) {
                offsetSlices = new Matrix4x4[DrawSlices.Length][];
            }
            for (int s = 0; s < DrawSlices.Length; s++) {
                var src = DrawSlices[s];
                if (src == null) { offsetSlices[s] = null; continue; }
                var dst = offsetSlices[s];
                if (dst == null || dst.Length != src.Length) {
                    dst = new Matrix4x4[src.Length];
                    offsetSlices[s] = dst;
                }
                for (int i = 0; i < src.Length; i++) {
                    var m = src[i];
                    m.m03 += pos.x;
                    m.m13 += pos.y;
                    m.m23 += pos.z;
                    dst[i] = m;
                }
            }
            appliedOffset = pos;
            hasAppliedOffset = true;
            return offsetSlices;
        }

        public void Configure(
            Mesh sharedMesh,
            int submeshIndex,
            MeshRenderer proxyRenderer,
            Bounds worldBounds,
            List<CombineInstance> instances,
            int sourceCount,
            List<int> instanceSources) {
            SharedMesh = sharedMesh;
            LastMeshLod = LastLodViewVersion = -1;
            LastLodOtherLevel = false;
            SubmeshIndex = submeshIndex;
            ProxyRenderer = proxyRenderer;
            WorldBounds = worldBounds;
            hiddenSources = null;
            offsetSlices = null;
            hasAppliedOffset = false;
            int n = instances != null ? instances.Count : 0;
            if (n == 0) {
                Matrices = Array.Empty<Matrix4x4>();
                DrawSlices = Array.Empty<Matrix4x4[]>();
                SourceStart = Array.Empty<int>();
                SourceCount = Array.Empty<int>();
                RefreshCachedHandles();
                return;
            }
            Matrices = new Matrix4x4[n];
            for (int i = 0; i < n; i++) Matrices[i] = instances[i].transform;
            SourceStart = new int[Math.Max(0, sourceCount)];
            SourceCount = new int[Math.Max(0, sourceCount)];
            for (int i = 0; i < SourceStart.Length; i++) SourceStart[i] = -1;
            if (instanceSources != null) {
                for (int i = 0; i < n && i < instanceSources.Count; i++) {
                    int src = instanceSources[i];
                    if (src < 0 || src >= SourceStart.Length) continue;
                    if (SourceStart[src] < 0) SourceStart[src] = i;
                    SourceCount[src]++;
                }
            }
            RefreshCachedHandles();
            RebuildDrawSlices();
        }

        public void HideSource(int sourceIndex) {
            if (sourceIndex < 0 || sourceIndex >= SourceStart.Length) return;
            if ((hiddenSources ??= new HashSet<int>()).Add(sourceIndex)) RebuildDrawSlices();
        }

        public void HideSources(IReadOnlyList<int> sourceIndices) {
            if (sourceIndices == null || sourceIndices.Count == 0) return;
            bool changed = false;
            var set = hiddenSources ??= new HashSet<int>();
            for (int i = 0; i < sourceIndices.Count; i++) {
                int sourceIndex = sourceIndices[i];
                if (sourceIndex < 0 || sourceIndex >= SourceStart.Length) continue;
                if (set.Add(sourceIndex)) changed = true;
            }
            if (changed) RebuildDrawSlices();
        }

        public void UnhideSource(int sourceIndex) {
            if (hiddenSources != null && hiddenSources.Remove(sourceIndex)) RebuildDrawSlices();
        }

        public void UnhideSources(IReadOnlyList<int> sourceIndices) {
            if (hiddenSources == null || sourceIndices == null || sourceIndices.Count == 0) return;
            bool changed = false;
            for (int i = 0; i < sourceIndices.Count; i++) {
                if (hiddenSources.Remove(sourceIndices[i])) changed = true;
            }
            if (changed) RebuildDrawSlices();
        }

        void RebuildDrawSlices() {
            int n = Matrices != null ? Matrices.Length : 0;
            if (n == 0) {
                DrawSlices = Array.Empty<Matrix4x4[]>();
                return;
            }
            if (hiddenSources == null || hiddenSources.Count == 0) {
                if (n <= MaxInstancesPerDraw) {
                    DrawSlices = new[] { Matrices };
                } else {
                    int sliceCount = (n + MaxInstancesPerDraw - 1) / MaxInstancesPerDraw;
                    DrawSlices = new Matrix4x4[sliceCount][];
                    for (int s = 0; s < sliceCount; s++) {
                        int offset = s * MaxInstancesPerDraw;
                        int len = Math.Min(MaxInstancesPerDraw, n - offset);
                        var slice = new Matrix4x4[len];
                        Array.Copy(Matrices, offset, slice, 0, len);
                        DrawSlices[s] = slice;
                    }
                }
                return;
            }
            var visible = new List<Matrix4x4>(n);
            var skip = new bool[n];
            foreach (var src in hiddenSources) {
                if (src < 0 || src >= SourceStart.Length) continue;
                int start = SourceStart[src];
                int count = SourceCount[src];
                for (int k = 0; k < count && start + k < n; k++) {
                    if (start + k >= 0) skip[start + k] = true;
                }
            }
            for (int i = 0; i < n; i++) {
                if (!skip[i]) visible.Add(Matrices[i]);
            }
            int vn = visible.Count;
            if (vn == 0) {
                DrawSlices = Array.Empty<Matrix4x4[]>();
                return;
            }
            int vSlices = (vn + MaxInstancesPerDraw - 1) / MaxInstancesPerDraw;
            DrawSlices = new Matrix4x4[vSlices][];
            for (int s = 0; s < vSlices; s++) {
                int offset = s * MaxInstancesPerDraw;
                int len = Math.Min(MaxInstancesPerDraw, vn - offset);
                var slice = new Matrix4x4[len];
                visible.CopyTo(offset, slice, 0, len);
                DrawSlices[s] = slice;
            }
        }

        public bool TryGetSourceRange(int sourceIndex, out int start, out int count) {
            if (sourceIndex >= 0 && sourceIndex < SourceStart.Length && SourceCount[sourceIndex] > 0) {
                start = SourceStart[sourceIndex];
                count = SourceCount[sourceIndex];
                return true;
            }
            start = 0;
            count = 0;
            return false;
        }
    }

    /// <summary>Submits all active/enabled <see cref="StationInstancedSurfaceBatch"/> chunks for one station world.</summary>
    public sealed class StationInstancedSurfaceDrawer : MonoBehaviour {
        public const float FrustumCullMargin = 0.25f;

        readonly struct DrawBucketKey : IEquatable<DrawBucketKey> {
            public readonly Mesh Mesh;
            public readonly Material Material;
            public readonly int SubmeshIndex;
            public readonly int Layer;
            public readonly UnityEngine.Rendering.ShadowCastingMode ShadowMode;
            public readonly int Hash;

            public DrawBucketKey(Mesh mesh, int submeshIndex, Material material, int layer,
                UnityEngine.Rendering.ShadowCastingMode shadowMode) {
                Mesh = mesh;
                SubmeshIndex = submeshIndex;
                Material = material;
                Layer = layer;
                ShadowMode = shadowMode;
                unchecked {
                    int h = System.Runtime.CompilerServices.RuntimeHelpers.GetHashCode(mesh);
                    h = (h * 397) ^ System.Runtime.CompilerServices.RuntimeHelpers.GetHashCode(material);
                    h = (h * 397) ^ (submeshIndex << 16) ^ (layer << 8) ^ ((int)shadowMode << 4);
                    Hash = h;
                }
            }

            public bool Equals(DrawBucketKey other) =>
                ReferenceEquals(Mesh, other.Mesh) &&
                ReferenceEquals(Material, other.Material) &&
                SubmeshIndex == other.SubmeshIndex &&
                Layer == other.Layer &&
                ShadowMode == other.ShadowMode;

            public override bool Equals(object obj) => obj is DrawBucketKey other && Equals(other);
            public override int GetHashCode() => Hash;
        }

        sealed class DrawBucket {
            public DrawBucketKey Key;
            public readonly List<Matrix4x4[]> Slices = new List<Matrix4x4[]>(8);
            public Bounds WorldBounds;
            public bool HasBounds;
            public int TotalInstances;

            public void Reset(in DrawBucketKey key) {
                Key = key;
                Slices.Clear();
                HasBounds = false;
                TotalInstances = 0;
            }
        }

        readonly List<StationInstancedSurfaceBatch> batches = new List<StationInstancedSurfaceBatch>();
        static readonly int GrassFadeId = Shader.PropertyToID("_StationGrassFade");
        readonly Plane[] frustumPlanes = new Plane[6];
        readonly Dictionary<DrawBucketKey, DrawBucket> coalesceMap = new Dictionary<DrawBucketKey, DrawBucket>(256);
        readonly List<DrawBucket> activeBuckets = new List<DrawBucket>(256);
        readonly List<DrawBucket> bucketPool = new List<DrawBucket>(256);
        Matrix4x4[] coalesceScratch;
        MaterialPropertyBlock propertyBlock;
        bool hasFrustumPlanes;
        static readonly List<StationInstancedSurfaceDrawer> ActiveDrawerList = new List<StationInstancedSurfaceDrawer>(4);
        public static IReadOnlyList<StationInstancedSurfaceDrawer> ActiveDrawers => ActiveDrawerList;

        void OnEnable() {
            if (!ActiveDrawerList.Contains(this)) ActiveDrawerList.Add(this);
        }

        void OnDisable() {
            ActiveDrawerList.Remove(this);
        }

        void OnDestroy() {
            ActiveDrawerList.Remove(this);
        }

        public bool PauseDuringExplodedView = true;

        public int BatchCount => batches.Count;
        public int LastSubmittedBatches { get; private set; }
        public int LastSubmittedDrawCalls { get; private set; }
        public int LastFrustumCulledBatches { get; private set; }

        public static StationInstancedSurfaceDrawer EnsureFor(Transform worldRoot) {
            if (worldRoot == null) return null;
            var drawer = worldRoot.GetComponent<StationInstancedSurfaceDrawer>() ??
                worldRoot.gameObject.AddComponent<StationInstancedSurfaceDrawer>();
            if (drawer != null && !ActiveDrawerList.Contains(drawer)) {
                ActiveDrawerList.Add(drawer);
            }
            return drawer;
        }

        public void Add(StationInstancedSurfaceBatch batch) {
            if (batch == null) return;
            batches.Add(batch);
            if (!ActiveDrawerList.Contains(this)) ActiveDrawerList.Add(this);
        }

        public void Remove(StationInstancedSurfaceBatch batch) {
            if (batch != null) batches.Remove(batch);
        }

        public void SampleFrustum(Camera camera) {
            if (camera == null) {
                hasFrustumPlanes = false;
                return;
            }
            GeometryUtility.CalculateFrustumPlanes(camera, frustumPlanes);
            hasFrustumPlanes = true;
        }

        public bool IsBoundsInFrustum(in Bounds worldBounds, float margin = FrustumCullMargin) =>
            !hasFrustumPlanes || IntersectsFrustum(frustumPlanes, in worldBounds, margin);

        public static bool IntersectsFrustum(Plane[] planes, in Bounds bounds, float margin = FrustumCullMargin) {
            if (planes == null || planes.Length < 6) return true;
            var c = bounds.center;
            var e = bounds.extents;
            float ex = e.x + margin;
            float ey = e.y + margin;
            float ez = e.z + margin;
            for (int p = 0; p < 6; p++) {
                var plane = planes[p];
                var n = plane.normal;
                float radius = Mathf.Abs(n.x) * ex + Mathf.Abs(n.y) * ey + Mathf.Abs(n.z) * ez;
                float dist = n.x * c.x + n.y * c.y + n.z * c.z + plane.distance;
                if (dist + radius < 0f) return false;
            }
            return true;
        }

        void LateUpdate() {
            SubmitNow(cameraOverride: null);
        }

        public void SubmitNow(Camera cameraOverride = null, bool restrictToCamera = false, bool skipGlobalSubmittedThisFrame = false) {
            if (cameraOverride == null && PauseDuringExplodedView && StationExplodedView.IsStandaloneActive) return;
            Camera drawCamera = restrictToCamera ? cameraOverride : null;
            int currentFrame = Time.frameCount;
            long instT0 = StationBenchmarkRecorder.IsBreakdownProfiling ? System.Diagnostics.Stopwatch.GetTimestamp() : 0;
            if (!skipGlobalSubmittedThisFrame) {
                LastSubmittedBatches = 0;
                LastSubmittedDrawCalls = 0;
                LastFrustumCulledBatches = 0;
            }
            int batchCount = batches.Count;
            if (batchCount == 0) return;

            Camera activeCamera = cameraOverride != null
                ? cameraOverride
                : (StationExplodedView.IsStandaloneActive
                    ? StationViewFeature.ActiveExploded?.ViewerCamera
                    : StationViewFeature.Active?.viewCamera ?? Camera.main);
            if (activeCamera != null) {
                SampleFrustum(activeCamera);
            } else {
                hasFrustumPlanes = false;
            }

            bool suppressStandaloneShadows = Application.isPlaying && !Application.isEditor;
            bool receiveShadows = !suppressStandaloneShadows;

            coalesceMap.Clear();
            activeBuckets.Clear();
            int poolCursor = 0;
            var activeVisibility = StationViewFeature.Active?.Visibility;
            bool sectionClipActive = activeVisibility != null && activeVisibility.SectionClipping;
            StationSectionPlane sectionPlane = sectionClipActive ? activeVisibility.Section : default;

            var activeTier = ModelDetailTiers.Active;
            bool grassSkipLow = activeTier == ModelDetailTier.Low;
            bool grassBalanced = activeTier == ModelDetailTier.Balanced;
            bool isOrthoCam = activeCamera != null && activeCamera.orthographic;
            float orthoGrassDist = isOrthoCam ? activeCamera.orthographicSize * 1.4f : 0f;
            float grassFadeStart = grassBalanced ? StationLawnGrass.BalancedFadeStartDistance : StationLawnGrass.HighFadeStartDistance;
            float grassFadeEnd = grassBalanced ? StationLawnGrass.BalancedMaxDrawDistance : StationLawnGrass.HighMaxDrawDistance;
            Shader.SetGlobalVector(GrassFadeId, new Vector4(grassFadeStart, grassFadeEnd, isOrthoCam ? 1f : 0f, orthoGrassDist));

            for (int i = 0; i < batchCount; i++) {
                var batch = batches[i];
                if (batch == null) continue;
                if (skipGlobalSubmittedThisFrame && batch.LastGlobalSubmitFrame == currentFrame) continue;
                var rawSlices = batch.DrawSlices;
                if (rawSlices == null || rawSlices.Length == 0) continue;
                var mesh = batch.SharedMesh;
                var renderer = batch.ProxyRenderer;
                if (mesh == null || renderer == null || !renderer.enabled) continue;
                var go = batch.CachedGameObject;
                if (go == null) go = batch.CachedGameObject = batch.gameObject;
                if (!go.activeInHierarchy) continue;

                if (batch.SkipOnLowDetail && grassSkipLow) {
                    LastFrustumCulledBatches++;
                    continue;
                }

                var bounds = batch.WorldBounds;
                var offset = Vector3.zero;
                if (batch.FollowTransformOffset) {
                    var tr = batch.CachedTransform;
                    if (tr == null) tr = batch.CachedTransform = batch.transform;
                    offset = tr.position;
                    bounds.center += offset;
                }
                if (hasFrustumPlanes && bounds.size.sqrMagnitude > 1e-8f &&
                    !IntersectsFrustum(frustumPlanes, in bounds, FrustumCullMargin)) {
                    LastFrustumCulledBatches++;
                    continue;
                }
                if (batch.MaxDrawDistance > 0f && activeCamera != null) {
                    float camDist = isOrthoCam
                        ? orthoGrassDist
                        : Mathf.Sqrt(bounds.SqrDistance(activeCamera.transform.position));
                    float maxDist = grassBalanced
                        ? Mathf.Min(batch.MaxDrawDistance, StationLawnGrass.BalancedMaxDrawDistance)
                        : batch.MaxDrawDistance;
                    if (camDist > maxDist + 2f) {
                        LastFrustumCulledBatches++;
                        continue;
                    }
                }

                var mat = renderer.sharedMaterial;
                if (mat == null) continue;
                // 3D grass blades (`StationGrass.shader`) are opaque-only ground detail; skip them
                // on ghosted/clear non-active storeys (the underlying lawn slab already draws ghosted).
                if (batch.SkipOnLowDetail && mat.renderQueue >= 3000) {
                    LastFrustumCulledBatches++;
                    continue;
                }
                if (!ReferenceEquals(mat, batch.LastCheckedMaterial)) {
                    if (!mat.enableInstancing) mat.enableInstancing = true;
                    batch.LastCheckedMaterial = mat;
                }

                MaterialPropertyBlock block = null;
                if (renderer.HasPropertyBlock()) {
                    propertyBlock ??= new MaterialPropertyBlock();
                    renderer.GetPropertyBlock(propertyBlock);
                    block = propertyBlock;
                }
                int layer = go.layer;
                var shadowMode = suppressStandaloneShadows
                    ? UnityEngine.Rendering.ShadowCastingMode.Off
                    : batch.ShadowCasting;

                var slices = batch.FollowTransformOffset ? batch.ResolveDrawSlices() : rawSlices;

                // If cutaway is active and this batch's shader lacks per-pixel `_SectionPlane`
                // clipping (e.g. transparent glass / alpha-tested foliage), cull individual
                // instances on the cut-away side of the section plane so straddling chunks never
                // leave floating artifacts.
                if (sectionClipActive && !mat.HasProperty("_SectionPlane")) {
                    coalesceScratch ??= new Matrix4x4[StationInstancedSurfaceBatch.MaxInstancesPerDraw];
                    int kept = 0;
                    bool anyKept = false;
                    for (int s = 0; s < slices.Length; s++) {
                        var slice = slices[s];
                        if (slice == null || slice.Length == 0) continue;
                        for (int m = 0; m < slice.Length; m++) {
                            var mtx = slice[m];
                            var worldPos = new Vector3(mtx.m03, mtx.m13, mtx.m23);
                            if (!sectionPlane.Keeps(StationCameraSpace.ToDocument(worldPos))) continue;
                            coalesceScratch[kept++] = mtx;
                            if (kept == StationInstancedSurfaceBatch.MaxInstancesPerDraw) {
                                anyKept = true;
                                LastSubmittedDrawCalls++;
                                Graphics.DrawMeshInstanced(mesh, batch.SubmeshIndex, mat, coalesceScratch, kept, block,
                                    shadowMode, receiveShadows, layer, drawCamera);
                                kept = 0;
                            }
                        }
                    }
                    if (kept > 0) {
                        anyKept = true;
                        LastSubmittedDrawCalls++;
                        Graphics.DrawMeshInstanced(mesh, batch.SubmeshIndex, mat, coalesceScratch, kept, block,
                            shadowMode, receiveShadows, layer, drawCamera);
                    }
                    if (anyKept) {
                        if (drawCamera == null) batch.LastGlobalSubmitFrame = currentFrame;
                        if (!skipGlobalSubmittedThisFrame) LastSubmittedBatches++;
                    }
                    continue;
                }

                // Coalesce spatial chunks that share identical GPU draw state (and carry no
                // per-renderer MaterialPropertyBlock) into packed <=1023-instance draw calls.
                if (block == null) {
                    var key = new DrawBucketKey(mesh, batch.SubmeshIndex, mat, layer, shadowMode);
                    if (!coalesceMap.TryGetValue(key, out var bucket)) {
                        if (poolCursor < bucketPool.Count) {
                            bucket = bucketPool[poolCursor++];
                        } else {
                            bucket = new DrawBucket();
                            bucketPool.Add(bucket);
                            poolCursor++;
                        }
                        bucket.Reset(in key);
                        coalesceMap[key] = bucket;
                        activeBuckets.Add(bucket);
                    }
                    bool addedAny = false;
                    for (int s = 0; s < slices.Length; s++) {
                        var slice = slices[s];
                        if (slice == null || slice.Length == 0) continue;
                        bucket.Slices.Add(slice);
                        bucket.TotalInstances += slice.Length;
                        addedAny = true;
                    }
                    if (addedAny) {
                        if (drawCamera == null) batch.LastGlobalSubmitFrame = currentFrame;
                        if (!bucket.HasBounds) {
                            bucket.WorldBounds = bounds;
                            bucket.HasBounds = true;
                        } else {
                            bucket.WorldBounds.Encapsulate(bounds);
                        }
                        if (!skipGlobalSubmittedThisFrame) LastSubmittedBatches++;
                    }
                    continue;
                }

                bool submittedAny = false;
                for (int s = 0; s < slices.Length; s++) {
                    var slice = slices[s];
                    if (slice == null || slice.Length == 0) continue;
                    submittedAny = true;
                    if (!skipGlobalSubmittedThisFrame) LastSubmittedDrawCalls++;
                    Graphics.DrawMeshInstanced(mesh, batch.SubmeshIndex, mat, slice, slice.Length, block,
                        shadowMode, receiveShadows, layer, drawCamera);
                }
                if (submittedAny) {
                    if (drawCamera == null) batch.LastGlobalSubmitFrame = currentFrame;
                    if (!skipGlobalSubmittedThisFrame) LastSubmittedBatches++;
                }
            }

            // Flush coalesced buckets with zero per-frame allocation.
            const int maxPerDraw = StationInstancedSurfaceBatch.MaxInstancesPerDraw;
            for (int b = 0; b < activeBuckets.Count; b++) {
                var bucket = activeBuckets[b];
                int sliceCount = bucket.Slices.Count;
                if (sliceCount == 0) continue;
                var key = bucket.Key;
                if (sliceCount == 1) {
                    var only = bucket.Slices[0];
                    LastSubmittedDrawCalls++;
                    Graphics.DrawMeshInstanced(key.Mesh, key.SubmeshIndex, key.Material, only, only.Length, null,
                        key.ShadowMode, receiveShadows, key.Layer, drawCamera);
                    continue;
                }
                coalesceScratch ??= new Matrix4x4[maxPerDraw];
                int packed = 0;
                for (int s = 0; s < sliceCount; s++) {
                    var src = bucket.Slices[s];
                    int srcOffset = 0;
                    int remaining = src.Length;
                    while (remaining > 0) {
                        int space = maxPerDraw - packed;
                        int copy = remaining < space ? remaining : space;
                        Array.Copy(src, srcOffset, coalesceScratch, packed, copy);
                        packed += copy;
                        srcOffset += copy;
                        remaining -= copy;
                        if (packed == maxPerDraw) {
                            LastSubmittedDrawCalls++;
                            Graphics.DrawMeshInstanced(key.Mesh, key.SubmeshIndex, key.Material, coalesceScratch, packed, null,
                                key.ShadowMode, receiveShadows, key.Layer, drawCamera);
                            packed = 0;
                        }
                    }
                }
                if (packed > 0) {
                    LastSubmittedDrawCalls++;
                    Graphics.DrawMeshInstanced(key.Mesh, key.SubmeshIndex, key.Material, coalesceScratch, packed, null,
                        key.ShadowMode, receiveShadows, key.Layer, drawCamera);
                }
            }

            if (instT0 != 0) StationBenchmarkRecorder.RecordInstancedTicks(System.Diagnostics.Stopwatch.GetTimestamp() - instT0, LastSubmittedDrawCalls);
        }
    }

    /// <summary>
    /// Street and platform surfaces: `sidewalk` (2,430 on Zoo), `lawn` (704), `tactile` (77)
    /// and `floor-mark` (45). These are one-cell tiles whose source renders them as
    /// instanced batches, never as 3,256 GameObjects.
    ///
    /// Outdoor paving (`lawn` and `sidewalk`) renders through GPU-instanced chunk batches
    /// (`StationInstancedSurfaceBatch`) when hardware instancing is supported, avoiding
    /// multi-million-vertex combined mesh duplication on large stations like Tianhe Park.
    /// Other surface tiles (`tactile`, `floor-mark`) combine per 16×16 chunk and material.
    /// </summary>
    public sealed class StationSurfaceModuleRenderer : StationModuleGroupRenderer {
        protected override string Group => StationModuleClaims.Surfaces;
        public override string Role => StationModuleClaims.Surfaces;

        const int ChunkSize = 16;

        sealed class SurfaceChunkBucket {
            public readonly List<GameObject> Views = new List<GameObject>();
            public readonly List<Mesh> Meshes = new List<Mesh>();
            public readonly List<StationInstancedSurfaceBatch> InstancedBatches = new List<StationInstancedSurfaceBatch>();
            public readonly List<BuiltModule> BuiltModules = new List<BuiltModule>();
            public readonly List<StationViewRecord> Records = new List<StationViewRecord>();
            public int ModuleCount;
        }

        sealed class SurfaceWorldCache {
            public StationWorldView World;
            public StationInstancedSurfaceDrawer Drawer;
            public readonly Dictionary<(int CX, int CY), SurfaceChunkBucket> Chunks =
                new Dictionary<(int CX, int CY), SurfaceChunkBucket>();
            public readonly Dictionary<(int CX, int CY), HashSet<string>> ChunkModuleIds =
                new Dictionary<(int CX, int CY), HashSet<string>>();
            public readonly Dictionary<string, (int CX, int CY)> ModuleToChunk =
                new Dictionary<string, (int CX, int CY)>(StringComparer.Ordinal);
            public SurfaceHidden CachedHidden;
            public readonly Dictionary<Material, Material> InstancedMaterials =
                new Dictionary<Material, Material>();
            public readonly Dictionary<(Material Source, string Colour), Material> TactileMaterials =
                new Dictionary<(Material Source, string Colour), Material>();

            static readonly Color TactileYellowColor = new Color(0xe5 / 255f, 0xb8 / 255f, 0x22 / 255f, 1f);
            static readonly Color TactileGreyColor = new Color(0xb6 / 255f, 0xba / 255f, 0xbd / 255f, 1f);

            public Material InstancedMaterialFor(Material source) {
                if (source == null) return null;
                if (InstancedMaterials.TryGetValue(source, out var existing) && existing != null) return existing;
                var resolved = StationCommonMaterials.ResolveOutdoorSurfaceMaterial(source);
                var clone = new Material(resolved) { name = resolved.name, enableInstancing = true };
                InstancedMaterials[source] = clone;
                return clone;
            }

            public Material TactileMaterialFor(Material source, string colour) {
                if (source == null) return null;
                bool yellow = string.Equals(colour, "yellow", StringComparison.Ordinal);
                bool grey = !yellow && string.Equals(colour, "grey", StringComparison.Ordinal);
                if (!yellow && !grey) return StationCommonMaterials.ResolveOutdoorSurfaceMaterial(source);
                var key = (source, yellow ? "yellow" : "grey");
                if (TactileMaterials.TryGetValue(key, out var existing) && existing != null) return existing;
                var srgb = yellow ? TactileYellowColor : TactileGreyColor;
                float roughness = yellow ? 0.72f : 0.92f;
                float metallic = yellow ? 0.04f : 0.02f;
                var resolved = StationCommonMaterials.ResolveOutdoorSurfaceMaterial(source);
                var clone = new Material(resolved) { name = yellow ? "tactile-yellow" : "tactile-grey", enableInstancing = true };
                if (clone.HasProperty("baseColorFactor")) clone.SetColor("baseColorFactor", srgb);
                if (clone.HasProperty("_BaseColor")) clone.SetColor("_BaseColor", srgb);
                if (clone.HasProperty("_Color")) clone.SetColor("_Color", srgb);
                if (clone.HasProperty("roughnessFactor")) clone.SetFloat("roughnessFactor", roughness);
                if (clone.HasProperty("metallicFactor")) clone.SetFloat("metallicFactor", metallic);
                if (clone.HasProperty("_Smoothness")) clone.SetFloat("_Smoothness", 1f - roughness);
                if (clone.HasProperty("_Metallic")) clone.SetFloat("_Metallic", metallic);
                TactileMaterials[key] = clone;
                return clone;
            }

            public void ApplyTactileColour(GameObject view, ModuleFacts module) {
                if (!view || module == null || !string.Equals(module.Type, "tactile", StringComparison.Ordinal)) return;
                var colour = module.Config.Text("colour");
                if (!string.Equals(colour, "yellow", StringComparison.Ordinal) &&
                    !string.Equals(colour, "grey", StringComparison.Ordinal)) return;
                foreach (var renderer in view.GetComponentsInChildren<Renderer>(true)) {
                    if (!renderer) continue;
                    var mats = renderer.sharedMaterials;
                    bool changed = false;
                    for (int i = 0; i < mats.Length; i++) {
                        var next = TactileMaterialFor(mats[i], colour);
                        if (next != mats[i]) { mats[i] = next; changed = true; }
                    }
                    if (changed) renderer.sharedMaterials = mats;
                }
            }

            public static void ApplyFloorMarkArtwork(GameObject view, ModuleFacts module, StationDocument document) {
                if (!view || !StationFloorMarkArtwork.IsDirectionMark(module)) return;
                foreach (var renderer in view.GetComponentsInChildren<Renderer>(true)) {
                    if (!renderer) continue;
                    var mats = renderer.sharedMaterials;
                    bool changed = false;
                    for (int i = 0; i < mats.Length; i++) {
                        var next = StationFloorMarkArtwork.MaterialFor(mats[i], module, document);
                        if (next != mats[i]) { mats[i] = next; changed = true; }
                    }
                    if (changed) renderer.sharedMaterials = mats;
                }
            }

            public void DisposeMaterials() {
                foreach (var kv in InstancedMaterials) {
                    if (kv.Value != null) Destroy(kv.Value);
                }
                InstancedMaterials.Clear();
                foreach (var kv in TactileMaterials) {
                    if (kv.Value != null) Destroy(kv.Value);
                }
                TactileMaterials.Clear();
                ChunkModuleIds.Clear();
                ModuleToChunk.Clear();
                CachedHidden = null;
            }
        }

        sealed class StagedSurfaceDelta : IStationLocalRendererStage {
            readonly WorldState state;
            readonly SurfaceWorldCache cache;
            readonly List<(int CX, int CY)> dirtyChunks;
            readonly Dictionary<(int CX, int CY), SurfaceChunkBucket> stagedChunks;
            readonly Dictionary<(int CX, int CY), HashSet<string>> stagedChunkModuleIds;
            readonly HashSet<string> removedModuleIds;
            readonly SurfaceHidden nextCachedHidden;
            bool committed;

            public StagedSurfaceDelta(
                WorldState state,
                SurfaceWorldCache cache,
                List<(int CX, int CY)> dirtyChunks,
                Dictionary<(int CX, int CY), SurfaceChunkBucket> stagedChunks,
                Dictionary<(int CX, int CY), HashSet<string>> stagedChunkModuleIds,
                HashSet<string> removedModuleIds,
                SurfaceHidden nextCachedHidden) {
                this.state = state;
                this.cache = cache;
                this.dirtyChunks = dirtyChunks;
                this.stagedChunks = stagedChunks;
                this.stagedChunkModuleIds = stagedChunkModuleIds;
                this.removedModuleIds = removedModuleIds;
                this.nextCachedHidden = nextCachedHidden;
            }

            public void Commit(StationWorldView world, StationLocalViewCommit commit) {
                committed = true;
                var retiredViews = new HashSet<GameObject>();
                var retiredBuiltIds = new HashSet<string>(StringComparer.Ordinal);

                if (removedModuleIds != null) {
                    foreach (var id in removedModuleIds) {
                        if (cache.ModuleToChunk.TryGetValue(id, out var oldCk)) {
                            cache.ModuleToChunk.Remove(id);
                            if (cache.ChunkModuleIds.TryGetValue(oldCk, out var oldSet)) {
                                oldSet.Remove(id);
                                if (oldSet.Count == 0) cache.ChunkModuleIds.Remove(oldCk);
                            }
                        }
                    }
                }

                for (int i = 0; i < dirtyChunks.Count; i++) {
                    var ck = dirtyChunks[i];
                    if (cache.ChunkModuleIds.TryGetValue(ck, out var prevIds)) {
                        foreach (var id in prevIds) cache.ModuleToChunk.Remove(id);
                        cache.ChunkModuleIds.Remove(ck);
                    }
                    if (!cache.Chunks.TryGetValue(ck, out var oldBucket)) continue;
                    cache.Chunks.Remove(ck);
                    state.Count = Math.Max(0, state.Count - oldBucket.ModuleCount);
                    for (int v = 0; v < oldBucket.Views.Count; v++) {
                        if (oldBucket.Views[v] != null) retiredViews.Add(oldBucket.Views[v]);
                    }
                    for (int m = 0; m < oldBucket.Meshes.Count; m++) {
                        var mesh = oldBucket.Meshes[m];
                        if (mesh == null) continue;
                        state.Meshes.Remove(mesh);
                        commit.RetiredMeshes.Add(mesh);
                    }
                    if (cache.Drawer != null) {
                        for (int ib = 0; ib < oldBucket.InstancedBatches.Count; ib++) {
                            cache.Drawer.Remove(oldBucket.InstancedBatches[ib]);
                        }
                    }
                    for (int b = 0; b < oldBucket.BuiltModules.Count; b++) {
                        if (!string.IsNullOrEmpty(oldBucket.BuiltModules[b].ModuleId)) {
                            retiredBuiltIds.Add(oldBucket.BuiltModules[b].ModuleId);
                        }
                    }
                }

                if (retiredViews.Count > 0) {
                    world.RetireRecordsWhere(rec => rec.Role == StationModuleClaims.Surfaces && retiredViews.Contains(rec.View), commit);
                    foreach (var go in retiredViews) commit.RetiredViews.Add(go);
                }
                if (retiredBuiltIds.Count > 0) {
                    state.Modules.RemoveAll(m => retiredBuiltIds.Contains(m.ModuleId));
                    foreach (var id in retiredBuiltIds) state.ById.Remove(id);
                }

                var roleRoot = world.RoleRoot(StationModuleClaims.Surfaces);
                for (int i = 0; i < dirtyChunks.Count; i++) {
                    var ck = dirtyChunks[i];
                    if (stagedChunkModuleIds != null && stagedChunkModuleIds.TryGetValue(ck, out var nextIds) && nextIds.Count > 0) {
                        cache.ChunkModuleIds[ck] = nextIds;
                        foreach (var id in nextIds) cache.ModuleToChunk[id] = ck;
                    }
                    if (!stagedChunks.TryGetValue(ck, out var newBucket) || newBucket.Views.Count == 0) continue;
                    cache.Chunks[ck] = newBucket;
                    state.Count += newBucket.ModuleCount;
                    state.Meshes.AddRange(newBucket.Meshes);
                    if (cache.Drawer != null) {
                        for (int ib = 0; ib < newBucket.InstancedBatches.Count; ib++) {
                            cache.Drawer.Add(newBucket.InstancedBatches[ib]);
                        }
                    }
                    for (int b = 0; b < newBucket.BuiltModules.Count; b++) {
                        var built = newBucket.BuiltModules[b];
                        state.Modules.Add(built);
                        if (!string.IsNullOrEmpty(built.ModuleId)) state.ById[built.ModuleId] = built;
                    }
                    for (int v = 0; v < newBucket.Views.Count; v++) {
                        newBucket.Views[v].transform.SetParent(roleRoot, false);
                    }
                    for (int r = 0; r < newBucket.Records.Count; r++) {
                        world.AddLocalRecord(newBucket.Records[r], commit);
                    }
                }
                if (nextCachedHidden != null) cache.CachedHidden = nextCachedHidden;
            }

            public void Dispose() {
                if (committed) return;
                foreach (var bucket in stagedChunks.Values) {
                    for (int m = 0; m < bucket.Meshes.Count; m++) {
                        if (bucket.Meshes[m] != null) Destroy(bucket.Meshes[m]);
                    }
                    for (int v = 0; v < bucket.Views.Count; v++) {
                        if (bucket.Views[v] != null) Destroy(bucket.Views[v]);
                    }
                }
                stagedChunks.Clear();
            }
        }

        readonly List<SurfaceWorldCache> surfaceCaches = new List<SurfaceWorldCache>();

        SurfaceWorldCache SurfaceCacheOf(StationWorldView world) {
            for (int i = surfaceCaches.Count - 1; i >= 0; i--) {
                if (surfaceCaches[i].World == world) return surfaceCaches[i];
            }
            return null;
        }

        void PurgeSurfaceCaches() {
            for (int i = surfaceCaches.Count - 1; i >= 0; i--) {
                if (surfaceCaches[i].World == null || surfaceCaches[i].World.IsDisposed) {
                    surfaceCaches[i].DisposeMaterials();
                    surfaceCaches.RemoveAt(i);
                }
            }
        }

        static bool CanInstanceBucket(bool isGrade, List<CombineInstance> instances) {
            if (!isGrade || !SystemInfo.supportsInstancing || instances == null || instances.Count == 0) return false;
            var firstMesh = instances[0].mesh;
            if (firstMesh == null) return false;
            int firstSub = instances[0].subMeshIndex;
            for (int i = 1; i < instances.Count; i++) {
                if (instances[i].mesh != firstMesh || instances[i].subMeshIndex != firstSub) return false;
            }
            return true;
        }

        static int ChunkCoord(int value) => value >= 0 ? value / ChunkSize : (value - (ChunkSize - 1)) / ChunkSize;

        /// <summary>
        /// How many tactile arm meshes this build composed (RCA 15 §4), so a probe can tell a
        /// composed junction from a tile that merely happened to have no arm.
        /// </summary>
        public int TactileArmParts { get; private set; }

        /// <summary>How many sidewalk/lawn tiles this build left out (`outdoorSurfaceHidden`).</summary>
        public int HiddenTiles { get; private set; }

        int unportedRampRuns;

        /// <summary>
        /// Runs at street level whose **corridor** sweep is not ported into the tile exclusion
        /// (`rampOpeningAt`): only their landing cells are excluded. Reported by name rather than
        /// dropped; the cell mesher reports the same gap as `ramp-openings-not-derived`.
        /// </summary>
        public int UnportedRampRuns => unportedRampRuns;

        static SurfaceChunkBucket EnsureChunkBucket(Dictionary<(int CX, int CY), SurfaceChunkBucket> map, int cx, int cy) {
            if (!map.TryGetValue((cx, cy), out var bucket)) map[(cx, cy)] = bucket = new SurfaceChunkBucket();
            return bucket;
        }

        public override void Release() {
            base.Release();
            PurgeSurfaceCaches();
        }

        readonly struct SurfaceBucketKey : IEquatable<SurfaceBucketKey> {
            public readonly int ChunkX, ChunkY, Level;
            public readonly string Key;
            public readonly string MaterialName;

            public SurfaceBucketKey(int chunkX, int chunkY, int level, string key, string materialName) {
                ChunkX = chunkX; ChunkY = chunkY; Level = level;
                Key = key ?? ""; MaterialName = materialName ?? "";
            }

            public bool Equals(SurfaceBucketKey other) =>
                ChunkX == other.ChunkX && ChunkY == other.ChunkY && Level == other.Level &&
                string.Equals(Key, other.Key, StringComparison.Ordinal) &&
                string.Equals(MaterialName, other.MaterialName, StringComparison.Ordinal);

            public override bool Equals(object obj) => obj is SurfaceBucketKey other && Equals(other);

            public override int GetHashCode() {
                unchecked {
                    int h = ChunkX;
                    h = (h * 397) ^ ChunkY;
                    h = (h * 397) ^ Level;
                    h = (h * 397) ^ StringComparer.Ordinal.GetHashCode(Key);
                    h = (h * 397) ^ StringComparer.Ordinal.GetHashCode(MaterialName);
                    return h;
                }
            }

            public string Label() => ChunkX + "," + ChunkY + "|" + Level + "|" + Key + "|" + MaterialName;
        }

        sealed class SurfaceBucket {
            public readonly List<CombineInstance> Instances = new List<CombineInstance>();
            public readonly List<string> Ids = new List<string>();
            public readonly List<StationBox> Boxes = new List<StationBox>();
            public readonly List<int> InstanceSources = new List<int>();
            public List<StationBatchSpan> Spans;
            public List<(ModuleFacts module, RuntimeCatalogue.Entry entry, string key)> Items;
            public Material Material;
            public Bounds Bounds;
            public int Triangles;
            public bool IsGrade;
            public bool CanInstance;
            public bool SkipSpans;
        }

        readonly struct GrassBucketKey : IEquatable<GrassBucketKey> {
            public readonly int ChunkX, ChunkY, Level;
            public readonly string Variant;

            public GrassBucketKey(int chunkX, int chunkY, int level, string variant) {
                ChunkX = chunkX; ChunkY = chunkY; Level = level;
                Variant = string.IsNullOrEmpty(variant) ? "standard" : variant;
            }

            public bool Equals(GrassBucketKey other) =>
                ChunkX == other.ChunkX && ChunkY == other.ChunkY && Level == other.Level &&
                string.Equals(Variant, other.Variant, StringComparison.Ordinal);

            public override bool Equals(object obj) => obj is GrassBucketKey other && Equals(other);

            public override int GetHashCode() {
                unchecked {
                    int h = ChunkX;
                    h = (h * 397) ^ ChunkY;
                    h = (h * 397) ^ Level;
                    h = (h * 397) ^ StringComparer.Ordinal.GetHashCode(Variant);
                    return h;
                }
            }

            public string Label() => ChunkX + "," + ChunkY + "|" + Level + "|" + Variant;
        }

        sealed class GrassBucket {
            public readonly List<Matrix4x4> Matrices = new List<Matrix4x4>();
            public Bounds Bounds;
            public bool HasBounds;
        }

        static void AddGrassInstance(
            Dictionary<GrassBucketKey, GrassBucket> grassBuckets,
            int chunkX,
            int chunkY,
            ModuleFacts module,
            Vector3 pivot) {
            var variant = StationSurfaceRules.NormalizeLawnVariant(module.Config.Text("variant"));
            var gk = new GrassBucketKey(chunkX, chunkY, module.Z, variant);
            if (!grassBuckets.TryGetValue(gk, out var gb)) {
                grassBuckets[gk] = gb = new GrassBucket();
            }
            var rootPos = new Vector3(
                pivot.x,
                pivot.y + StationLawnGrass.GrassRootOffsetY(StationSurfaceRules.IsFlat(module), variant),
                pivot.z);
            var mtx = Matrix4x4.TRS(rootPos, ModulePlacement.Rotation(module), Vector3.one);
            gb.Matrices.Add(mtx);
            float height = StationLawnGrass.MaxRenderedHeight;
            var tileBounds = new Bounds(rootPos + Vector3.up * (height * 0.5f), new Vector3(1f, height, 1f));
            if (!gb.HasBounds) {
                gb.Bounds = tileBounds;
                gb.HasBounds = true;
            } else {
                gb.Bounds.Encapsulate(tileBounds);
            }
        }

        protected override void BuildGroup(StationViewBuildContext context, ModuleFacts[] station, WorldState state) {
            PurgeSurfaceCaches();
            var roleRoot = context.RoleRoot(Role);
            var drawer = roleRoot.gameObject.GetComponent<StationInstancedSurfaceDrawer>();
            if (drawer == null) drawer = roleRoot.gameObject.AddComponent<StationInstancedSurfaceDrawer>();
            var surfaceCache = new SurfaceWorldCache { World = context.World, Drawer = drawer };
            surfaceCaches.Add(surfaceCache);

            bool supportsInstancing = SystemInfo.supportsInstancing;
            var buckets = new Dictionary<SurfaceBucketKey, SurfaceBucket>();
            var grassMaterial = supportsInstancing ? StationLawnGrass.SharedMaterial() : null;
            Dictionary<GrassBucketKey, GrassBucket> grassBuckets = null;
            List<Mesh> tempClippedMeshes = null;
            var prefabPartsCache = new Dictionary<GameObject, (SurfacePart[] Parts, bool Readable)>();
            var fallback = new List<(ModuleFacts module, RuntimeCatalogue.Entry entry, string key)>();
            var parts = new List<SurfacePart>(8);
            var tactileList = new List<ModuleFacts>();
            for (int i = 0; i < station.Length; i++) {
                if (string.Equals(station[i].Type, "tactile", StringComparison.Ordinal)) tactileList.Add(station[i]);
            }
            TactileArmParts = 0;
            HiddenTiles = 0;
            var hidden = context.Index != null
                ? new SurfaceHidden(context.Index, station)
                : new SurfaceHidden(context.Document, station);
            surfaceCache.CachedHidden = hidden;
            unportedRampRuns = hidden.UnportedRampRuns;

            for (int i = 0; i < station.Length; i++) {
                var module = station[i];
                if (!Owns(module.Type)) continue;
                var chunkX = ChunkCoord(module.X);
                var chunkY = ChunkCoord(module.Y);
                if (!string.IsNullOrEmpty(module.Id)) {
                    var ckPos = (chunkX, chunkY);
                    surfaceCache.ModuleToChunk[module.Id] = ckPos;
                    if (!surfaceCache.ChunkModuleIds.TryGetValue(ckPos, out var idSet)) {
                        surfaceCache.ChunkModuleIds[ckPos] = idSet = new HashSet<string>(StringComparer.Ordinal);
                    }
                    idSet.Add(module.Id);
                }
                if (hidden.IsHidden(module, out var hiddenReason)) {
                    HiddenTiles++;
                    var placeholder = new GameObject((string.IsNullOrEmpty(module.Id) ? "tile" : module.Id) + " hidden");
                    placeholder.transform.SetParent(context.RoleRoot(Role), false);
                    placeholder.transform.SetPositionAndRotation(ModulePlacement.Position(module, (RuntimeCatalogue.Entry)null),
                        ModulePlacement.Rotation(module));
                    var builtHidden = new BuiltModule { ModuleId = module.Id, Type = module.Type, View = placeholder, Key = "" };
                    state.Modules.Add(builtHidden);
                    if (!string.IsNullOrEmpty(module.Id)) state.ById[module.Id] = builtHidden;
                    context.World.RegisterModule(Role, module.Id, placeholder, "hidden", BoxOf(module), module.Z, module.Z + 1);
                    context.ReportUnresolved("outdoor-surface-hidden", module.Type, module.Id, hiddenReason);
                    var cb = EnsureChunkBucket(surfaceCache.Chunks, chunkX, chunkY);
                    cb.Views.Add(placeholder);
                    cb.BuiltModules.Add(builtHidden);
                    if (!string.IsNullOrEmpty(module.Id)) cb.ModuleCount++;
                    continue;
                }
                if (!TryResolve(context, module, station, out var entry, out var key, out var diagnostic)) {
                    if (diagnostic != null) context.ReportUnresolved("module-group", module.Type, module.Id, diagnostic);
                    continue;
                }
                if (!prefabPartsCache.TryGetValue(entry.prefab, out var cachedPrefab)) {
                    EnumerateParts(entry.prefab, parts);
                    bool readable = true;
                    for (int p = 0; p < parts.Count; p++) {
                        if (!parts[p].Mesh.isReadable) { readable = false; break; }
                    }
                    cachedPrefab = (parts.ToArray(), readable);
                    prefabPartsCache[entry.prefab] = cachedPrefab;
                }
                var baseParts = cachedPrefab.Parts;
                if (baseParts.Length == 0 || !cachedPrefab.Readable) {
                    fallback.Add((module, entry, key));
                    continue;
                }
                parts.Clear();
                var tactileColour = string.Equals(module.Type, "tactile", StringComparison.Ordinal)
                    ? module.Config.Text("colour") : "";
                bool isDirectionMark = StationFloorMarkArtwork.IsDirectionMark(module);
                for (int p = 0; p < baseParts.Length; p++) {
                    var part = baseParts[p];
                    var mat = tactileColour.Length > 0
                        ? surfaceCache.TactileMaterialFor(part.Material, tactileColour)
                        : isDirectionMark
                            ? StationFloorMarkArtwork.MaterialFor(part.Material, module, context.Document)
                            : part.Material;
                    parts.Add(mat == part.Material ? part : new SurfacePart(part.Mesh, part.Submesh, mat, part.Local));
                }
                if (StationTactileArms.Applies(module)) {
                    var junctionPoly = StationTactileArms.AngledJunctionPolygon(module, tactileList);
                    var armMaterial = parts[0].Material;
                    if (junctionPoly != null && armMaterial) {
                        var junctionMesh = TactileAngledJunctionMesh(junctionPoly);
                        if (junctionMesh) {
                            parts.Clear();
                            parts.Add(new SurfacePart(junctionMesh, 0, armMaterial, Matrix4x4.identity));
                            TactileArmParts++;
                        }
                    } else {
                        var straightArms = StationTactileArms.Arms(module, tactileList);
                        bool isStrip = string.Equals(module.Config.Text("variant"), "warning-strip", StringComparison.Ordinal);
                        for (int a = 0; a < straightArms.Count; a++) {
                            var armMesh = TactileArmMesh(isStrip, straightArms[a]);
                            if (!armMesh || !armMaterial) continue;
                            parts.Add(new SurfacePart(armMesh, 0, armMaterial, Matrix4x4.identity));
                            TactileArmParts++;
                        }
                    }
                } else if (string.Equals(module.Type, "tactile", StringComparison.Ordinal)) {
                    var armMaterial = parts[0].Material;
                    if (armMaterial && StationTactileArms.TryGuideTrim(module, tactileList, out float gx0, out float gx1)) {
                        var trimMesh = TactileTrimmedGuideMesh(gx0, gx1);
                        if (trimMesh) {
                            parts.Clear();
                            parts.Add(new SurfacePart(trimMesh, 0, armMaterial, Matrix4x4.identity));
                            TactileArmParts++;
                        }
                    }
                    var angledArms = StationTactileArms.AngledArms(module, tactileList);
                    for (int a = 0; a < angledArms.Count; a++) {
                        var armMesh = TactileAngledArmMesh(angledArms[a]);
                        if (!armMesh || !armMaterial) continue;
                        parts.Add(new SurfacePart(armMesh, 0, armMaterial, Matrix4x4.identity));
                        TactileArmParts++;
                    }
                }
                var pivot = string.Equals(module.Type, "floor-mark", StringComparison.Ordinal)
                    ? FloorMarkPivot(module, entry)
                    : Pivot(module, entry);
                pivot.y += StationOutdoorSurfaceLift.ForIndex(context.Index).LiftOf(module);
                bool isSurfaceType = string.Equals(module.Type, "sidewalk", StringComparison.Ordinal) ||
                    string.Equals(module.Type, "lawn", StringComparison.Ordinal);
                double[][] surfacePatches = null;
                bool isPatchedSurface = isSurfaceType && StationSurfaceRules.TryReadPatches(module.Config, out surfacePatches) && surfacePatches.Length > 0;
                if (isPatchedSurface && parts.Count > 0) {
                    var surfaceMat = parts[0].Material;
                    bool flat = StationSurfaceRules.IsFlat(module);
                    string variant = module.Config.Text("variant");
                    var clippedMesh = StationClippedSurfaceMesh.Build(module.Type, variant, flat, surfacePatches, ModelDetailTiers.IsLow(ModelDetailTiers.Active));
                    parts.Clear();
                    parts.Add(new SurfacePart(clippedMesh, 0, surfaceMat, Matrix4x4.identity));
                    (tempClippedMeshes ??= new List<Mesh>()).Add(clippedMesh);
                    if (grassMaterial != null && string.Equals(module.Type, "lawn", StringComparison.Ordinal)) {
                        var clippedGrass = StationLawnGrass.BuildClippedMesh(variant, surfacePatches);
                        if (clippedGrass != null) {
                            var grassLocal = Matrix4x4.Translate(new Vector3(0f, StationLawnGrass.GrassRootOffsetY(flat, variant), 0f));
                            parts.Add(new SurfacePart(clippedGrass, 0, grassMaterial, grassLocal));
                            tempClippedMeshes.Add(clippedGrass);
                        }
                    }
                }
                var placement = Matrix4x4.TRS(pivot, ModulePlacement.Rotation(module), isPatchedSurface ? Vector3.one : SurfaceScale(module));
                if (!isPatchedSurface && grassMaterial != null && string.Equals(module.Type, "lawn", StringComparison.Ordinal)) {
                    grassBuckets ??= new Dictionary<GrassBucketKey, GrassBucket>();
                    AddGrassInstance(grassBuckets, chunkX, chunkY, module, pivot);
                }
                StationBox tileBox = default;
                bool hasTileBox = !string.IsNullOrEmpty(module.Id) && TryDocumentBounds(placement, parts, out tileBox);
                bool canInstanceSurface = isSurfaceType && !isPatchedSurface;
                bool isGrade = StationViewFeature.IsGradeModule(module);
                bool willInstance = canInstanceSurface && supportsInstancing && parts.Count == 1;
                string bucketVisualKey = isPatchedSurface ? key + "|patched" : key;
                for (int p = 0; p < parts.Count; p++) {
                    var part = parts[p];
                    var bucketKey = new SurfaceBucketKey(chunkX, chunkY, module.Z, bucketVisualKey, part.Material.name);
                    if (!buckets.TryGetValue(bucketKey, out var bucket)) {
                        bucket = new SurfaceBucket {
                            Material = part.Material,
                            Bounds = new Bounds(pivot, Vector3.zero),
                            IsGrade = isGrade,
                            CanInstance = canInstanceSurface,
                            SkipSpans = willInstance,
                            Spans = willInstance ? null : new List<StationBatchSpan>(),
                            Items = willInstance ? null : new List<(ModuleFacts, RuntimeCatalogue.Entry, string)>(),
                        };
                        buckets[bucketKey] = bucket;
                    }
                    var matrix = placement * part.Local;
                    int startTriangle = bucket.Triangles;
                    int partTriangles = 0;
                    if (!bucket.SkipSpans) {
                        partTriangles = part.Mesh.GetTopology(part.Submesh) == MeshTopology.Triangles
                            ? (int)(part.Mesh.GetIndexCount(part.Submesh) / 3)
                            : 0;
                        bucket.Triangles = startTriangle + partTriangles;
                    }
                    bucket.Instances.Add(new CombineInstance { mesh = part.Mesh, subMeshIndex = part.Submesh, transform = matrix });
                    var bounds = bucket.Bounds;
                    EncapsulateTransformed(part.Mesh.bounds, matrix, ref bounds);
                    bucket.Bounds = bounds;
                    var ids = bucket.Ids;
                    int sourceIndex = -1;
                    if (!string.IsNullOrEmpty(module.Id)) {
                        if (ids.Count > 0 && string.Equals(ids[ids.Count - 1], module.Id, StringComparison.Ordinal)) {
                            sourceIndex = ids.Count - 1;
                        } else {
                            sourceIndex = ids.IndexOf(module.Id);
                        }
                        if (sourceIndex < 0) {
                            sourceIndex = ids.Count;
                            ids.Add(module.Id);
                            bucket.Boxes.Add(hasTileBox ? tileBox : BoxOf(module));
                        }
                    }
                    bucket.InstanceSources.Add(sourceIndex);
                    if (!bucket.SkipSpans && sourceIndex >= 0 && partTriangles > 0) {
                        var spans = bucket.Spans;
                        if (spans.Count > 0) {
                            var last = spans[spans.Count - 1];
                            if (last.SourceIndex == sourceIndex && last.StartTriangle + last.TriangleCount == startTriangle) {
                                spans[spans.Count - 1] = new StationBatchSpan(sourceIndex, last.StartTriangle,
                                    last.TriangleCount + partTriangles);
                            } else {
                                spans.Add(new StationBatchSpan(sourceIndex, startTriangle, partTriangles));
                            }
                        } else {
                            spans.Add(new StationBatchSpan(sourceIndex, startTriangle, partTriangles));
                        }
                    }
                    if (!bucket.SkipSpans && p == 0) bucket.Items.Add((module, entry, key));
                }
            }

            int gradeBatchedCount = 0;
            HashSet<string> multiPartBatchedIds = null;
            var levelGrid = StationLevelGrid.FromDocument(context.Document);
            foreach (var pair in buckets) {
                var bk = pair.Key;
                var bucket = pair.Value;
                var label = bk.Label();
                var cb = EnsureChunkBucket(surfaceCache.Chunks, bk.ChunkX, bk.ChunkY);
                var bounds = bucket.Bounds;
                Mesh mesh;
                GameObject go;
                if (CanInstanceBucket(bucket.CanInstance, bucket.Instances)) {
                    mesh = new Mesh { name = "surface " + label + " (bounds)", bounds = bounds };
                    go = new GameObject("surface " + label);
                    go.transform.SetParent(roleRoot, false);
                    go.AddComponent<MeshFilter>().sharedMesh = mesh;
                    var renderer = go.AddComponent<MeshRenderer>();
                    renderer.sharedMaterial = surfaceCache.InstancedMaterialFor(bucket.Material);
                    renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                    var batch = go.AddComponent<StationInstancedSurfaceBatch>();
                    batch.Configure(bucket.Instances[0].mesh, bucket.Instances[0].subMeshIndex, renderer, bounds,
                        bucket.Instances, bucket.Ids.Count, bucket.InstanceSources);
                    cb.InstancedBatches.Add(batch);
                    surfaceCache.Drawer.Add(batch);
                } else {
                    mesh = new Mesh { name = "surface " + label };
                    long vertices = 0;
                    for (int i = 0; i < bucket.Instances.Count; i++) {
                        var source = bucket.Instances[i].mesh;
                        if (source) vertices += Math.Max(1, source.vertexCount);
                    }
                    mesh.indexFormat = vertices > 60000 || bucket.Instances.Count > 20000
                        ? UnityEngine.Rendering.IndexFormat.UInt32
                        : UnityEngine.Rendering.IndexFormat.UInt16;
                    try {
                        mesh.CombineMeshes(bucket.Instances.ToArray(), true, true);
                    } catch (Exception error) {
                        Destroy(mesh);
                        context.ReportUnresolved("surface-combine-failed", "renderer", Role,
                            label + " (" + bucket.Ids.Count + " modules): " + error.Message);
                        if (bucket.Items != null) {
                            for (int i = 0; i < bucket.Items.Count; i++) {
                                var item = bucket.Items[i];
                                var placed = Place(context, item.module, item.entry, item.key, state);
                                surfaceCache.ApplyTactileColour(placed.View, item.module);
                                cb.Views.Add(placed.View);
                                cb.BuiltModules.Add(placed);
                                if (!string.IsNullOrEmpty(item.module.Id)) cb.ModuleCount++;
                            }
                        }
                        continue;
                    }
                    go = new GameObject("surface " + label);
                    go.transform.SetParent(roleRoot, false);
                    go.AddComponent<MeshFilter>().sharedMesh = mesh;
                    var renderer = go.AddComponent<MeshRenderer>();
                    renderer.sharedMaterial = StationCommonMaterials.ResolveOutdoorSurfaceMaterial(bucket.Material);
                    renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                }
                state.Meshes.Add(mesh);
                cb.Meshes.Add(mesh);
                cb.Views.Add(go);
                if (bucket.SkipSpans) {
                    gradeBatchedCount += bucket.Ids.Count;
                    cb.ModuleCount += bucket.Ids.Count;
                } else {
                    multiPartBatchedIds ??= new HashSet<string>(StringComparer.Ordinal);
                    for (int i = 0; i < bucket.Ids.Count; i++) {
                        if (multiPartBatchedIds.Add(bucket.Ids[i])) cb.ModuleCount++;
                    }
                }
                int band = StationModuleLevels.Band(levelGrid, bk.Level);
                context.World.RegisterModule(Role, "", go, "batch",
                    new StationBox(bounds.min.x, bounds.min.z, bounds.min.y, bounds.max.x, bounds.max.z, bounds.max.y),
                    band, band, new[] { band }, bucket.Ids.ToArray(), bucket.Boxes.ToArray(),
                    bucket.IsGrade,
                    "batch z=" + bk.Level.ToString(CultureInfo.InvariantCulture),
                    bucket.Spans != null ? bucket.Spans.ToArray() : Array.Empty<StationBatchSpan>());
            }

            if (grassBuckets != null && grassMaterial != null) {
                foreach (var pair in grassBuckets) {
                    var gk = pair.Key;
                    var gb = pair.Value;
                    if (gb.Matrices.Count == 0) continue;
                    var (closeMesh, midMesh) = StationLawnGrass.GetMeshes(gk.Variant);
                    if (closeMesh == null) continue;
                    var label = gk.Label();
                    var bounds = gb.Bounds;
                    var boundsMesh = new Mesh { name = "grass " + label + " (bounds)", bounds = bounds };
                    var go = new GameObject("grass " + label);
                    go.transform.SetParent(roleRoot, false);
                    go.AddComponent<MeshFilter>().sharedMesh = boundsMesh;
                    var renderer = go.AddComponent<MeshRenderer>();
                    renderer.sharedMaterial = grassMaterial;
                    renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                    var batch = go.AddComponent<StationInstancedSurfaceBatch>();
                    batch.ConfigureGrass(closeMesh, midMesh, renderer, bounds, gb.Matrices);
                    var cb = EnsureChunkBucket(surfaceCache.Chunks, gk.ChunkX, gk.ChunkY);
                    cb.InstancedBatches.Add(batch);
                    cb.Meshes.Add(boundsMesh);
                    cb.Views.Add(go);
                    state.Meshes.Add(boundsMesh);
                    surfaceCache.Drawer.Add(batch);
                    int band = StationModuleLevels.Band(levelGrid, gk.Level);
                    context.World.RegisterModule(Role, "", go, "grass",
                        new StationBox(bounds.min.x, bounds.min.z, bounds.min.y, bounds.max.x, bounds.max.z, bounds.max.y),
                        band, band, new[] { band }, Array.Empty<string>(), Array.Empty<StationBox>(),
                        gk.Level == StationViewFeature.GroundZ,
                        "grass z=" + gk.Level.ToString(CultureInfo.InvariantCulture),
                        Array.Empty<StationBatchSpan>());
                }
            }

            state.Count += gradeBatchedCount + (multiPartBatchedIds != null ? multiPartBatchedIds.Count : 0);
            foreach (var item in fallback) {
                var placed = Place(context, item.module, item.entry, item.key, state);
                surfaceCache.ApplyTactileColour(placed.View, item.module);
                SurfaceWorldCache.ApplyFloorMarkArtwork(placed.View, item.module, context.Document);
                var cb = EnsureChunkBucket(surfaceCache.Chunks, ChunkCoord(item.module.X), ChunkCoord(item.module.Y));
                cb.Views.Add(placed.View);
                cb.BuiltModules.Add(placed);
                if (!string.IsNullOrEmpty(item.module.Id)) cb.ModuleCount++;
            }

            if (tempClippedMeshes != null) {
                for (int i = 0; i < tempClippedMeshes.Count; i++) {
                    var m = tempClippedMeshes[i];
                    if (m == null) continue;
                    if (Application.isPlaying) UnityEngine.Object.Destroy(m);
                    else UnityEngine.Object.DestroyImmediate(m);
                }
            }

            if (state.Count == 0 && buckets.Count == 0) {
                context.ReportUnresolved("surface-empty", "renderer", Role,
                    "No sidewalk/lawn/tactile/floor-mark tile was drawn for this station.");
            }
        }

        static bool IsRampType(string type) =>
            type == "stair" || type == "escalator" || type == "walkway" || type == "lift";

        static bool AffectsTactile(string type) =>
            type == "tactile" || type == "gate" || type == "door" || type == "psd" || type == "stair" || type == "escalator";

        static void MarkTactileNeighbourChunks(HashSet<(int CX, int CY)> dirtyChunks, StationModuleRecord mod) {
            if (mod == null) return;
            int x0 = mod.X - 2, x1 = mod.X + Math.Max(1, mod.Width) + 1;
            int y0 = mod.Y - 2, y1 = mod.Y + Math.Max(1, mod.Depth) + 1;
            for (int cy = ChunkCoord(y0); cy <= ChunkCoord(y1); cy++) {
                for (int cx = ChunkCoord(x0); cx <= ChunkCoord(x1); cx++) {
                    dirtyChunks.Add((cx, cy));
                }
            }
        }

        static void MarkExitFloorChunks(HashSet<(int CX, int CY)> dirtyChunks, StationModuleRecord exitRecord) {
            if (exitRecord == null) return;
            var box = StationFootprints.ExitFloorBounds(exitRecord);
            int cx0 = ChunkCoord((int)Math.Floor(box.X0) - 1);
            int cx1 = ChunkCoord((int)Math.Ceiling(box.X1));
            int cy0 = ChunkCoord((int)Math.Floor(box.Y0) - 1);
            int cy1 = ChunkCoord((int)Math.Ceiling(box.Y1));
            for (int cy = cy0; cy <= cy1; cy++) {
                for (int cx = cx0; cx <= cx1; cx++) {
                    dirtyChunks.Add((cx, cy));
                }
            }
        }

        public override bool TryStageLocalDelta(
            StationLocalDeltaContext context,
            out IStationLocalRendererStage stage,
            out string fallbackReason) {
            stage = null;
            fallbackReason = null;
            var state = StateOf(context.World);
            var cache = SurfaceCacheOf(context.World);
            if (state == null || cache == null) {
                fallbackReason = "no-surface-state";
                return false;
            }

            var dirtyChunks = new HashSet<(int CX, int CY)>();
            var removedSurfaceIds = new HashSet<string>(StringComparer.Ordinal);
            var addedOrUpdatedSurfaceByChunk = new Dictionary<(int CX, int CY), List<string>>();
            bool hiddenDepsChanged = false;
            var delta = context.Delta;

            for (int i = 0; i < delta.RemovedModules.Count; i++) {
                var id = delta.RemovedModules[i];
                if (!context.PrevIndex.TryGetModule(id, out var oldMod) || oldMod == null) continue;
                if (oldMod.Type == "exit") {
                    hiddenDepsChanged = true;
                    MarkExitFloorChunks(dirtyChunks, oldMod);
                }
                if (Owns(oldMod.Type)) {
                    removedSurfaceIds.Add(id);
                    if (cache.ModuleToChunk.TryGetValue(id, out var oldCk)) dirtyChunks.Add(oldCk);
                    else dirtyChunks.Add((ChunkCoord(oldMod.X), ChunkCoord(oldMod.Y)));
                    if (StationSurfaceRules.IsSurface(oldMod.Type)) MarkTactileNeighbourChunks(dirtyChunks, oldMod);
                }
                if (AffectsTactile(oldMod.Type)) MarkTactileNeighbourChunks(dirtyChunks, oldMod);
                if (IsRampType(oldMod.Type)) {
                    hiddenDepsChanged = true;
                    var holes = StationRampOpenings.RampOpeningsAtLevel(new[] { oldMod.Facts }, StationPaintSnapshot.GroundZ);
                    foreach (var hole in holes) dirtyChunks.Add((ChunkCoord(hole.X), ChunkCoord(hole.Y)));
                }
            }
            for (int i = 0; i < delta.ChangedModules.Count; i++) {
                var mod = delta.ChangedModules[i];
                if (mod == null) continue;
                if (mod.Type == "exit") {
                    hiddenDepsChanged = true;
                    MarkExitFloorChunks(dirtyChunks, mod);
                    if (context.PrevIndex.TryGetModule(mod.Id, out var prevExit) && prevExit != null) {
                        MarkExitFloorChunks(dirtyChunks, prevExit);
                    }
                }
                if (Owns(mod.Type)) {
                    var nextCk = (ChunkCoord(mod.X), ChunkCoord(mod.Y));
                    dirtyChunks.Add(nextCk);
                    if (cache.ModuleToChunk.TryGetValue(mod.Id, out var oldCk)) {
                        dirtyChunks.Add(oldCk);
                        removedSurfaceIds.Add(mod.Id);
                    } else if (context.PrevIndex.TryGetModule(mod.Id, out var prevMod) && prevMod != null) {
                        dirtyChunks.Add((ChunkCoord(prevMod.X), ChunkCoord(prevMod.Y)));
                        removedSurfaceIds.Add(mod.Id);
                    }
                    if (!addedOrUpdatedSurfaceByChunk.TryGetValue(nextCk, out var list)) {
                        addedOrUpdatedSurfaceByChunk[nextCk] = list = new List<string>(2);
                    }
                    list.Add(mod.Id);
                    if (StationSurfaceRules.IsSurface(mod.Type)) MarkTactileNeighbourChunks(dirtyChunks, mod);
                }
                if (AffectsTactile(mod.Type)) MarkTactileNeighbourChunks(dirtyChunks, mod);
                if (IsRampType(mod.Type)) {
                    hiddenDepsChanged = true;
                    var holes = StationRampOpenings.RampOpeningsAtLevel(new[] { mod.Facts }, StationPaintSnapshot.GroundZ);
                    foreach (var hole in holes) dirtyChunks.Add((ChunkCoord(hole.X), ChunkCoord(hole.Y)));
                    if (context.PrevIndex.TryGetModule(mod.Id, out var prevRamp) && prevRamp != null) {
                        var prevHoles = StationRampOpenings.RampOpeningsAtLevel(new[] { prevRamp.Facts }, StationPaintSnapshot.GroundZ);
                        foreach (var hole in prevHoles) dirtyChunks.Add((ChunkCoord(hole.X), ChunkCoord(hole.Y)));
                    }
                }
            }

            if (context.VisualChangedLineIds.Count > 0) {
                var marks = context.NextIndex.ModulesOfType("floor-mark");
                for (int i = 0; i < marks.Count; i++) {
                    var m = marks[i];
                    if (m != null && string.Equals(m.Config.Text("variant"), "direction", StringComparison.Ordinal)) {
                        dirtyChunks.Add((ChunkCoord(m.X), ChunkCoord(m.Y)));
                    }
                }
            }

            if (context.CellsChanged) {
                for (int i = 0; i < delta.RemovedCells.Count; i++) {
                    var k = delta.RemovedCells[i];
                    bool wasVoid = context.PrevIndex.GetCell(k.X, k.Y, k.Z) is StationCellRecord pc && !pc.IsSolid;
                    if (wasVoid) {
                        var ck = (ChunkCoord(k.X), ChunkCoord(k.Y));
                        if (cache.Chunks.ContainsKey(ck)) dirtyChunks.Add(ck);
                    }
                }
                for (int i = 0; i < delta.ChangedCells.Count; i++) {
                    var c = delta.ChangedCells[i];
                    bool wasVoid = context.PrevIndex.GetCell(c.X, c.Y, c.Z) is StationCellRecord pc && !pc.IsSolid;
                    bool isVoid = !c.IsSolid;
                    if (wasVoid != isVoid) {
                        var ck = (ChunkCoord(c.X), ChunkCoord(c.Y));
                        if (cache.Chunks.ContainsKey(ck)) dirtyChunks.Add(ck);
                    }
                }
            }

            if (dirtyChunks.Count == 0 && !hiddenDepsChanged) return true;

            var catalogue = context.World.Catalogue;
            if (dirtyChunks.Count > 0 && catalogue == null) {
                fallbackReason = "surface-no-catalogue";
                return false;
            }

            var dirtyList = new List<(int CX, int CY)>(dirtyChunks);
            var stagedChunks = new Dictionary<(int CX, int CY), SurfaceChunkBucket>(dirtyList.Count);
            var stagedChunkModuleIds = new Dictionary<(int CX, int CY), HashSet<string>>(dirtyList.Count);
            var grid = StationLevelGrid.FromDocument(context.NextDocument);

            var candidateTiles = new List<ModuleFacts>();
            bool anyGradeTile = false;
            bool anyTactileTile = false;
            for (int i = 0; i < dirtyList.Count; i++) {
                var ck = dirtyList[i];
                var nextIds = cache.ChunkModuleIds.TryGetValue(ck, out var existingSet)
                    ? new HashSet<string>(existingSet, StringComparer.Ordinal)
                    : new HashSet<string>(StringComparer.Ordinal);
                foreach (var rid in removedSurfaceIds) nextIds.Remove(rid);
                if (addedOrUpdatedSurfaceByChunk.TryGetValue(ck, out var addedList)) {
                    for (int a = 0; a < addedList.Count; a++) nextIds.Add(addedList[a]);
                }
                stagedChunkModuleIds[ck] = nextIds;
                foreach (var id in nextIds) {
                    if (!context.NextIndex.TryGetModule(id, out var rec) || rec == null) continue;
                    candidateTiles.Add(rec.Facts);
                    if (string.Equals(rec.Type, "sidewalk", StringComparison.Ordinal) ||
                        string.Equals(rec.Type, "lawn", StringComparison.Ordinal)) {
                        anyGradeTile = true;
                    } else if (string.Equals(rec.Type, "tactile", StringComparison.Ordinal)) {
                        anyTactileTile = true;
                    }
                }
            }

            SurfaceHidden nextCachedHidden = null;
            SurfaceHidden hidden = null;
            if (hiddenDepsChanged || cache.CachedHidden == null) {
                var rampAndExit = context.GetNextFactsOfTypes("stair", "escalator", "walkway", "exit");
                nextCachedHidden = new SurfaceHidden(context.NextIndex, rampAndExit);
                hidden = nextCachedHidden;
            } else if (anyGradeTile) {
                hidden = cache.CachedHidden.WithIndex(context.NextIndex);
                nextCachedHidden = hidden;
            }

            if (dirtyList.Count == 0) {
                stage = new StagedSurfaceDelta(state, cache, dirtyList, stagedChunks, stagedChunkModuleIds,
                    removedSurfaceIds, nextCachedHidden);
                return true;
            }

            List<ModuleFacts> tactileNeighbors = null;
            if (anyTactileTile) {
                var allTactile = context.NextIndex.ModulesOfType("tactile");
                tactileNeighbors = new List<ModuleFacts>(Math.Min(allTactile.Count, candidateTiles.Count + 64));
                for (int i = 0; i < allTactile.Count; i++) {
                    var tm = allTactile[i];
                    if (tm == null) continue;
                    int tcx = ChunkCoord(tm.X), tcy = ChunkCoord(tm.Y);
                    bool nearDirty = false;
                    for (int dcy = -1; dcy <= 1 && !nearDirty; dcy++) {
                        for (int dcx = -1; dcx <= 1; dcx++) {
                            if (dirtyChunks.Contains((tcx + dcx, tcy + dcy))) { nearDirty = true; break; }
                        }
                    }
                    if (nearDirty) tactileNeighbors.Add(tm.Facts);
                }
            }

            var prefabPartsCache = new Dictionary<GameObject, (SurfacePart[] Parts, bool Readable)>();
            var grassMaterial = SystemInfo.supportsInstancing ? StationLawnGrass.SharedMaterial() : null;
            Dictionary<GrassBucketKey, GrassBucket> grassBuckets = null;
            List<Mesh> tempClippedMeshes = null;
            var buckets = new Dictionary<string, List<CombineInstance>>(StringComparer.Ordinal);
            var bucketChunk = new Dictionary<string, (int CX, int CY)>(StringComparer.Ordinal);
            var bucketMaterial = new Dictionary<string, Material>(StringComparer.Ordinal);
            var bucketBounds = new Dictionary<string, Bounds>(StringComparer.Ordinal);
            var bucketLevel = new Dictionary<string, int>(StringComparer.Ordinal);
            var bucketIds = new Dictionary<string, List<string>>(StringComparer.Ordinal);
            var bucketBoxes = new Dictionary<string, List<StationBox>>(StringComparer.Ordinal);
            var bucketSpans = new Dictionary<string, List<StationBatchSpan>>(StringComparer.Ordinal);
            var bucketInstanceSources = new Dictionary<string, List<int>>(StringComparer.Ordinal);
            var bucketTriangles = new Dictionary<string, int>(StringComparer.Ordinal);
            var bucketItems = new Dictionary<string, List<(ModuleFacts module, RuntimeCatalogue.Entry entry, string key)>>(StringComparer.Ordinal);
            var bucketGrade = new Dictionary<string, bool>(StringComparer.Ordinal);
            var bucketCanInstance = new Dictionary<string, bool>(StringComparer.Ordinal);
            var fallback = new List<(ModuleFacts module, RuntimeCatalogue.Entry entry, string key)>();
            var parts = new List<SurfacePart>(8);

            try {
                for (int i = 0; i < candidateTiles.Count; i++) {
                    var module = candidateTiles[i];
                    int chunkX = ChunkCoord(module.X);
                    int chunkY = ChunkCoord(module.Y);
                    var cb = EnsureChunkBucket(stagedChunks, chunkX, chunkY);

                    if (hidden != null && hidden.IsHidden(module, out var hiddenReason)) {
                        var placeholder = new GameObject((string.IsNullOrEmpty(module.Id) ? "tile" : module.Id) + " hidden");
                        placeholder.transform.SetParent(context.StagingRoot, false);
                        placeholder.transform.SetPositionAndRotation(ModulePlacement.Position(module, (RuntimeCatalogue.Entry)null),
                            ModulePlacement.Rotation(module.Rotation));
                        var builtHidden = new BuiltModule { ModuleId = module.Id, Type = module.Type, View = placeholder, Key = "" };
                        cb.Views.Add(placeholder);
                        cb.BuiltModules.Add(builtHidden);
                        if (!string.IsNullOrEmpty(module.Id)) cb.ModuleCount++;
                        cb.Records.Add(new StationViewRecord {
                            Role = Role, ModuleId = module.Id, Part = "hidden", View = placeholder,
                            Bounds = BoxOf(module), HasBounds = true, LevelMin = module.Z, LevelMax = module.Z + 1,
                        });
                        context.ReportUnresolved("outdoor-surface-hidden", module.Type, module.Id, hiddenReason);
                        continue;
                    }

                    var visual = ModuleViews.Resolve(module, Array.Empty<ModuleFacts>(), catalogue);
                    if (visual.Kind == ModuleViewKind.None) continue;
                    if (!visual.HasModel || !catalogue.TryGet(visual.Key, out var entry) || entry.prefab == null) {
                        if (!visual.HasModel) {
                            context.ReportUnresolved("module-group", module.Type, module.Id,
                                "unresolved:" + (visual.Detail.Length > 0 ? visual.Detail : "no-view"));
                        } else {
                            context.ReportUnresolved("module-group", module.Type, module.Id, "unresolved:no-prefab:" + visual.Key);
                        }
                        continue;
                    }

                    if (!prefabPartsCache.TryGetValue(entry.prefab, out var cachedPrefab)) {
                        EnumerateParts(entry.prefab, parts);
                        bool readable = parts.Count > 0;
                        for (int p = 0; readable && p < parts.Count; p++) {
                            if (!parts[p].Mesh.isReadable) readable = false;
                        }
                        cachedPrefab = (parts.ToArray(), readable);
                        prefabPartsCache[entry.prefab] = cachedPrefab;
                    }
                    if (!cachedPrefab.Readable) {
                        fallback.Add((module, entry, visual.Key));
                        continue;
                    }
                    parts.Clear();
                    var tactileColour = string.Equals(module.Type, "tactile", StringComparison.Ordinal)
                        ? module.Config.Text("colour") : "";
                    bool isDirectionMark = StationFloorMarkArtwork.IsDirectionMark(module);
                    for (int p = 0; p < cachedPrefab.Parts.Length; p++) {
                        var part = cachedPrefab.Parts[p];
                        var mat = tactileColour.Length > 0
                            ? cache.TactileMaterialFor(part.Material, tactileColour)
                            : isDirectionMark
                                ? StationFloorMarkArtwork.MaterialFor(part.Material, module, context.NextDocument)
                                : part.Material;
                        parts.Add(mat == part.Material ? part : new SurfacePart(part.Mesh, part.Submesh, mat, part.Local));
                    }

                    if (StationTactileArms.Applies(module)) {
                        var junctionPoly = StationTactileArms.AngledJunctionPolygon(module, tactileNeighbors);
                        var armMaterial = parts[0].Material;
                        if (junctionPoly != null && armMaterial) {
                            var junctionMesh = TactileAngledJunctionMesh(junctionPoly);
                            if (junctionMesh) {
                                parts.Clear();
                                parts.Add(new SurfacePart(junctionMesh, 0, armMaterial, Matrix4x4.identity));
                            }
                        } else {
                            var straightArms = StationTactileArms.Arms(module, tactileNeighbors);
                            bool isStrip = string.Equals(module.Config.Text("variant"), "warning-strip", StringComparison.Ordinal);
                            for (int a = 0; a < straightArms.Count; a++) {
                                var armMesh = TactileArmMesh(isStrip, straightArms[a]);
                                if (!armMesh || !armMaterial) continue;
                                parts.Add(new SurfacePart(armMesh, 0, armMaterial, Matrix4x4.identity));
                            }
                        }
                    } else if (string.Equals(module.Type, "tactile", StringComparison.Ordinal)) {
                        var armMaterial = parts[0].Material;
                        if (armMaterial && StationTactileArms.TryGuideTrim(module, tactileNeighbors, out float gx0, out float gx1)) {
                            var trimMesh = TactileTrimmedGuideMesh(gx0, gx1);
                            if (trimMesh) {
                                parts.Clear();
                                parts.Add(new SurfacePart(trimMesh, 0, armMaterial, Matrix4x4.identity));
                            }
                        }
                        var angledArms = StationTactileArms.AngledArms(module, tactileNeighbors);
                        for (int a = 0; a < angledArms.Count; a++) {
                            var armMesh = TactileAngledArmMesh(angledArms[a]);
                            if (!armMesh || !armMaterial) continue;
                            parts.Add(new SurfacePart(armMesh, 0, armMaterial, Matrix4x4.identity));
                        }
                    }

                    var pivot = string.Equals(module.Type, "floor-mark", StringComparison.Ordinal)
                        ? FloorMarkPivot(module, entry)
                        : Pivot(module, entry);
                    pivot.y += StationOutdoorSurfaceLift.ForIndex(context.NextIndex).LiftOf(module);
                    bool isSurfaceType = string.Equals(module.Type, "sidewalk", StringComparison.Ordinal) ||
                        string.Equals(module.Type, "lawn", StringComparison.Ordinal);
                    double[][] surfacePatches = null;
                    bool isPatchedSurface = isSurfaceType && StationSurfaceRules.TryReadPatches(module.Config, out surfacePatches) && surfacePatches.Length > 0;
                    if (isPatchedSurface && parts.Count > 0) {
                        var surfaceMat = parts[0].Material;
                        bool flat = StationSurfaceRules.IsFlat(module);
                        string variant = module.Config.Text("variant");
                        var clippedMesh = StationClippedSurfaceMesh.Build(module.Type, variant, flat, surfacePatches, ModelDetailTiers.IsLow(ModelDetailTiers.Active));
                        parts.Clear();
                        parts.Add(new SurfacePart(clippedMesh, 0, surfaceMat, Matrix4x4.identity));
                        (tempClippedMeshes ??= new List<Mesh>()).Add(clippedMesh);
                        if (grassMaterial != null && string.Equals(module.Type, "lawn", StringComparison.Ordinal)) {
                            var clippedGrass = StationLawnGrass.BuildClippedMesh(variant, surfacePatches);
                            if (clippedGrass != null) {
                                var grassLocal = Matrix4x4.Translate(new Vector3(0f, StationLawnGrass.GrassRootOffsetY(flat, variant), 0f));
                                parts.Add(new SurfacePart(clippedGrass, 0, grassMaterial, grassLocal));
                                tempClippedMeshes.Add(clippedGrass);
                            }
                        }
                    }
                    var placement = Matrix4x4.TRS(pivot, ModulePlacement.Rotation(module), isPatchedSurface ? Vector3.one : SurfaceScale(module));
                    if (!isPatchedSurface && grassMaterial != null && string.Equals(module.Type, "lawn", StringComparison.Ordinal)) {
                        grassBuckets ??= new Dictionary<GrassBucketKey, GrassBucket>();
                        AddGrassInstance(grassBuckets, chunkX, chunkY, module, pivot);
                    }
                    StationBox tileBox = default;
                    bool hasTileBox = !string.IsNullOrEmpty(module.Id) && TryDocumentBounds(placement, parts, out tileBox);
                    string bucketVisualKey = isPatchedSurface ? visual.Key + "|patched" : visual.Key;
                    for (int p = 0; p < parts.Count; p++) {
                        var part = parts[p];
                        var bucketKey = chunkX + "," + chunkY + "|" + module.Z + "|" + bucketVisualKey + "|" + part.Material.name;
                        if (!buckets.TryGetValue(bucketKey, out var list)) {
                            buckets[bucketKey] = list = new List<CombineInstance>();
                            bucketChunk[bucketKey] = (chunkX, chunkY);
                            bucketMaterial[bucketKey] = part.Material;
                            bucketBounds[bucketKey] = new Bounds(pivot, Vector3.zero);
                            bucketLevel[bucketKey] = module.Z;
                            bucketIds[bucketKey] = new List<string>();
                            bucketBoxes[bucketKey] = new List<StationBox>();
                            bucketSpans[bucketKey] = new List<StationBatchSpan>();
                            bucketInstanceSources[bucketKey] = new List<int>();
                            bucketTriangles[bucketKey] = 0;
                            bucketItems[bucketKey] = new List<(ModuleFacts, RuntimeCatalogue.Entry, string)>();
                            bucketGrade[bucketKey] = StationViewFeature.IsGradeModule(module);
                            bucketCanInstance[bucketKey] = isSurfaceType && !isPatchedSurface;
                        }
                        var matrix = placement * part.Local;
                        int startTriangle = bucketTriangles[bucketKey];
                        int partTriangles = part.Mesh.GetTopology(part.Submesh) == MeshTopology.Triangles
                            ? (int)(part.Mesh.GetIndexCount(part.Submesh) / 3)
                            : 0;
                        bucketTriangles[bucketKey] = startTriangle + partTriangles;
                        list.Add(new CombineInstance { mesh = part.Mesh, subMeshIndex = part.Submesh, transform = matrix });
                        var bounds = bucketBounds[bucketKey];
                        EncapsulateTransformed(part.Mesh.bounds, matrix, ref bounds);
                        bucketBounds[bucketKey] = bounds;
                        var ids = bucketIds[bucketKey];
                        int sourceIndex = -1;
                        if (!string.IsNullOrEmpty(module.Id)) {
                            if (ids.Count > 0 && string.Equals(ids[ids.Count - 1], module.Id, StringComparison.Ordinal)) {
                                sourceIndex = ids.Count - 1;
                            } else {
                                sourceIndex = ids.IndexOf(module.Id);
                            }
                            if (sourceIndex < 0) {
                                sourceIndex = ids.Count;
                                ids.Add(module.Id);
                                bucketBoxes[bucketKey].Add(hasTileBox ? tileBox : BoxOf(module));
                            }
                        }
                        bucketInstanceSources[bucketKey].Add(sourceIndex);
                        if (sourceIndex >= 0 && partTriangles > 0) {
                            var spans = bucketSpans[bucketKey];
                            if (spans.Count > 0) {
                                var last = spans[spans.Count - 1];
                                if (last.SourceIndex == sourceIndex && last.StartTriangle + last.TriangleCount == startTriangle) {
                                    spans[spans.Count - 1] = new StationBatchSpan(sourceIndex, last.StartTriangle,
                                        last.TriangleCount + partTriangles);
                                } else {
                                    spans.Add(new StationBatchSpan(sourceIndex, startTriangle, partTriangles));
                                }
                            } else {
                                spans.Add(new StationBatchSpan(sourceIndex, startTriangle, partTriangles));
                            }
                        }
                        if (p == 0) bucketItems[bucketKey].Add((module, entry, visual.Key));
                    }
                }

                var seenChunkModuleIds = new Dictionary<(int CX, int CY), HashSet<string>>();
                foreach (var pair in buckets) {
                    var (cx, cy) = bucketChunk[pair.Key];
                    var cb = EnsureChunkBucket(stagedChunks, cx, cy);
                    bool isGrade = bucketGrade.TryGetValue(pair.Key, out bool gFlag) && gFlag;
                    bool canInstanceSurface = bucketCanInstance.TryGetValue(pair.Key, out bool ciFlag) && ciFlag;
                    var bounds = bucketBounds[pair.Key];
                    Mesh mesh;
                    GameObject go;
                    if (CanInstanceBucket(canInstanceSurface, pair.Value)) {
                        mesh = new Mesh { name = "surface " + pair.Key + " (bounds)", bounds = bounds };
                        go = new GameObject("surface " + pair.Key);
                        go.transform.SetParent(context.StagingRoot, false);
                        go.AddComponent<MeshFilter>().sharedMesh = mesh;
                        var renderer = go.AddComponent<MeshRenderer>();
                        renderer.sharedMaterial = cache.InstancedMaterialFor(bucketMaterial[pair.Key]);
                        renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                        var batch = go.AddComponent<StationInstancedSurfaceBatch>();
                        batch.Configure(pair.Value[0].mesh, pair.Value[0].subMeshIndex, renderer, bounds,
                            pair.Value, bucketIds[pair.Key].Count, bucketInstanceSources[pair.Key]);
                        cb.InstancedBatches.Add(batch);
                    } else {
                        mesh = new Mesh { name = "surface " + pair.Key };
                        long vertices = 0;
                        for (int i = 0; i < pair.Value.Count; i++) {
                            var source = pair.Value[i].mesh;
                            if (source) vertices += Math.Max(1, source.vertexCount);
                        }
                        mesh.indexFormat = vertices > 60000 || pair.Value.Count > 20000
                            ? UnityEngine.Rendering.IndexFormat.UInt32
                            : UnityEngine.Rendering.IndexFormat.UInt16;
                        try {
                            mesh.CombineMeshes(pair.Value.ToArray(), true, true);
                        } catch (Exception error) {
                            Destroy(mesh);
                            context.ReportUnresolved("surface-combine-failed", "renderer", Role,
                                pair.Key + " (" + bucketIds[pair.Key].Count + " modules): " + error.Message);
                            if (bucketItems.TryGetValue(pair.Key, out var individually)) {
                                fallback.AddRange(individually);
                            }
                            continue;
                        }
                        go = new GameObject("surface " + pair.Key);
                        go.transform.SetParent(context.StagingRoot, false);
                        go.AddComponent<MeshFilter>().sharedMesh = mesh;
                        var renderer = go.AddComponent<MeshRenderer>();
                        renderer.sharedMaterial = StationCommonMaterials.ResolveOutdoorSurfaceMaterial(bucketMaterial[pair.Key]);
                        renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                    }
                    cb.Meshes.Add(mesh);
                    cb.Views.Add(go);
                    if (!seenChunkModuleIds.TryGetValue((cx, cy), out var seenInChunk)) {
                        seenChunkModuleIds[(cx, cy)] = seenInChunk = new HashSet<string>(StringComparer.Ordinal);
                    }
                    for (int i = 0; i < bucketIds[pair.Key].Count; i++) {
                        if (seenInChunk.Add(bucketIds[pair.Key][i])) cb.ModuleCount++;
                    }
                    int band = StationModuleLevels.Band(grid, bucketLevel[pair.Key]);
                    cb.Records.Add(new StationViewRecord {
                        Role = Role, ModuleId = "", Part = "batch", View = go,
                        Bounds = new StationBox(bounds.min.x, bounds.min.z, bounds.min.y, bounds.max.x, bounds.max.z, bounds.max.y),
                        HasBounds = true, LevelMin = band, LevelMax = band, LevelBands = new[] { band },
                        SourceIds = bucketIds[pair.Key].ToArray(),
                        SourceBounds = bucketBoxes[pair.Key].ToArray(),
                        SourceSpans = bucketSpans[pair.Key].ToArray(),
                        GradeOwned = isGrade,
                        GradeNote = "batch z=" + bucketLevel[pair.Key].ToString(CultureInfo.InvariantCulture),
                    });
                }

                if (grassBuckets != null && grassMaterial != null) {
                    foreach (var pair in grassBuckets) {
                        var gk = pair.Key;
                        var gb = pair.Value;
                        if (gb.Matrices.Count == 0) continue;
                        var (closeMesh, midMesh) = StationLawnGrass.GetMeshes(gk.Variant);
                        if (closeMesh == null) continue;
                        var label = gk.Label();
                        var bounds = gb.Bounds;
                        var boundsMesh = new Mesh { name = "grass " + label + " (bounds)", bounds = bounds };
                        var go = new GameObject("grass " + label);
                        go.transform.SetParent(context.StagingRoot, false);
                        go.AddComponent<MeshFilter>().sharedMesh = boundsMesh;
                        var renderer = go.AddComponent<MeshRenderer>();
                        renderer.sharedMaterial = grassMaterial;
                        renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                        var batch = go.AddComponent<StationInstancedSurfaceBatch>();
                        batch.ConfigureGrass(closeMesh, midMesh, renderer, bounds, gb.Matrices);
                        var cb = EnsureChunkBucket(stagedChunks, gk.ChunkX, gk.ChunkY);
                        cb.InstancedBatches.Add(batch);
                        cb.Meshes.Add(boundsMesh);
                        cb.Views.Add(go);
                        int band = StationModuleLevels.Band(grid, gk.Level);
                        cb.Records.Add(new StationViewRecord {
                            Role = Role, ModuleId = "", Part = "grass", View = go,
                            Bounds = new StationBox(bounds.min.x, bounds.min.z, bounds.min.y, bounds.max.x, bounds.max.z, bounds.max.y),
                            HasBounds = true, LevelMin = band, LevelMax = band, LevelBands = new[] { band },
                            SourceIds = Array.Empty<string>(),
                            SourceBounds = Array.Empty<StationBox>(),
                            SourceSpans = Array.Empty<StationBatchSpan>(),
                            GradeOwned = gk.Level == StationViewFeature.GroundZ,
                            GradeNote = "grass z=" + gk.Level.ToString(CultureInfo.InvariantCulture),
                        });
                    }
                }

                if (tempClippedMeshes != null) {
                    for (int i = 0; i < tempClippedMeshes.Count; i++) {
                        var m = tempClippedMeshes[i];
                        if (m == null) continue;
                        if (Application.isPlaying) UnityEngine.Object.Destroy(m);
                        else UnityEngine.Object.DestroyImmediate(m);
                    }
                }

                for (int i = 0; i < fallback.Count; i++) {
                    var item = fallback[i];
                    var modRec = context.NextIndex.GetModule(item.module.Id);
                    if (modRec == null) continue;
                    var go = UnityEngine.Object.Instantiate(item.entry.prefab, context.StagingRoot, false);
                    StationCommonMaterials.UpgradePrefabHierarchy(go, item.entry.prefab.name);
                    go.name = (string.IsNullOrEmpty(item.module.Id) ? "module" : item.module.Id) + " " + item.module.Type;
                    cache.ApplyTactileColour(go, item.module);
                    SurfaceWorldCache.ApplyFloorMarkArtwork(go, item.module, context.NextDocument);
                    go.transform.SetPositionAndRotation(ModulePlacement.Resolve(modRec, item.entry, context.NextIndex),
                        ModulePlacement.Rotation(item.module));
                    StationEditTrace.AddInstantiatedPrefab();
                    var built = new BuiltModule { ModuleId = item.module.Id, Type = item.module.Type, View = go, Key = item.key };
                    var cb = EnsureChunkBucket(stagedChunks, ChunkCoord(item.module.X), ChunkCoord(item.module.Y));
                    cb.Views.Add(go);
                    cb.BuiltModules.Add(built);
                    if (!string.IsNullOrEmpty(item.module.Id)) cb.ModuleCount++;
                    cb.Records.Add(new StationViewRecord {
                        Role = Role, ModuleId = item.module.Id, View = go,
                        LevelMin = item.module.Z, LevelMax = item.module.Z + 1,
                    });
                }

                stage = new StagedSurfaceDelta(state, cache, dirtyList, stagedChunks, stagedChunkModuleIds,
                    removedSurfaceIds, nextCachedHidden);
                return true;
            } catch {
                foreach (var bucket in stagedChunks.Values) {
                    for (int m = 0; m < bucket.Meshes.Count; m++) {
                        if (bucket.Meshes[m] != null) Destroy(bucket.Meshes[m]);
                    }
                    for (int v = 0; v < bucket.Views.Count; v++) {
                        if (bucket.Views[v] != null) Destroy(bucket.Views[v]);
                    }
                }
                throw;
            }
        }

        /// <summary>Grow `bounds` by a mesh bound under `matrix`, corner by corner.</summary>
        static void EncapsulateTransformed(Bounds local, Matrix4x4 matrix, ref Bounds bounds) {
            for (int corner = 0; corner < 8; corner++) {
                var point = new Vector3(
                    (corner & 1) == 0 ? local.min.x : local.max.x,
                    (corner & 2) == 0 ? local.min.y : local.max.y,
                    (corner & 4) == 0 ? local.min.z : local.max.z);
                bounds.Encapsulate(matrix.MultiplyPoint3x4(point));
            }
        }

        /// <summary>
        /// One batched tile's own document box, measured from its parts under the placement.
        /// This is the per-module contribution the pick index expands a combined batch into.
        /// </summary>
        static bool TryDocumentBounds(Matrix4x4 placement, List<SurfacePart> parts, out StationBox box) {
            box = default;
            var min = new Vector3(float.MaxValue, float.MaxValue, float.MaxValue);
            var max = new Vector3(float.MinValue, float.MinValue, float.MinValue);
            bool any = false;
            for (int p = 0; p < parts.Count; p++) {
                var part = parts[p];
                if (part.Mesh == null) continue;
                var matrix = placement * part.Local;
                var local = part.Mesh.bounds;
                for (int corner = 0; corner < 8; corner++) {
                    var world = matrix.MultiplyPoint3x4(new Vector3(
                        (corner & 1) == 0 ? local.min.x : local.max.x,
                        (corner & 2) == 0 ? local.min.y : local.max.y,
                        (corner & 4) == 0 ? local.min.z : local.max.z));
                    var document = StationCoordinates.WorldToDocument(world);
                    min = Vector3.Min(min, document);
                    max = Vector3.Max(max, document);
                    any = true;
                }
            }
            if (!any) return false;
            if (max.x < min.x || max.y < min.y || max.z < min.z) return false;
            // Planar floor decals (`floor-mark`) lie on a single elevation plane (`min.z == max.z`).
            // Pad a degenerate Z plane by ±0.1 mm so `StationBox.IsEmpty` stays false for picking
            // and bounds checks while preserving sub-millimetre accuracy.
            if (max.z - min.z < 1e-4f) {
                float mid = (min.z + max.z) * .5f;
                min.z = mid - 1e-4f;
                max.z = mid + 1e-4f;
            }
            box = new StationBox(min.x, min.y, min.z, max.x, max.y, max.z);
            return !box.IsEmpty;
        }

        /// <summary>
        /// A floor tile's placed pivot, including its authored `cfg.offset`. The source
        /// (`FloorMarkModel.build`) adds the offset to the group's `position.x/y` **after**
        /// `placeLocal`, so it is a document-axis translation, not a local offset under the
        /// tile's turn; `floorDecorBounds` adds it unrotated for the same reason. Every
        /// other surface tile keeps the generic pivot.
        /// </summary>
        public static Vector3 FloorMarkPivot(ModuleFacts module, RuntimeCatalogue.Entry entry) =>
            Pivot(module, entry) + FloorMarkOffset(module);

        /// <summary>A floor mark's saved offset as a Unity-space translation (document axes → world).</summary>
        public static Vector3 FloorMarkOffset(ModuleFacts module) {
            if (module == null ||
                !StationPlatformDoorways.TryMarkOffset(module.Config, out var x, out var y)) return Vector3.zero;
            return StationCoordinates.Point(new Vector3((float)x, (float)y, 0f));
        }

        /// <summary>
        /// The arm geometry `TactileModel.build` adds for one computed arm, in the tile's own
        /// frame: the arm slab and its dot field at the source's **signed** local step
        /// (`dx`, `dy` are each −1, 0 or 1 — RCA 15 §4). The source places the slab at
        /// `dx*0.3625, dy*0.3625`, so a west or south arm is emitted on that side of the tile;
        /// emitting every arm on the local +axis put 14 of the 30 applying Zoo arms on the
        /// wrong side (the oracle's signed arm list is the same fixture). Cached per
        /// (variant, direction) because every warning tile shares the mesh; it belongs to no
        /// world, so it is never destroyed with one.
        /// </summary>
        public static Mesh TactileArmMesh(bool strip, StationTactileArm arm) {
            if (arm.IsStandard) return TactileArmMesh(strip, arm.DX, arm.DY);
            string key = (strip ? "s:" : "w:") +
                Mathf.RoundToInt(arm.CX * 1000f) + ":" +
                Mathf.RoundToInt(arm.CY * 1000f) + ":" +
                Mathf.RoundToInt(arm.SX * 1000f) + ":" +
                Mathf.RoundToInt(arm.SY * 1000f);
            if (customTactileArmMeshes.TryGetValue(key, out var cached) && cached) return cached;
            var vertices = new List<Vector3>(160);
            var triangles = new List<int>(240);
            BoxFaces.AppendAxisAligned(vertices, triangles,
                new Vector3(arm.CX, .003f, arm.CY),
                new Vector3(arm.SX, .006f, arm.SY));
            float x0 = arm.CX - arm.SX * .5f + .065f;
            float x1 = arm.CX + arm.SX * .5f - .06f;
            float y0 = arm.CY - arm.SY * .5f + .065f;
            float y1 = arm.CY + arm.SY * .5f - .06f;
            for (float x = x0; x <= x1 + 1e-4f; x += .08f) {
                for (float y = y0; y <= y1 + 1e-4f; y += .08f) {
                    bool inBase = strip
                        ? (Mathf.Abs(x) < .45f && Mathf.Abs(y) < .2f)
                        : (Mathf.Abs(x) < .2f && Mathf.Abs(y) < .2f);
                    if (!inBase) AppendTactileDot(vertices, triangles, new Vector3(x, .009f, y));
                }
            }
            var mesh = new Mesh { name = "tactile arm " + key };
            mesh.SetVertices(vertices);
            mesh.SetTriangles(triangles, 0);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            customTactileArmMeshes[key] = mesh;
            return mesh;
        }

        static readonly Dictionary<string, Mesh> customTactileArmMeshes = new Dictionary<string, Mesh>(StringComparer.Ordinal);

        /// <summary>
        /// Angled tactile bridge mesh connecting across a construction-axis transition (blister dots
        /// for warning/warning-strip, or four lengthwise ribs for guide-to-guide transitions).
        /// </summary>
        /// <summary>Trimmed ribbed guide tile mesh over `[x0, x1]` when meeting a close cross-angle dotted junction.</summary>
        public static Mesh TactileTrimmedGuideMesh(float x0, float x1) {
            float len = x1 - x0;
            if (len < 0.05f) return null;
            string key = "tg:" + Mathf.RoundToInt(x0 * 1000f) + ":" + Mathf.RoundToInt(x1 * 1000f);
            if (customTactileArmMeshes.TryGetValue(key, out var cached) && cached) return cached;
            var vertices = new List<Vector3>(120);
            var triangles = new List<int>(180);
            float cx = (x0 + x1) * 0.5f;
            BoxFaces.AppendAxisAligned(vertices, triangles,
                new Vector3(cx, 0.003f, 0f),
                new Vector3(len, 0.006f, 0.45f));
            float ribLen = Mathf.Max(0.04f, len - 0.10f);
            float[] ribOffsets = { -0.15f, -0.05f, 0.05f, 0.15f };
            for (int r = 0; r < ribOffsets.Length; r++) {
                BoxFaces.AppendAxisAligned(vertices, triangles,
                    new Vector3(cx, 0.009f, ribOffsets[r]),
                    new Vector3(ribLen, 0.006f, 0.028f));
            }
            var mesh = new Mesh { name = "tactile trimmed guide " + key };
            mesh.SetVertices(vertices);
            mesh.SetTriangles(triangles, 0);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            customTactileArmMeshes[key] = mesh;
            return mesh;
        }

        /// <summary>
        /// Unified custom-shaped dotted tactile junction mesh for 2, 3, 4+ segments meeting across
        /// a construction-axis transition: flush 0.45 m port edges, mitered corners, 6 mm side walls,
        /// and a uniform 0.08 m interior blister dot grid.
        /// </summary>
        public static Mesh TactileAngledJunctionMesh(IReadOnlyList<Vector2> poly) {
            if (poly == null || poly.Count < 3) return null;
            var tris = StationTactileArms.TriangulateSimplePolygon(poly);
            if (tris.Count == 0) return null;
            var dots = StationTactileArms.JunctionDots(poly);
            const float yTop = 0.006f;
            var vertices = new List<Vector3>(poly.Count * 5 + dots.Count * 18);
            var triangles = new List<int>(tris.Count + poly.Count * 6 + dots.Count * 96);
            // Top face (+Y normal: reverse CCW 2D winding for left-handed Unity +Y).
            for (int i = 0; i < poly.Count; i++) {
                vertices.Add(new Vector3(poly[i].x, yTop, poly[i].y));
            }
            for (int i = 0; i < tris.Count; i += 3) {
                triangles.Add(tris[i]);
                triangles.Add(tris[i + 2]);
                triangles.Add(tris[i + 1]);
            }
            // Side walls around perimeter.
            for (int i = 0; i < poly.Count; i++) {
                var a = poly[i];
                var b = poly[(i + 1) % poly.Count];
                if ((b - a).sqrMagnitude < 1e-8f) continue;
                int s = vertices.Count;
                vertices.Add(new Vector3(a.x, 0f, a.y));
                vertices.Add(new Vector3(b.x, 0f, b.y));
                vertices.Add(new Vector3(b.x, yTop, b.y));
                vertices.Add(new Vector3(a.x, yTop, a.y));
                triangles.Add(s); triangles.Add(s + 2); triangles.Add(s + 1);
                triangles.Add(s); triangles.Add(s + 3); triangles.Add(s + 2);
            }
            // Uniform interior blister dots.
            for (int i = 0; i < dots.Count; i++) {
                AppendTactileDot(vertices, triangles, new Vector3(dots[i].x, 0.009f, dots[i].y));
            }
            var mesh = new Mesh { name = "tactile angled junction" };
            mesh.SetVertices(vertices);
            mesh.SetTriangles(triangles, 0);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }

        public static Mesh TactileAngledArmMesh(StationTactileAngledArm arm, bool strip = false, IReadOnlyList<StationTactileArm> straightArms = null) {
            if (arm.Reach <= 1e-4f) return null;
            bool cacheable = !arm.Blister || straightArms == null || straightArms.Count == 0;
            string key = (arm.Blister ? (strip ? "abs:" : "abw:") : "ag:") +
                Mathf.RoundToInt(arm.AngleRad * 1000f) + ":" +
                Mathf.RoundToInt(arm.Reach * 1000f) + ":" +
                Mathf.RoundToInt(arm.DotLimit * 1000f);
            if (cacheable && customTactileArmMeshes.TryGetValue(key, out var cached) && cached) return cached;
            var vertices = new List<Vector3>(192);
            var triangles = new List<int>(288);
            float c = Mathf.Cos(arm.AngleRad), s = Mathf.Sin(arm.AngleRad);
            if (arm.Blister) {
                float hx = strip ? 0.5f : 0.225f;
                float hy = 0.225f;
                const float hw = 0.225f;
                const float yTop = 0.006f;
                var ys = new List<float>(6) { -hw, hw };
                void AddY(float y) { if (y > -hw + 1e-5f && y < hw - 1e-5f) ys.Add(y); }
                AddY(-(c >= 0f ? hx : -hx) * s + (s >= 0f ? hy : -hy) * c);
                if (Mathf.Abs(s) > 1e-6f) AddY((arm.Reach * c - (c > 0f ? hx : -hx)) / s);
                if (Mathf.Abs(c) > 1e-6f) AddY(((s > 0f ? hy : -hy) - arm.Reach * s) / c);
                ys.Sort();
                var uniq = new List<float>(ys.Count);
                for (int i = 0; i < ys.Count; i++) {
                    if (uniq.Count == 0 || ys[i] - uniq[uniq.Count - 1] > 1e-5f) uniq.Add(ys[i]);
                }
                for (int i = 0; i + 1 < uniq.Count; i++) {
                    float z0 = uniq[i], z1 = uniq[i + 1];
                    float x0 = Mathf.Min(arm.Reach, StationTactileArms.AngledArmExitX(arm.AngleRad, z0, hx, hy));
                    float x1 = Mathf.Min(arm.Reach, StationTactileArms.AngledArmExitX(arm.AngleRad, z1, hx, hy));
                    if (arm.Reach - x0 <= 1e-4f && arm.Reach - x1 <= 1e-4f) continue;
                    int b = vertices.Count;
                    vertices.Add(new Vector3(x0, yTop, z0));
                    vertices.Add(new Vector3(x1, yTop, z1));
                    vertices.Add(new Vector3(arm.Reach, yTop, z1));
                    vertices.Add(new Vector3(arm.Reach, yTop, z0));
                    if (arm.Reach - x1 > 1e-4f) { triangles.Add(b); triangles.Add(b + 1); triangles.Add(b + 2); }
                    if (arm.Reach - x0 > 1e-4f) { triangles.Add(b); triangles.Add(b + 2); triangles.Add(b + 3); }
                }
                if (vertices.Count == 0) return null;
                if (arm.DotLimit >= 0.16f) {
                    float[] across = strip ? StripAcross : SquareAcross;
                    for (float x = strip ? 0.16f : 0.12f; x <= arm.DotLimit + 1e-4f; x += 0.08f) {
                        for (int j = 0; j < across.Length; j++) {
                            float y = across[j];
                            if (x < StationTactileArms.AngledArmExitX(arm.AngleRad, y, hx, hy) + 0.035f) continue;
                            if (straightArms != null && straightArms.Count > 0) {
                                float lx = x * c - y * s;
                                float ly = x * s + y * c;
                                bool hitsStraight = false;
                                for (int k = 0; k < straightArms.Count; k++) {
                                    var sa = straightArms[k];
                                    if (lx >= sa.CX - sa.SX * 0.5f - 0.03f && lx <= sa.CX + sa.SX * 0.5f + 0.03f &&
                                        ly >= sa.CY - sa.SY * 0.5f - 0.03f && ly <= sa.CY + sa.SY * 0.5f + 0.03f) {
                                        hitsStraight = true;
                                        break;
                                    }
                                }
                                if (hitsStraight) continue;
                            }
                            AppendTactileDot(vertices, triangles, new Vector3(x, 0.009f, y));
                        }
                    }
                }
            } else {
                BoxFaces.AppendAxisAligned(vertices, triangles,
                    new Vector3(arm.Reach * 0.5f, 0.0028f, 0f),
                    new Vector3(arm.Reach, 0.0056f, 0.45f));
                float ribLen = Mathf.Max(0.1f, arm.Reach - 0.08f);
                float[] ribOffsets = { -0.15f, -0.05f, 0.05f, 0.15f };
                for (int r = 0; r < ribOffsets.Length; r++) {
                    BoxFaces.AppendAxisAligned(vertices, triangles,
                        new Vector3(arm.Reach * 0.5f, 0.0086f, ribOffsets[r]),
                        new Vector3(ribLen, 0.0056f, 0.028f));
                }
            }
            for (int i = 0; i < vertices.Count; i++) {
                var v = vertices[i];
                vertices[i] = new Vector3(v.x * c - v.z * s, v.y, v.x * s + v.z * c);
            }
            var mesh = new Mesh { name = "tactile angled arm " + key };
            mesh.SetVertices(vertices);
            mesh.SetTriangles(triangles, 0);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            if (cacheable) customTactileArmMeshes[key] = mesh;
            return mesh;
        }

        public static Mesh TactileArmMesh(bool strip, int dx, int dy) {
            if (dx == 0 && dy == 0) return null;
            int slot = (strip ? 4 : 0) + (dx > 0 ? 0 : dx < 0 ? 1 : dy > 0 ? 2 : 3);
            if (tactileArmMeshes[slot]) return tactileArmMeshes[slot];
            var vertices = new List<Vector3>(96);
            var triangles = new List<int>(144);
            // `slab(g, tactile, dx*0.3625, dy*0.3625, .003, dx?0.275:0.45, dy?0.275:0.45, .006)`:
            // the arm reaches from the centre square's edge (.225) to the cell edge (.5), on the
            // side the signed step names.
            BoxFaces.AppendAxisAligned(vertices, triangles,
                new Vector3(dx * .3625f, .003f, dy * .3625f),
                new Vector3(dx != 0 ? .275f : .45f, .006f, dy != 0 ? .275f : .45f));
            // The dot field. A strip's crosswise arm dots sit at along .24/.32/.40 across −.16…+.16;
            // the junction square's at .28/.36/.44 across −.12…+.12 — the source's two grids differ,
            // so they are two meshes and neither duplicates a dot the prefab already draws. The
            // along coordinate keeps the arm's sign.
            float[] along = strip ? StripAlong : SquareAlong;
            float[] across = strip ? StripAcross : SquareAcross;
            for (int i = 0; i < along.Length; i++) {
                for (int j = 0; j < across.Length; j++) {
                    float x = dx != 0 ? dx * along[i] : across[j];
                    float z = dy != 0 ? dy * along[i] : across[j];
                    AppendTactileDot(vertices, triangles, new Vector3(x, .009f, z));
                }
            }
            var mesh = new Mesh {
                name = "tactile arm " + (strip ? "strip" : "warning") + " " + (dx > 0 ? "+x" : dx < 0 ? "-x" : dy > 0 ? "+y" : "-y"),
            };
            mesh.SetVertices(vertices);
            mesh.SetTriangles(triangles, 0);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            tactileArmMeshes[slot] = mesh;
            return mesh;
        }

        static readonly Mesh[] tactileArmMeshes = new Mesh[8];
        static readonly float[] StripAlong = { .24f, .32f, .40f };
        static readonly float[] StripAcross = { -.16f, -.08f, 0f, .08f, .16f };
        static readonly float[] SquareAlong = { .28f, .36f, .44f };
        static readonly float[] SquareAcross = { -.12f, -.04f, .04f, .12f };

        /// <summary>One tactile dot: `CylinderGeometry(.022, .025, .006, 8)` standing on the tile.</summary>
        static void AppendTactileDot(List<Vector3> vertices, List<int> triangles, Vector3 at) {
            const int segments = 8;
            float top = at.y + .003f, bottom = at.y - .003f;
            int start = vertices.Count;
            for (int ring = 0; ring < 2; ring++) {
                float radius = ring == 0 ? .025f : .022f;
                float y = ring == 0 ? bottom : top;
                for (int i = 0; i < segments; i++) {
                    float angle = Mathf.PI * 2f * i / segments;
                    vertices.Add(new Vector3(at.x + Mathf.Cos(angle) * radius, y, at.z + Mathf.Sin(angle) * radius));
                }
            }
            for (int i = 0; i < segments; i++) {
                int next = (i + 1) % segments;
                int a0 = start + i, a1 = start + next, b0 = start + segments + i, b1 = start + segments + next;
                triangles.Add(a0); triangles.Add(a1); triangles.Add(b0);
                triangles.Add(a1); triangles.Add(b1); triangles.Add(b0);
            }
            int caps = vertices.Count;
            vertices.Add(new Vector3(at.x, bottom, at.z));
            vertices.Add(new Vector3(at.x, top, at.z));
            for (int i = 0; i < segments; i++) {
                int next = (i + 1) % segments;
                triangles.Add(caps); triangles.Add(start + next); triangles.Add(start + i);
                triangles.Add(caps + 1); triangles.Add(start + segments + i); triangles.Add(start + segments + next);
            }
        }

        /// <summary>
        /// Port of `outdoorSurfaceHidden` (`sim/placement.ts`) for the two paved families: a tile is
        /// not drawn when its cell is a dug void, when an exit head-house's floor plate covers it, or
        /// when a ramp **crosses the street plane** there (`rampOpeningsInWindow`). The exit plates
        /// are the **same** <see cref="StationExitOpenings"/> description the head-house pad strips
        /// and the cell mesher's ground holes read, so ground, pavers and pad cannot disagree.
        ///
        /// A run's **grade landing is not an opening**: it is the saved pavement the player stands
        /// on when stepping onto the run. Hiding it deleted a one-cell strip of authored `sidewalk`
        /// in front of every at-grade stair — a block stair's terrace left a bare grey band where
        /// the JSON has a filled, paved area. Only the cells a run actually passes through are
        /// excluded, which the source derives from the ramp corridor; block stairs lay none.
        /// </summary>
        public sealed class SurfaceHidden {
            readonly StationIndex index;
            readonly HashSet<long> voids;
            readonly HashSet<long> rampOpenings = new HashSet<long>();
            readonly List<StationExitOpenings> exits = new List<StationExitOpenings>();

            public int UnportedRampRuns { get; private set; }

            public SurfaceHidden WithIndex(StationIndex nextIndex) {
                return new SurfaceHidden(nextIndex, voids, rampOpenings, exits, UnportedRampRuns);
            }

            SurfaceHidden(StationIndex stationIndex, HashSet<long> voids, HashSet<long> rampOpenings,
                List<StationExitOpenings> exits, int unportedRampRuns) {
                index = stationIndex;
                this.voids = voids;
                this.rampOpenings = rampOpenings;
                this.exits = exits;
                UnportedRampRuns = unportedRampRuns;
            }

            public SurfaceHidden(StationIndex stationIndex, ModuleFacts[] station) {
                index = stationIndex;
                if (index != null) {
                    var exitMods = index.ModulesOfType("exit");
                    if (exitMods.Count > 0) {
                        var stairs = index.ModulesOfType("stair");
                        var escalators = index.ModulesOfType("escalator");
                        var walkways = index.ModulesOfType("walkway");
                        var rampRecords = new List<StationModuleRecord>(stairs.Count + escalators.Count + walkways.Count);
                        for (int i = 0; i < stairs.Count; i++) rampRecords.Add(stairs[i]);
                        for (int i = 0; i < escalators.Count; i++) rampRecords.Add(escalators[i]);
                        for (int i = 0; i < walkways.Count; i++) rampRecords.Add(walkways[i]);
                        for (int i = 0; i < exitMods.Count; i++) {
                            var record = exitMods[i];
                            if (record?.Facts == null) continue;
                            var openings = StationExitOpenings.For(rampRecords, record);
                            if (openings != null && openings.IsHeadHouse) exits.Add(openings);
                        }
                    }
                }
                if (station != null && station.Length > 0) {
                    var gradeHoles = StationRampOpenings.RampOpeningsAtLevel(station, StationPaintSnapshot.GroundZ);
                    foreach (var hole in gradeHoles) rampOpenings.Add(CellKey(hole.X, hole.Y, hole.Z));
                }
            }

            public SurfaceHidden(StationDocument document, ModuleFacts[] station) {
                voids = new HashSet<long>();
                foreach (var cell in document.Cells) if (!cell.IsSolid) voids.Add(CellKey(cell.X, cell.Y, cell.Z));
                foreach (var record in document.Modules) {
                    if (record?.Facts == null || !string.Equals(record.Facts.Type, "exit", StringComparison.Ordinal)) continue;
                    var openings = StationExitOpenings.For(document.Modules, record);
                    if (openings != null && openings.IsHeadHouse) exits.Add(openings);
                }
                if (station != null && station.Length > 0) {
                    var gradeHoles = StationRampOpenings.RampOpeningsAtLevel(station, StationPaintSnapshot.GroundZ);
                    foreach (var hole in gradeHoles) rampOpenings.Add(CellKey(hole.X, hole.Y, hole.Z));
                }
            }

            /// <summary>True when the saved tile must not be drawn; <paramref name="reason"/> names
            /// which rule hid it (a probe reads it, so nothing disappears silently).</summary>
            public bool IsHidden(ModuleFacts module, out string reason) {
                reason = "";
                if (module == null) return false;
                if (!string.Equals(module.Type, "sidewalk", StringComparison.Ordinal) &&
                    !string.Equals(module.Type, "lawn", StringComparison.Ordinal)) return false;
                if (index != null) {
                    var cell = index.GetCell(module.X, module.Y, module.Z);
                    if (cell != null && !cell.IsSolid) { reason = "void"; return true; }
                } else if (voids != null && voids.Contains(CellKey(module.X, module.Y, module.Z))) {
                    reason = "void";
                    return true;
                }
                for (int i = 0; i < exits.Count; i++) {
                    var exit = exits[i];
                    if (exit.Exit.Facts.Z != module.Z || !exit.CoversCell(module.X, module.Y)) continue;
                    reason = "exit-floor:" + exit.Exit.Facts.Id;
                    return true;
                }
                if (rampOpenings.Contains(CellKey(module.X, module.Y, module.Z))) { reason = "ramp-opening"; return true; }
                return false;
            }

            static long CellKey(int x, int y, int z) =>
                ((long)(x & 0x1FFFFF) << 42) | ((long)(y & 0x1FFFFF) << 21) | (long)(z & 0x1FFFFF);
        }

        /// <summary>One drawable part of a prefab: a single submesh with its own material.</summary>
        public readonly struct SurfacePart {
            public readonly Mesh Mesh;
            public readonly int Submesh;
            public readonly Material Material;
            /// <summary>The part's transform in prefab space.</summary>
            public readonly Matrix4x4 Local;
            public SurfacePart(Mesh mesh, int submesh, Material material, Matrix4x4 local) {
                Mesh = mesh; Submesh = submesh; Material = material; Local = local;
            }
        }

        /// <summary>
        /// Stateless surface-tile part extractor for standalone presentation builders
        /// (<c>StationExplodedTrayBuilder</c>): resolves a single authored surface module's
        /// submeshes, tactile arms, and source-space placement matrix without touching
        /// active-world renderer state.
        /// </summary>
        public static bool TryExtractTileParts(
            ModuleFacts module,
            IReadOnlyList<ModuleFacts> station,
            RuntimeCatalogue catalogue,
            List<SurfacePart> parts,
            out Matrix4x4 placement,
            out string catalogueKey,
            StationDocument document = null) {
            placement = Matrix4x4.identity;
            catalogueKey = null;
            if (parts == null) throw new ArgumentNullException(nameof(parts));
            parts.Clear();
            if (module == null || catalogue == null) return false;
            var visual = ModuleViews.Resolve(module, station, catalogue);
            if (!visual.HasModel || !catalogue.TryGet(visual.Key, out var entry) || entry == null || entry.prefab == null) {
                return false;
            }
            EnumerateParts(entry.prefab, parts);
            if (parts.Count == 0) return false;
            if (StationFloorMarkArtwork.IsDirectionMark(module)) {
                for (int p = 0; p < parts.Count; p++) {
                    var part = parts[p];
                    var mat = StationFloorMarkArtwork.MaterialFor(part.Material, module, document);
                    if (mat != part.Material) parts[p] = new SurfacePart(part.Mesh, part.Submesh, mat, part.Local);
                }
            }
            if (StationTactileArms.Applies(module)) {
                var junctionPoly = StationTactileArms.AngledJunctionPolygon(module, station);
                var armMaterial = parts[0].Material;
                if (junctionPoly != null && armMaterial) {
                    var junctionMesh = TactileAngledJunctionMesh(junctionPoly);
                    if (junctionMesh) {
                        parts.Clear();
                        parts.Add(new SurfacePart(junctionMesh, 0, armMaterial, Matrix4x4.identity));
                    }
                } else {
                    var straightArms = StationTactileArms.Arms(module, station);
                    bool isStrip = string.Equals(module.Config.Text("variant"), "warning-strip", StringComparison.Ordinal);
                    for (int a = 0; a < straightArms.Count; a++) {
                        var armMesh = TactileArmMesh(isStrip, straightArms[a]);
                        if (!armMesh || !armMaterial) continue;
                        parts.Add(new SurfacePart(armMesh, 0, armMaterial, Matrix4x4.identity));
                    }
                }
            } else if (string.Equals(module.Type, "tactile", StringComparison.Ordinal)) {
                var armMaterial = parts[0].Material;
                if (armMaterial && StationTactileArms.TryGuideTrim(module, station, out float gx0, out float gx1)) {
                    var trimMesh = TactileTrimmedGuideMesh(gx0, gx1);
                    if (trimMesh) {
                        parts.Clear();
                        parts.Add(new SurfacePart(trimMesh, 0, armMaterial, Matrix4x4.identity));
                    }
                }
                var angledArms = StationTactileArms.AngledArms(module, station);
                for (int a = 0; a < angledArms.Count; a++) {
                    var armMesh = TactileAngledArmMesh(angledArms[a]);
                    if (!armMesh || !armMaterial) continue;
                    parts.Add(new SurfacePart(armMesh, 0, armMaterial, Matrix4x4.identity));
                }
            }
            var pivot = string.Equals(module.Type, "floor-mark", StringComparison.Ordinal)
                ? FloorMarkPivot(module, entry)
                : Pivot(module, entry);
            pivot.y += StationOutdoorSurfaceLift.ForFacts(station).LiftOf(module);
            placement = Matrix4x4.TRS(pivot, ModulePlacement.Rotation(module), SurfaceScale(module));
            catalogueKey = visual.Key;
            return true;
        }

        const float FlatSidewalkScaleY = (float)(StationFootprints.OutdoorSurfaceFlatHeight / StationFootprints.OutdoorSurfaceHeight);

        static Vector3 SurfaceScale(ModuleFacts module) =>
            StationSurfaceRules.IsFlat(module) ? new Vector3(1f, FlatSidewalkScaleY, 1f) : Vector3.one;

        /// <summary>
        /// Every visual part of a prefab: each submesh with the material that draws it,
        /// under its prefab-local transform. The old `TryPart` took the first mesh and
        /// only submesh zero with the renderer's first material, which discarded the
        /// rest of a multi-material tile (RCA 14 §2.2 / plan B3).
        /// </summary>
        public static void EnumerateParts(GameObject prefab, List<SurfacePart> into) {
            into.Clear();
            if (!prefab) return;
            foreach (var filter in prefab.GetComponentsInChildren<MeshFilter>(true)) {
                var mesh = filter ? filter.sharedMesh : null;
                if (!mesh) continue;
                var renderer = filter.GetComponent<MeshRenderer>();
                if (!renderer) continue;
                var materials = renderer.sharedMaterials;
                int submeshes = Mathf.Max(1, mesh.subMeshCount);
                for (int i = 0; i < submeshes; i++) {
                    var material = MaterialAt(materials, i);
                    if (!material) continue;
                    into.Add(new SurfacePart(mesh, i, material, filter.transform.localToWorldMatrix));
                }
            }
        }

        static Material MaterialAt(Material[] materials, int index) {
            if (materials == null || materials.Length == 0) return null;
            return index < materials.Length && materials[index] ? materials[index] : materials[0];
        }

        /// <summary>The first textured mesh under a prefab, with its transform in prefab space.</summary>
        internal static bool TryPart(GameObject prefab, out Mesh mesh, out Material material, out Matrix4x4 local) {
            mesh = null;
            material = null;
            local = Matrix4x4.identity;
            if (!prefab) return false;
            foreach (var filter in prefab.GetComponentsInChildren<MeshFilter>(true)) {
                if (!filter.sharedMesh) continue;
                var renderer = filter.GetComponent<MeshRenderer>();
                if (!renderer || !renderer.sharedMaterial) continue;
                mesh = filter.sharedMesh;
                material = renderer.sharedMaterial;
                local = filter.transform.localToWorldMatrix;
                return true;
            }
            return false;
        }
    }

    /// <summary>
    /// Street furniture and platform runs: `exit` (2), `guidepost` (2), `vent` (2),
    /// `rail-signal` (2) and the six `track` runs. The track has no prefab in the
    /// catalogue (`track-run` is a generated key), so it is built here as the source's own
    /// run: a ballast box along the span with two rails on top.
    /// </summary>
    public sealed class StationStreetModuleRenderer : StationModuleGroupRenderer {
        /// <summary>The newest built street renderer (the rail-signal frame sink reads it).</summary>
        public static StationStreetModuleRenderer Active { get; private set; }

        protected override string Group => StationModuleClaims.Street;
        public override string Role => StationModuleClaims.Street;

        protected override bool IsLocalPrefabSupported(string type) => true;

        static StationRailSignalArtwork.Scope RailSignalsForWorld(WorldState state) {
            if (state.RailSignals == null) state.RailSignals = new StationRailSignalArtwork.Scope();
            return state.RailSignals;
        }

        static StationTrafficLightArtwork.Scope TrafficLightsForWorld(WorldState state) {
            if (state.TrafficLights == null) state.TrafficLights = new StationTrafficLightArtwork.Scope();
            return state.TrafficLights;
        }

        static StreetVehicleStyling.Scope StreetVehiclesForWorld(WorldState state) {
            if (state.StreetVehicles == null) state.StreetVehicles = new StreetVehicleStyling.Scope();
            return state.StreetVehicles;
        }

        static void ApplyRailSignalsFromHost(StationWorldView world, WorldState state) {
            if (state?.RailSignals == null || state.RailSignals.Entries.Count == 0) return;
            var host = StationGameHost.ResolveActive();
            var published = (host?.Simulation as StationSimulationHost)?.PublishedFrame;
            if (published != null) {
                StationRailSignalArtwork.Apply(state.RailSignals, world, world?.Document, published.Motion, true);
            } else {
                StationRailSignalArtwork.Apply(state.RailSignals, world, world?.Document, default, false);
            }
        }

        static void ApplyTrafficLightsFromHost(StationWorldView world, WorldState state) {
            if (state?.TrafficLights == null || state.TrafficLights.Entries.Count == 0) return;
            var host = StationGameHost.ResolveActive();
            double simTime = (host?.Simulation as StationSimulationHost)?.SimTimeSeconds ?? 0.0;
            var network = StationRoadRenderer.Current?.View?.Network;
            StationTrafficLightArtwork.Apply(state.TrafficLights, world, network, simTime);
        }

        protected override void OnLocalModulesRetired(StationWorldView world, WorldState state, HashSet<string> retiredIds) {
            if (state?.Faces != null && retiredIds != null && retiredIds.Count > 0) {
                StationExitArtwork.Unbind(state.Faces, retiredIds);
            }
            if (state?.RailSignals != null && retiredIds != null && retiredIds.Count > 0) {
                StationRailSignalArtwork.Unbind(state.RailSignals, retiredIds);
            }
            if (state?.TrafficLights != null && retiredIds != null && retiredIds.Count > 0) {
                StationTrafficLightArtwork.Unbind(state.TrafficLights, retiredIds);
            }
        }

        protected override void OnLocalModuleCommitted(StationWorldView world, ModuleFacts[] station, WorldState state,
            ModuleFacts module, GameObject root) {
            if (module == null || root == null) return;
            if (string.Equals(module.Type, "rail-signal", StringComparison.Ordinal)) {
                StationRailSignalArtwork.Bind(RailSignalsForWorld(state), module, root);
            } else if (string.Equals(module.Type, "traffic-light", StringComparison.Ordinal)) {
                StationTrafficLightArtwork.Bind(TrafficLightsForWorld(state), module, root);
            } else if (string.Equals(module.Type, "busstop", StringComparison.Ordinal)) {
                string prefabPath = "";
                if (world?.Catalogue != null && state.ById.TryGetValue(module.Id ?? "", out var built) &&
                    !string.IsNullOrEmpty(built?.Key) && world.Catalogue.TryGet(built.Key, out var entry) && entry != null) {
                    prefabPath = entry.prefabPath ?? "";
                }
                StationExitArtwork.Bind(world?.Document, null, () => FacesForWorld(world, state), root, module, station, prefabPath);
            } else if (string.Equals(module.Type, "parked-vehicle", StringComparison.Ordinal)) {
                StreetVehicleStyling.Apply(root, module.Config.Text("variant"), world?.Document?.City,
                    module.Id, StreetVehiclesForWorld(state), world);
            }
        }

        protected override void OnLocalCommitFinished(StationWorldView world, WorldState state, HashSet<string> committedIds) {
            state?.Faces?.Cache?.Pump();
            ApplyRailSignalsFromHost(world, state);
            ApplyTrafficLightsFromHost(world, state);
        }

        static bool IsCustomStreet(string type) =>
            string.Equals(type, "track", StringComparison.Ordinal) ||
            string.Equals(type, "tunnel-fixture", StringComparison.Ordinal) ||
            string.Equals(type, "parking-lot", StringComparison.Ordinal) ||
            string.Equals(type, "parking-gate", StringComparison.Ordinal) ||
            string.Equals(type, "exit", StringComparison.Ordinal) ||
            string.Equals(type, "guidepost", StringComparison.Ordinal);

        sealed class StreetWorldCache {
            public StationWorldView World;
            public readonly Dictionary<string, List<Mesh>> MeshesByModuleId =
                new Dictionary<string, List<Mesh>>(StringComparer.Ordinal);
            public readonly Dictionary<string, List<Material>> MaterialsByModuleId =
                new Dictionary<string, List<Material>>(StringComparer.Ordinal);
            public readonly Dictionary<string, Material> SharedTrackMaterials =
                new Dictionary<string, Material>(StringComparer.Ordinal);
            public readonly HashSet<string> CatenaryTrackIds =
                new HashSet<string>(StringComparer.Ordinal);
            public Texture2D BallastTexture;

            public void Clear() {
                MeshesByModuleId.Clear();
                MaterialsByModuleId.Clear();
                SharedTrackMaterials.Clear();
                CatenaryTrackIds.Clear();
                if (BallastTexture != null) {
                    Destroy(BallastTexture);
                    BallastTexture = null;
                }
            }
        }

        sealed class StagedStreetItem {
            public ModuleFacts Module;
            public BuiltModule Built;
            public StationViewRecord Record;
            public List<Mesh> Meshes;
            public List<Material> Materials;
            public bool NeedsExitArtwork;
            public string PrefabPath;
            public bool IsCatenary;
        }

        sealed class StagedStreetDelta : IStationLocalRendererStage {
            readonly StationStreetModuleRenderer owner;
            readonly WorldState state;
            readonly StreetWorldCache cache;
            readonly StationLocalDeltaContext context;
            readonly IStationLocalRendererStage prefabStage;
            readonly HashSet<string> customRetiredIds;
            readonly HashSet<string> rebindArtworkIds;
            readonly List<StagedStreetItem> stagedItems;
            bool committed;

            public StagedStreetDelta(
                StationStreetModuleRenderer owner,
                WorldState state,
                StreetWorldCache cache,
                StationLocalDeltaContext context,
                IStationLocalRendererStage prefabStage,
                HashSet<string> customRetiredIds,
                HashSet<string> rebindArtworkIds,
                List<StagedStreetItem> stagedItems) {
                this.owner = owner;
                this.state = state;
                this.cache = cache;
                this.context = context;
                this.prefabStage = prefabStage;
                this.customRetiredIds = customRetiredIds;
                this.rebindArtworkIds = rebindArtworkIds;
                this.stagedItems = stagedItems;
            }

            public void Commit(StationWorldView world, StationLocalViewCommit commit) {
                committed = true;
                prefabStage?.Commit(world, commit);

                HashSet<string> unbindIds = null;
                if (customRetiredIds != null && customRetiredIds.Count > 0) {
                    unbindIds = new HashSet<string>(customRetiredIds, StringComparer.Ordinal);
                }
                if (rebindArtworkIds != null && rebindArtworkIds.Count > 0) {
                    if (unbindIds == null) unbindIds = new HashSet<string>(rebindArtworkIds, StringComparer.Ordinal);
                    else unbindIds.UnionWith(rebindArtworkIds);
                }
                if (unbindIds != null && unbindIds.Count > 0 && state.Faces != null) {
                    StationExitArtwork.Unbind(state.Faces, unbindIds, commit.RetiredMeshes);
                }

                if (customRetiredIds != null && customRetiredIds.Count > 0) {
                    world.RetireRecordsWhere(rec => rec.Role == StationModuleClaims.Street && customRetiredIds.Contains(rec.ModuleId),
                        commit, retireViewObjects: true);
                    state.Modules.RemoveAll(m => customRetiredIds.Contains(m.ModuleId));
                    foreach (var id in customRetiredIds) {
                        state.ById.Remove(id);
                        cache.CatenaryTrackIds.Remove(id);
                        if (cache.MeshesByModuleId.TryGetValue(id, out var oldMeshes)) {
                            cache.MeshesByModuleId.Remove(id);
                            for (int i = 0; i < oldMeshes.Count; i++) {
                                var m = oldMeshes[i];
                                if (m == null) continue;
                                state.Meshes.Remove(m);
                                commit.RetiredMeshes.Add(m);
                            }
                        }
                        if (cache.MaterialsByModuleId.TryGetValue(id, out var oldMats)) {
                            cache.MaterialsByModuleId.Remove(id);
                            for (int i = 0; i < oldMats.Count; i++) {
                                var mat = oldMats[i];
                                if (mat == null) continue;
                                state.Materials.Remove(mat);
                                Destroy(mat);
                            }
                        }
                    }
                }

                bool needExitFacts = rebindArtworkIds != null && rebindArtworkIds.Count > 0;
                if (!needExitFacts && stagedItems != null) {
                    for (int i = 0; i < stagedItems.Count; i++) {
                        if (stagedItems[i].NeedsExitArtwork) { needExitFacts = true; break; }
                    }
                }
                var exitFacts = needExitFacts ? context.GetNextFactsOfTypes("exit") : null;
                Action<StationExitArtwork.FaceDiagnostic> report =
                    diag => context.ReportUnresolved(diag.Code, diag.RecordType, diag.RecordId, diag.Message);

                if (stagedItems != null && stagedItems.Count > 0) {
                    var roleRoot = world.RoleRoot(StationModuleClaims.Street);
                    for (int i = 0; i < stagedItems.Count; i++) {
                        var item = stagedItems[i];
                        item.Built.View.transform.SetParent(roleRoot, false);
                        state.Modules.Add(item.Built);
                        if (!string.IsNullOrEmpty(item.Built.ModuleId)) {
                            state.ById[item.Built.ModuleId] = item.Built;
                            if (item.IsCatenary) cache.CatenaryTrackIds.Add(item.Built.ModuleId);
                        }
                        if (item.Meshes != null && item.Meshes.Count > 0) {
                            state.Meshes.AddRange(item.Meshes);
                            if (!string.IsNullOrEmpty(item.Built.ModuleId)) cache.MeshesByModuleId[item.Built.ModuleId] = item.Meshes;
                        }
                        if (item.Materials != null && item.Materials.Count > 0) {
                            state.Materials.AddRange(item.Materials);
                            if (!string.IsNullOrEmpty(item.Built.ModuleId)) cache.MaterialsByModuleId[item.Built.ModuleId] = item.Materials;
                        }
                        world.AddLocalRecord(item.Record, commit);
                        if (item.NeedsExitArtwork) {
                            StationExitArtwork.Bind(world.Document, report, () => owner.FacesForWorld(world, state),
                                item.Built.View, item.Module, exitFacts, item.PrefabPath);
                        }
                    }
                }

                if (rebindArtworkIds != null && rebindArtworkIds.Count > 0) {
                    var catalogue = world.Catalogue;
                    var reboundIds = new HashSet<string>(StringComparer.Ordinal);
                    foreach (var id in rebindArtworkIds) {
                        if (!state.ById.TryGetValue(id, out var built) || built?.View == null) continue;
                        if (!context.NextIndex.TryGetModule(id, out var modRec) || modRec?.Facts == null) continue;
                        string prefabPath = "";
                        if (catalogue != null && !string.IsNullOrEmpty(built.Key) &&
                            catalogue.TryGet(built.Key, out var entry) && entry != null) {
                            prefabPath = entry.prefabPath ?? "";
                        }
                        StationExitArtwork.Bind(world.Document, report, () => owner.FacesForWorld(world, state),
                            built.View, modRec.Facts, exitFacts, prefabPath);
                        reboundIds.Add(id);
                    }
                    if (reboundIds.Count > 0) {
                        var records = world.Records;
                        for (int r = 0; r < records.Count; r++) {
                            var rec = records[r];
                            if (rec != null && rec.Role == StationModuleClaims.Street &&
                                !string.IsNullOrEmpty(rec.ModuleId) && reboundIds.Contains(rec.ModuleId)) {
                                commit.UpdatedRecords.Add(rec);
                            }
                        }
                    }
                }

                state.Faces?.Cache?.Pump();
                ApplyRailSignalsFromHost(world, state);
                ApplyTrafficLightsFromHost(world, state);
                state.Count = state.Modules.Count;
            }

            public void Dispose() {
                if (committed) return;
                prefabStage?.Dispose();
                if (stagedItems != null) {
                    for (int i = 0; i < stagedItems.Count; i++) {
                        var item = stagedItems[i];
                        if (item == null) continue;
                        if (item.Built?.View != null) Destroy(item.Built.View);
                        if (item.Meshes != null) {
                            for (int m = 0; m < item.Meshes.Count; m++) {
                                if (item.Meshes[m] != null) Destroy(item.Meshes[m]);
                            }
                        }
                        if (item.Materials != null) {
                            for (int m = 0; m < item.Materials.Count; m++) {
                                if (item.Materials[m] != null) Destroy(item.Materials[m]);
                            }
                        }
                    }
                    stagedItems.Clear();
                }
            }
        }

        readonly List<StreetWorldCache> streetCaches = new List<StreetWorldCache>();

        StreetWorldCache StreetCacheOf(StationWorldView world) {
            for (int i = streetCaches.Count - 1; i >= 0; i--) {
                if (streetCaches[i].World == world) return streetCaches[i];
            }
            return null;
        }

        void PurgeStreetCaches() {
            for (int i = streetCaches.Count - 1; i >= 0; i--) {
                if (streetCaches[i].World == null || streetCaches[i].World.IsDisposed) {
                    streetCaches[i].Clear();
                    streetCaches.RemoveAt(i);
                }
            }
        }

        public override void Release() {
            base.Release();
            PurgeStreetCaches();
        }

        protected override void ExpandLocalDirtyIds(
            StationLocalDeltaContext context, WorldState state,
            HashSet<string> removedIds, HashSet<string> dirtyIds) {
            if (!context.CityChanged || context.NextIndex == null) return;
            var busstops = context.NextIndex.ModulesOfType("busstop");
            for (int i = 0; i < busstops.Count; i++) {
                var stop = busstops[i];
                if (stop == null || string.IsNullOrEmpty(stop.Id) || removedIds.Contains(stop.Id)) continue;
                dirtyIds.Add(stop.Id);
            }
            var parkedVehicles = context.NextIndex.ModulesOfType("parked-vehicle");
            for (int i = 0; i < parkedVehicles.Count; i++) {
                var pv = parkedVehicles[i];
                if (pv == null || string.IsNullOrEmpty(pv.Id) || removedIds.Contains(pv.Id)) continue;
                dirtyIds.Add(pv.Id);
            }
        }

        protected override void BuildGroup(StationViewBuildContext context, ModuleFacts[] station, WorldState state) {
            Active = this;
            PurgeStreetCaches();
            var cache = new StreetWorldCache { World = context.World };
            streetCaches.Add(cache);

            StationCeilingMounts ceilingMounts = null;
            int storeyHeight = Math.Max(1, context.Document.StoreyHeight);
            trackNotes.Clear();
            ExitNotes.Clear();
            WellwayOwners.Clear();
            List<StationModuleRecord> rampRecords = null;
            for (int i = 0; i < station.Length; i++) {
                var module = station[i];
                if (!Owns(module.Type)) continue;
                if (module.Type == "track") {
                    BuildTrackRun(context, module, station, state, cache);
                    continue;
                }
                if (module.Type == "tunnel-fixture") {
                    RegisterTrackItem(context, state, cache, StageTunnelFixture(context.Document, context.Shader,
                        context.RoleRoot(Role), context.Root, module, state, cache));
                    continue;
                }
                if (module.Type == "parking-lot" || module.Type == "parking-gate") {
                    RegisterTrackItem(context, state, cache, StageParkingModule(context.Document, context.Index,
                        context.Shader, context.RoleRoot(Role), context.Root, module));
                    continue;
                }
                // RCA 15 §6.1: an exit head-house's floor is built from the shared opening
                // description before the generic place, so the street plane stays open over the run
                // columns the save actually links instead of being masked by the prefab's full pad.
                if (string.Equals(module.Type, "exit", StringComparison.Ordinal)) {
                    rampRecords ??= CollectRampRecords(context.Index, context.Document);
                    if (BuildExit(context, module, station, state, cache, rampRecords)) continue;
                }
                // Plan 16 §5.3: a 导向柱 prints its station and exit plates from the committed
                // document. The promoted pillar is the catalogue's guangzhou export; the plates
                // are replaced on the placed instance before anything else touches it.
                if (string.Equals(module.Type, "guidepost", StringComparison.Ordinal) &&
                    BuildGuidepost(context, module, station, state)) continue;
                // RCA 15 §1: a 风口 is ceiling-hung even though `StationModuleClaims` files it
                // with the street furniture, so this group needs the same mount resolver.
                if (module.CeilingAnchored || StationFootprints.IsCeilingHung(module)) {
                    if (ceilingMounts == null) {
                        ceilingMounts = context.Index != null
                            ? StationCeilingMounts.ForIndex(context.Index)
                            : StationCeilingMounts.For(context.Document);
                    }
                    if (PlaceCeilingFixture(context, module, station, state, ceilingMounts, storeyHeight)) continue;
                }
                if (!TryResolve(context, module, station, out var entry, out var key, out var diagnostic)) {
                    // A deliberate no-view (pair-panel) has no diagnostic and is not a gap.
                    if (diagnostic != null) context.ReportUnresolved("module-group", module.Type, module.Id, diagnostic);
                    continue;
                }
                var built = Place(context, module, entry, key, state);
                if (built?.View != null) {
                    if (string.Equals(module.Type, "rail-signal", StringComparison.Ordinal)) {
                        StationRailSignalArtwork.Bind(RailSignalsForWorld(state), module, built.View);
                    } else if (string.Equals(module.Type, "traffic-light", StringComparison.Ordinal)) {
                        StationTrafficLightArtwork.Bind(TrafficLightsForWorld(state), module, built.View);
                    } else if (string.Equals(module.Type, "busstop", StringComparison.Ordinal)) {
                        StationExitArtwork.Bind(context, () => FacesFor(context, state), built.View, module, station, entry.prefabPath);
                    } else if (string.Equals(module.Type, "parked-vehicle", StringComparison.Ordinal)) {
                        StreetVehicleStyling.Apply(built.View, module.Config.Text("variant"), context.Document?.City,
                            module.Id, StreetVehiclesForWorld(state), context.World);
                    }
                }
            }
            // One bounded request for every plate the street bound; replies arrive as
            // `exit.faceChunk` / `exit.faceReady` and the command handler pumps them in.
            state.Faces?.Cache?.Pump();
            ApplyRailSignalsFromHost(context.World, state);
            ApplyTrafficLightsFromHost(context.World, state);
        }

        static List<StationModuleRecord> CollectRampRecords(StationIndex index, StationDocument document) {
            if (index == null) {
                return document?.Modules != null ? new List<StationModuleRecord>(document.Modules) : new List<StationModuleRecord>();
            }
            var stairs = index.ModulesOfType("stair");
            var esc = index.ModulesOfType("escalator");
            var walk = index.ModulesOfType("walkway");
            var list = new List<StationModuleRecord>(stairs.Count + esc.Count + walk.Count);
            for (int i = 0; i < stairs.Count; i++) list.Add(stairs[i]);
            for (int i = 0; i < esc.Count; i++) list.Add(esc[i]);
            for (int i = 0; i < walk.Count; i++) list.Add(walk[i]);
            return list;
        }

        static HashSet<string> StructuralChangedLineIds(StationDocument prevDoc, StationDocument nextDoc) {
            var changed = new HashSet<string>(StringComparer.Ordinal);
            var prevById = new Dictionary<string, StationLineRecord>(StringComparer.Ordinal);
            if (prevDoc?.Lines != null) {
                for (int i = 0; i < prevDoc.Lines.Count; i++) {
                    var l = prevDoc.Lines[i];
                    if (l != null && !string.IsNullOrEmpty(l.Id)) prevById[l.Id] = l;
                }
            }
            var nextById = new Dictionary<string, StationLineRecord>(StringComparer.Ordinal);
            if (nextDoc?.Lines != null) {
                for (int i = 0; i < nextDoc.Lines.Count; i++) {
                    var l = nextDoc.Lines[i];
                    if (l != null && !string.IsNullOrEmpty(l.Id)) nextById[l.Id] = l;
                }
            }
            foreach (var kv in prevById) {
                if (!nextById.TryGetValue(kv.Key, out var nl)) {
                    changed.Add(kv.Key);
                    continue;
                }
                var pl = kv.Value;
                if (!string.Equals(pl.Stock, nl.Stock, StringComparison.Ordinal) ||
                    !string.Equals(pl.Power, nl.Power, StringComparison.Ordinal) ||
                    pl.Cars != nl.Cars ||
                    !string.Equals(pl.Direction, nl.Direction, StringComparison.Ordinal)) {
                    changed.Add(kv.Key);
                }
            }
            foreach (var kv in nextById) {
                if (!prevById.ContainsKey(kv.Key)) changed.Add(kv.Key);
            }
            return changed;
        }

        public override bool TryStageLocalDelta(
            StationLocalDeltaContext context,
            out IStationLocalRendererStage stage,
            out string fallbackReason) {
            stage = null;
            fallbackReason = null;
            var state = StateOf(context.World);
            var cache = StreetCacheOf(context.World);
            if (state == null || cache == null) {
                fallbackReason = "no-street-state";
                return false;
            }

            var customRemovedIds = new HashSet<string>(StringComparer.Ordinal);
            var customDirtyIds = new HashSet<string>(StringComparer.Ordinal);
            var customHandledIds = new HashSet<string>(StringComparer.Ordinal);
            var rebindArtworkIds = new HashSet<string>(StringComparer.Ordinal);
            HashSet<int> catenaryChangedLevels = null;
            List<StationRunPoint> touchedRunTops = null;
            HashSet<string> changedExitIds = null;
            HashSet<(int X, int Y, int Z)> touchedSurfaceCells = null;
            var delta = context.Delta;

            void NoteCatenaryLevel(int z) => (catenaryChangedLevels ??= new HashSet<int>()).Add(z);
            bool trackLayoutChanged = false;

            void MarkExitsForLift(StationModuleRecord lift) {
                if (lift?.Type != "lift") return;
                foreach (var exit in context.NextIndex.ModulesOfType("exit")) {
                    if (!StationExitSnapping.TryLiftBay(exit, lift, out _)) continue;
                    customDirtyIds.Add(exit.Id);
                    customHandledIds.Add(exit.Id);
                }
            }

            void MarkTracksForEdge(StationModuleRecord edge) {
                if (edge == null || !string.Equals(edge.Type, "platform-edge", StringComparison.Ordinal)) return;
                var from = edge.Config.Text("from");
                if (!string.IsNullOrEmpty(from)) {
                    if (!customRemovedIds.Contains(from) && context.NextIndex.TryGetModule(from, out var tr) &&
                        tr != null && string.Equals(tr.Type, "track", StringComparison.Ordinal)) {
                        customDirtyIds.Add(from);
                        customHandledIds.Add(from);
                        if (cache.CatenaryTrackIds.Contains(from) ||
                            string.Equals(StationRailGeometry.PowerOf(context.NextDocument, tr.Facts), "catenary", StringComparison.Ordinal)) {
                            NoteCatenaryLevel(tr.Z);
                        }
                    }
                    return;
                }
                var lineId = edge.Config.Text("line");
                var tracks = !string.IsNullOrEmpty(lineId)
                    ? context.NextIndex.TracksOfLine(lineId)
                    : context.NextIndex.ModulesOfType("track");
                for (int t = 0; t < tracks.Count; t++) {
                    var tr = tracks[t];
                    if (tr == null || customRemovedIds.Contains(tr.Id)) continue;
                    if (tr.Config.Bool("tunnel") || tr.Config.Bool("bridge")) continue;
                    customDirtyIds.Add(tr.Id);
                    customHandledIds.Add(tr.Id);
                    if (cache.CatenaryTrackIds.Contains(tr.Id) ||
                        string.Equals(StationRailGeometry.PowerOf(context.NextDocument, tr.Facts), "catenary", StringComparison.Ordinal)) {
                        NoteCatenaryLevel(tr.Z);
                    }
                }
            }

            for (int i = 0; i < delta.RemovedModules.Count; i++) {
                var id = delta.RemovedModules[i];
                if (!context.PrevIndex.TryGetModule(id, out var oldMod) || oldMod == null) continue;
                if (oldMod.Type == "lift") MarkExitsForLift(oldMod);
                if (StationSurfaceRules.IsSurface(oldMod.Type)) {
                    (touchedSurfaceCells ??= new HashSet<(int, int, int)>()).Add((oldMod.X, oldMod.Y, oldMod.Z));
                    continue;
                }
                if (IsCustomStreet(oldMod.Type)) {
                    customRemovedIds.Add(id);
                    customHandledIds.Add(id);
                    if (string.Equals(oldMod.Type, "track", StringComparison.Ordinal)) {
                        trackLayoutChanged = true;
                        if (cache.CatenaryTrackIds.Contains(id) ||
                            string.Equals(StationRailGeometry.PowerOf(context.PrevDocument, oldMod.Facts), "catenary", StringComparison.Ordinal)) {
                            NoteCatenaryLevel(oldMod.Z);
                        }
                    } else if (string.Equals(oldMod.Type, "exit", StringComparison.Ordinal)) {
                        (changedExitIds ??= new HashSet<string>(StringComparer.Ordinal)).Add(id);
                    }
                } else if (string.Equals(oldMod.Type, "road", StringComparison.Ordinal)) {
                    var lots = context.NextIndex.ModulesOfType("parking-lot");
                    for (int li = 0; li < lots.Count; li++) {
                        if (lots[li] != null && !string.IsNullOrEmpty(lots[li].Id)) customDirtyIds.Add(lots[li].Id);
                    }
                } else if (string.Equals(oldMod.Type, "platform-edge", StringComparison.Ordinal)) {
                    MarkTracksForEdge(oldMod);
                } else if (string.Equals(oldMod.Type, "stair", StringComparison.Ordinal) ||
                           string.Equals(oldMod.Type, "escalator", StringComparison.Ordinal) ||
                           string.Equals(oldMod.Type, "walkway", StringComparison.Ordinal)) {
                    var top = StationRunGeometry.RunTop(oldMod.Facts);
                    if (top.HasValue) (touchedRunTops ??= new List<StationRunPoint>()).Add(top.Value);
                }
            }

            for (int i = 0; i < delta.ChangedModules.Count; i++) {
                var mod = delta.ChangedModules[i];
                if (mod == null) continue;
                context.PrevIndex.TryGetModule(mod.Id, out var prevMod);
                if (mod.Type == "lift") {
                    MarkExitsForLift(prevMod);
                    MarkExitsForLift(mod);
                }
                if (StationSurfaceRules.IsSurface(mod.Type)) {
                    (touchedSurfaceCells ??= new HashSet<(int, int, int)>()).Add((mod.X, mod.Y, mod.Z));
                    if (prevMod != null) touchedSurfaceCells.Add((prevMod.X, prevMod.Y, prevMod.Z));
                    continue;
                }
                if (IsCustomStreet(mod.Type)) {
                    customDirtyIds.Add(mod.Id);
                    customHandledIds.Add(mod.Id);
                    if (string.Equals(mod.Type, "track", StringComparison.Ordinal)) {
                        trackLayoutChanged = true;
                        if (prevMod != null && (cache.CatenaryTrackIds.Contains(mod.Id) ||
                            string.Equals(StationRailGeometry.PowerOf(context.PrevDocument, prevMod.Facts), "catenary", StringComparison.Ordinal))) {
                            NoteCatenaryLevel(prevMod.Z);
                        }
                        if (string.Equals(StationRailGeometry.PowerOf(context.NextDocument, mod.Facts), "catenary", StringComparison.Ordinal)) {
                            NoteCatenaryLevel(mod.Z);
                        }
                    } else if (string.Equals(mod.Type, "exit", StringComparison.Ordinal)) {
                        (changedExitIds ??= new HashSet<string>(StringComparer.Ordinal)).Add(mod.Id);
                    }
                } else if (string.Equals(mod.Type, "road", StringComparison.Ordinal)) {
                    var lots = context.NextIndex.ModulesOfType("parking-lot");
                    for (int li = 0; li < lots.Count; li++) {
                        if (lots[li] != null && !string.IsNullOrEmpty(lots[li].Id)) customDirtyIds.Add(lots[li].Id);
                    }
                } else if (string.Equals(mod.Type, "platform-edge", StringComparison.Ordinal)) {
                    if (prevMod != null) MarkTracksForEdge(prevMod);
                    MarkTracksForEdge(mod);
                } else if (string.Equals(mod.Type, "stair", StringComparison.Ordinal) ||
                           string.Equals(mod.Type, "escalator", StringComparison.Ordinal) ||
                           string.Equals(mod.Type, "walkway", StringComparison.Ordinal)) {
                    if (prevMod != null) {
                        var oldTop = StationRunGeometry.RunTop(prevMod.Facts);
                        if (oldTop.HasValue) (touchedRunTops ??= new List<StationRunPoint>()).Add(oldTop.Value);
                    }
                    var newTop = StationRunGeometry.RunTop(mod.Facts);
                    if (newTop.HasValue) (touchedRunTops ??= new List<StationRunPoint>()).Add(newTop.Value);
                }
            }

            if (trackLayoutChanged) {
                var previousTracks = new List<ModuleFacts>();
                var nextTracks = new List<ModuleFacts>();
                foreach (var track in context.PrevIndex.ModulesOfType("track")) previousTracks.Add(track.Facts);
                foreach (var track in context.NextIndex.ModulesOfType("track")) nextTracks.Add(track.Facts);
                foreach (var track in nextTracks) {
                    if (customDirtyIds.Contains(track.Id)) continue;
                    if (StationTunnelRules.IsRound(track.Config)) {
                        var before = StationTunnelRules.Casing(track, previousTracks);
                        var after = StationTunnelRules.Casing(track, nextTracks);
                        if (before.Negative == after.Negative && before.Positive == after.Positive &&
                            before.Bottom == after.Bottom && before.Top == after.Top) continue;
                        customDirtyIds.Add(track.Id);
                        customHandledIds.Add(track.Id);
                    } else if (track.Config.Bool("bridge")) {
                        ResolveBridgeBarrierCaps(context.PrevDocument, track, previousTracks, out var bns, out var bne, out var bps, out var bpe);
                        ResolveBridgeBarrierCaps(context.NextDocument, track, nextTracks, out var ans, out var ane, out var aps, out var ape);
                        if (bns == ans && bne == ane && bps == aps && bpe == ape) continue;
                        customDirtyIds.Add(track.Id);
                        customHandledIds.Add(track.Id);
                    }
                }
            }

            if (context.LineStructureChanged) {
                var structChangedLines = StructuralChangedLineIds(context.PrevDocument, context.NextDocument);
                if (structChangedLines.Count > 0) {
                    var allTracks = context.NextIndex.ModulesOfType("track");
                    for (int i = 0; i < allTracks.Count; i++) {
                        var tr = allTracks[i];
                        if (tr == null || customRemovedIds.Contains(tr.Id)) continue;
                        if (structChangedLines.Contains(tr.Config.Text("line"))) {
                            customDirtyIds.Add(tr.Id);
                            customHandledIds.Add(tr.Id);
                            if (cache.CatenaryTrackIds.Contains(tr.Id) ||
                                string.Equals(StationRailGeometry.PowerOf(context.NextDocument, tr.Facts), "catenary", StringComparison.Ordinal)) {
                                NoteCatenaryLevel(tr.Z);
                            }
                        }
                    }
                }
            }

            if (catenaryChangedLevels != null && catenaryChangedLevels.Count > 0) {
                var allTracks = context.NextIndex.ModulesOfType("track");
                for (int i = 0; i < allTracks.Count; i++) {
                    var tr = allTracks[i];
                    if (tr == null || customRemovedIds.Contains(tr.Id) || customDirtyIds.Contains(tr.Id)) continue;
                    if (!catenaryChangedLevels.Contains(tr.Z)) continue;
                    if (!tr.Config.Bool("bridge")) continue;
                    if (string.Equals(StationRailGeometry.PowerOf(context.NextDocument, tr.Facts), "catenary", StringComparison.Ordinal)) {
                        customDirtyIds.Add(tr.Id);
                        customHandledIds.Add(tr.Id);
                    }
                }
            }

            if (context.CellsChanged && context.TouchedColumns.Count > 0) {
                var allTracks = context.NextIndex.ModulesOfType("track");
                for (int i = 0; i < allTracks.Count; i++) {
                    var tr = allTracks[i];
                    if (tr == null || customRemovedIds.Contains(tr.Id) || customDirtyIds.Contains(tr.Id)) continue;
                    bool isBridge = tr.Config.Bool("bridge");
                    bool isCatenary = cache.CatenaryTrackIds.Contains(tr.Id) ||
                        string.Equals(StationRailGeometry.PowerOf(context.NextDocument, tr.Facts), "catenary", StringComparison.Ordinal);
                    if (!isBridge && !isCatenary) continue;
                    bool touched = false;
                    if (isCatenary) {
                        var cells = StationFootprints.TrackCells(tr);
                        for (int c = 0; c < cells.Length; c++) {
                            long col = StationLocalDeltaContext.PackColumn((int)Math.Round(cells[c].X), (int)Math.Round(cells[c].Y));
                            if (context.TouchedColumns.Contains(col)) {
                                touched = true;
                                break;
                            }
                        }
                    }
                    if (!touched && isBridge) {
                        int tw = Math.Max(1, tr.Width);
                        int td = Math.Max(1, tr.Depth);
                        for (int ti = 0; ti < tw && !touched; ti++) {
                            RotateLocal(tr.Rotation, ti, -1, out var ndx, out var ndy);
                            if (context.TouchedColumns.Contains(StationLocalDeltaContext.PackColumn(
                                    tr.X + (int)Math.Round(ndx), tr.Y + (int)Math.Round(ndy)))) {
                                touched = true;
                                break;
                            }
                            RotateLocal(tr.Rotation, ti, td, out var pdx, out var pdy);
                            if (context.TouchedColumns.Contains(StationLocalDeltaContext.PackColumn(
                                    tr.X + (int)Math.Round(pdx), tr.Y + (int)Math.Round(pdy)))) {
                                touched = true;
                                break;
                            }
                        }
                    }
                    if (touched) {
                        customDirtyIds.Add(tr.Id);
                        customHandledIds.Add(tr.Id);
                    }
                }
            }

            if (touchedRunTops != null && touchedRunTops.Count > 0) {
                var allExits = context.NextIndex.ModulesOfType("exit");
                for (int i = 0; i < allExits.Count; i++) {
                    var ex = allExits[i];
                    if (ex == null || customRemovedIds.Contains(ex.Id) || customDirtyIds.Contains(ex.Id)) continue;
                    var style = ex.Config.Text("style");
                    if (string.Equals(style, "doorway", StringComparison.Ordinal) ||
                        string.Equals(style, "virtual", StringComparison.Ordinal)) continue;
                    var box = StationFootprints.ExitFloorBounds(ex);
                    for (int t = 0; t < touchedRunTops.Count; t++) {
                        var top = touchedRunTops[t];
                        if (Math.Abs(top.Z - ex.Z) <= 1e-9 &&
                            top.X + 1 > box.X0 && top.X < box.X1 &&
                            top.Y + 1 > box.Y0 && top.Y < box.Y1) {
                            customDirtyIds.Add(ex.Id);
                            customHandledIds.Add(ex.Id);
                            break;
                        }
                    }
                }
            }

            if (touchedSurfaceCells != null && touchedSurfaceCells.Count > 0) {
                int sMinX = int.MaxValue, sMaxX = int.MinValue, sMinY = int.MaxValue, sMaxY = int.MinValue, sMinZ = int.MaxValue, sMaxZ = int.MinValue;
                foreach (var c in touchedSurfaceCells) {
                    if (c.X < sMinX) sMinX = c.X; if (c.X > sMaxX) sMaxX = c.X;
                    if (c.Y < sMinY) sMinY = c.Y; if (c.Y > sMaxY) sMaxY = c.Y;
                    if (c.Z < sMinZ) sMinZ = c.Z; if (c.Z > sMaxZ) sMaxZ = c.Z;
                }
                int bMinX = sMinX - 8, bMaxX = sMaxX + 8, bMinY = sMinY - 8, bMaxY = sMaxY + 8;
                foreach (var streetType in new[] { "exit", "guidepost" }) {
                    var list = context.NextIndex.ModulesOfType(streetType);
                    for (int i = 0; i < list.Count; i++) {
                        var m = list[i];
                        if (m == null) continue;
                        if (m.Z < sMinZ || m.Z > sMaxZ || m.X < bMinX || m.X > bMaxX || m.Y < bMinY || m.Y > bMaxY) continue;
                        if (customRemovedIds.Contains(m.Id) || customDirtyIds.Contains(m.Id)) continue;
                        if (StationOutdoorSurfaceLift.OverlapsAnyCell(m.Facts, m, touchedSurfaceCells)) {
                            customDirtyIds.Add(m.Id);
                            customHandledIds.Add(m.Id);
                        }
                    }
                }
            }

            if (changedExitIds != null && changedExitIds.Count > 0) {
                var allGuideposts = context.NextIndex.ModulesOfType("guidepost");
                for (int i = 0; i < allGuideposts.Count; i++) {
                    var gp = allGuideposts[i];
                    if (gp == null || customRemovedIds.Contains(gp.Id) || customDirtyIds.Contains(gp.Id)) continue;
                    var exitId = gp.Config.Text("exitId");
                    if (!string.IsNullOrEmpty(exitId) && changedExitIds.Contains(exitId)) {
                        rebindArtworkIds.Add(gp.Id);
                    }
                }
            }

            if (context.NameChanged || context.CityChanged || context.VisualChangedLineIds.Count > 0) {
                bool cityShapeChanged = context.CityChanged;
                bool lineSensitiveGuide = !string.IsNullOrEmpty(context.NextDocument?.City) &&
                    !string.Equals(context.NextDocument.City, "guangzhou", StringComparison.OrdinalIgnoreCase);
                var allExits = context.NextIndex.ModulesOfType("exit");
                for (int i = 0; i < allExits.Count; i++) {
                    var ex = allExits[i];
                    if (ex == null || customRemovedIds.Contains(ex.Id) || customDirtyIds.Contains(ex.Id)) continue;
                    var style = ex.Config.Text("style");
                    if ((context.CityChanged && style == "doorway") ||
                        (cityShapeChanged && (style == "virtual" || ex.Config.Text("covered") != "false"))) {
                        customDirtyIds.Add(ex.Id);
                        customHandledIds.Add(ex.Id);
                    } else {
                        rebindArtworkIds.Add(ex.Id);
                    }
                }
                if (context.NameChanged || context.CityChanged || lineSensitiveGuide) {
                    var allGuideposts = context.NextIndex.ModulesOfType("guidepost");
                    for (int i = 0; i < allGuideposts.Count; i++) {
                        var gp = allGuideposts[i];
                        if (gp == null || customRemovedIds.Contains(gp.Id) || customDirtyIds.Contains(gp.Id)) continue;
                        if (cityShapeChanged) {
                            customDirtyIds.Add(gp.Id);
                            customHandledIds.Add(gp.Id);
                        } else {
                            rebindArtworkIds.Add(gp.Id);
                        }
                    }
                }
                if (context.NameChanged && !context.CityChanged) {
                    var allBusstops = context.NextIndex.ModulesOfType("busstop");
                    for (int i = 0; i < allBusstops.Count; i++) {
                        var stop = allBusstops[i];
                        if (stop == null || string.IsNullOrEmpty(stop.Id) ||
                            customRemovedIds.Contains(stop.Id) || customDirtyIds.Contains(stop.Id)) continue;
                        rebindArtworkIds.Add(stop.Id);
                    }
                }
            }

            rebindArtworkIds.ExceptWith(customRemovedIds);
            rebindArtworkIds.ExceptWith(customDirtyIds);

            if (!TryStagePrefabGroupDeltaExcluding(context, state, customHandledIds, out var prefabStage, out fallbackReason,
                    retireExcludedInState: false)) {
                return false;
            }

            if (customRemovedIds.Count == 0 && customDirtyIds.Count == 0 && rebindArtworkIds.Count == 0) {
                stage = prefabStage;
                return true;
            }

            var customRetiredIds = new HashSet<string>(customRemovedIds, StringComparer.Ordinal);
            List<StagedStreetItem> stagedItems = null;
            ModuleFacts[] trackAndEdgeFacts = null;
            List<StationModuleRecord> rampRecords = null;
            var catalogue = context.World.Catalogue;

            try {
                foreach (var id in customDirtyIds) {
                    customRetiredIds.Add(id);
                    if (!context.NextIndex.TryGetModule(id, out var modRecord) || modRecord?.Facts == null) continue;
                    var module = modRecord.Facts;
                    if (string.Equals(module.Type, "track", StringComparison.Ordinal)) {
                        trackAndEdgeFacts ??= context.GetNextFactsOfTypes("track", "platform-edge");
                        var item = StageTrackRunItem(context.NextDocument, context.NextIndex, context.World.TrainCatalogue,
                            context.World.Shader, context.StagingRoot, context.World.Root, module, trackAndEdgeFacts,
                            state, cache);
                        (stagedItems ??= new List<StagedStreetItem>()).Add(item);
                    } else if (module.Type == "tunnel-fixture") {
                        var item = StageTunnelFixture(context.NextDocument, context.World.Shader,
                            context.StagingRoot, context.World.Root, module, state, cache);
                        (stagedItems ??= new List<StagedStreetItem>()).Add(item);
                    } else if (module.Type == "parking-lot" || module.Type == "parking-gate") {
                        var item = StageParkingModule(context.NextDocument, context.NextIndex, context.World.Shader,
                            context.StagingRoot, context.World.Root, module);
                        (stagedItems ??= new List<StagedStreetItem>()).Add(item);
                    } else if (string.Equals(module.Type, "exit", StringComparison.Ordinal)) {
                        if (catalogue == null) {
                            fallbackReason = "no-catalogue:" + Role;
                            prefabStage?.Dispose();
                            DestroyUncommittedStreetItems(stagedItems);
                            return false;
                        }
                        rampRecords ??= CollectRampRecords(context.NextIndex, context.NextDocument);
                        var item = StageExitItem(context.NextDocument, context.NextIndex, catalogue, context.World.Shader,
                            context.StagingRoot, context.World.Root, modRecord, rampRecords, state, cache,
                            context.ReportUnresolved);
                        if (item != null) (stagedItems ??= new List<StagedStreetItem>()).Add(item);
                    } else if (string.Equals(module.Type, "guidepost", StringComparison.Ordinal)) {
                        if (catalogue == null) {
                            fallbackReason = "no-catalogue:" + Role;
                            prefabStage?.Dispose();
                            DestroyUncommittedStreetItems(stagedItems);
                            return false;
                        }
                        var item = StageGuidepostItem(context.NextDocument, context.NextIndex, catalogue, context.StagingRoot, modRecord,
                            context.ReportUnresolved);
                        if (item != null) (stagedItems ??= new List<StagedStreetItem>()).Add(item);
                    }
                }
                stage = new StagedStreetDelta(this, state, cache, context, prefabStage,
                    customRetiredIds, rebindArtworkIds, stagedItems);
                return true;
            } catch {
                prefabStage?.Dispose();
                DestroyUncommittedStreetItems(stagedItems);
                throw;
            }
        }

        static void DestroyUncommittedStreetItems(List<StagedStreetItem> items) {
            if (items == null) return;
            for (int i = 0; i < items.Count; i++) {
                var item = items[i];
                if (item == null) continue;
                if (item.Built?.View != null) Destroy(item.Built.View);
                if (item.Meshes != null) {
                    for (int m = 0; m < item.Meshes.Count; m++) {
                        if (item.Meshes[m] != null) Destroy(item.Meshes[m]);
                    }
                }
                if (item.Materials != null) {
                    for (int m = 0; m < item.Materials.Count; m++) {
                        if (item.Materials[m] != null) Destroy(item.Materials[m]);
                    }
                }
            }
            items.Clear();
        }

        /// <summary>
        /// Per-head-house composition notes (`exit-floor-composed:<n>strips:<n>runs`), one for each
        /// exit whose pad this build rebuilt, plus any gap by name (`exit-pad-not-isolated`). Kept
        /// on the renderer rather than reported as unresolved: a composed plinth is the fix, not a
        /// gap. RCA 15 §6.1.
        /// </summary>
        public List<string> ExitNotes { get; } = new List<string>();

        /// <summary>
        /// One line per wellway: either `&lt;id&gt; clear wells=N` or the enabled layer and
        /// materials that still own a triangle over a well cell. It is the per-layer owner
        /// record the plan asks for; a clear head-house has no survivor line.
        /// </summary>
        public List<string> WellwayOwners { get; } = new List<string>();


        /// <summary>
        /// RCA 15 §6.1 — build an exit head-house's floor from the **shared opening description**
        /// (`StationExitOpenings`, a port of `exitRunOpenings` / `exitLandingBack`) instead of the
        /// prefab's full plinth.
        ///
        /// The promoted prefab bakes its pad over the whole plan, so no transform can cut it to the
        /// runs a save links: the pad parts are retired by their own `exitConcrete` material (the
        /// GLB keeps that much identity) and the strips are drawn between the run openings — one
        /// **terminal landing** at the street edge with its 125 mm riser, the **mouth row** solid
        /// full width under the back rail, and the side strips, each `exitRunHalf` clear of the
        /// wellway so a run's balustrade surfaces through no concrete. Canopy, frame, glass,
        /// railing and header stay the promoted prefab's, so nothing else about the house changes.
        ///
        /// A head-house whose pad cannot be isolated (no `exitConcrete` material, or none retired)
        /// keeps the prefab's pad and says so: `exit-pad-not-isolated`. A doorway or virtual exit
        /// draws no head-house pad at all and falls through to the generic place.
        /// </summary>
        bool BuildExit(StationViewBuildContext context, ModuleFacts module, ModuleFacts[] station, WorldState state,
            StreetWorldCache cache, List<StationModuleRecord> rampRecords) {
            if (!TryResolve(context, module, station, out var entry, out var key, out var diagnostic)) {
                if (diagnostic != null) context.ReportUnresolved("module-group", module.Type, module.Id, diagnostic);
                return true;
            }
            var style = module.Config != null ? module.Config.Text("style") : "";
            var record = ExitRecord(context, module);
            var openings = record != null ? StationExitOpenings.For(rampRecords, record) : null;
            GameObject root;
            if (string.Equals(style, "doorway", StringComparison.Ordinal)) {
                var parent = context.RoleRoot(Role);
                root = UnityEngine.Object.Instantiate(entry.prefab, parent, false);
                StationCommonMaterials.UpgradePrefabHierarchy(root, entry.prefab.name);
                root.name = (string.IsNullOrEmpty(module.Id) ? "module" : module.Id) + " " + module.Type;
                var pivot = Pivot(module, entry);
                double mountZ = module.Config != null ? module.Config.Number("mountZ", module.Z + 1) : (module.Z + 1);
                pivot.y += (float)(mountZ - (module.Z + 1));
                root.transform.SetPositionAndRotation(pivot, ModulePlacement.Rotation(module));
                if (record != null) FitExitPrefab(root, record, key);
                List<Material> doorwayMats = null;
                ApplyDoorwayCityColour(context.Document != null ? context.Document.City : "", root, ref doorwayMats);
                if (doorwayMats != null && doorwayMats.Count > 0) {
                    state.Materials.AddRange(doorwayMats);
                    if (!string.IsNullOrEmpty(module.Id)) cache.MaterialsByModuleId[module.Id] = doorwayMats;
                }
                StationExitArtwork.Bind(context, () => FacesFor(context, state), root, module, station, entry.prefabPath);
                if (TryDocumentBounds(root.transform, context.Root, out var bounds)) {
                    context.World.RegisterModule(Role, module.Id, root, "", bounds, module.Z, module.Z + 1);
                } else {
                    context.World.RegisterModule(Role, module.Id, root, "", null, module.Z, module.Z + 1);
                }
                var builtDoorway = new BuiltModule { ModuleId = module.Id, Type = module.Type, View = root, Key = key };
                state.Modules.Add(builtDoorway);
                if (!string.IsNullOrEmpty(module.Id)) state.ById[module.Id] = builtDoorway;
                state.Count++;
                return true;
            }
            var built = Place(context, module, entry, key, state);
            root = built.View;
            if (record != null) FitExitPrefab(root, record, key);
            List<Mesh> exitMeshes = null;
            AddExitLiftBay(context.Index, record, context.Shader, state, cache, root, ref exitMeshes);
            // Plan 16 §5.3: the promoted exit prefabs bake their printed fascia or guide plates
            // from the empty Guangzhou export. Replace those plates with the committed station/exit
            // identity; canopy, frame, glass, railing and posts are left untouched.
            StationExitArtwork.Bind(context, () => FacesFor(context, state), root, module, station, entry.prefabPath);
            if (openings == null || !openings.IsHeadHouse) return true;
            var padMesh = BuildHeadHousePadStrips(context.Shader, state, cache, module, openings, root, out int retired);
            (exitMeshes ??= new List<Mesh>()).Add(padMesh);
            state.Meshes.AddRange(exitMeshes);
            if (!string.IsNullOrEmpty(module.Id)) cache.MeshesByModuleId[module.Id] = exitMeshes;
            ExitNotes.Add("exit-floor-composed:" + openings.Pads.Count + "strips:" + openings.Runs.Count +
                "runs:retired" + retired + ":" + openings.LandingPads.Count + "landing");
            AuditExitWellway(context, module, openings, root);
            return true;
        }

        internal static void FitExitPrefab(GameObject root, StationModuleRecord record, string key) {
            bool headHouse = StationExitSnapping.IsHeadHouse(record);
            var span = StationFootprints.ExitSpan(record);
            int width = headHouse ? (int)(span.Half * 2) : record.Config.Int("width", 0);
            if (width < 1 || width > 8 || record.Config.Text("style") == "virtual") return;
            int separator = key.LastIndexOf('-');
            int bays = separator >= 0 && int.TryParse(key.Substring(separator + 1), out int suffix) ? suffix : 2;
            float scale = (float)width / (bays + 2);
            float shift = (float)span.Centre - (bays - 1) * .5f * scale;
            // A wider house also stretches lengthwise (the source's `exitLengthMetrics`),
            // pivoting on the street doorway so the door and run landings stay put.
            float lengthScale = headHouse ? (float)StationFootprints.ExitLengthMetrics(record).Scale : 1f;
            float lengthShift = (float)(StationFootprints.ExitLengthPivot * (1 - lengthScale));
            if (scale == 1f && shift == 0f && lengthScale == 1f) return;

            int childCount = root.transform.childCount;
            var geometry = new GameObject("Exit geometry").transform;
            geometry.SetParent(root.transform, false);
            for (int i = 0; i < childCount; ++i)
                root.transform.GetChild(0).SetParent(geometry, false);
            geometry.localPosition = new Vector3(shift, 0, lengthShift);
            geometry.localScale = new Vector3(scale, 1, lengthScale);
            if (lengthScale == 1f) return;
            // The exported threshold is anchored at the street edge. Keep its
            // three 300 mm treads aligned to the run-time concrete strips. The
            // nested glTF node still uses the source model's Y-along-run axis.
            foreach (var part in geometry.GetComponentsInChildren<Transform>(true)) {
                if (part.name != "exit-threshold") continue;
                var size = part.localScale;
                size.y /= lengthScale;
                part.localScale = size;
                break;
            }
        }

        StagedStreetItem StageExitItem(
            StationDocument document, StationIndex index, RuntimeCatalogue catalogue, Shader shader,
            Transform stagingRoot, Transform worldRoot, StationModuleRecord record,
            List<StationModuleRecord> rampRecords, WorldState state, StreetWorldCache cache,
            Action<string, string, string, string> reportUnresolved) {
            var module = record.Facts;
            var visual = ModuleViews.Resolve(module, Array.Empty<ModuleFacts>(), catalogue, document?.City);
            if (visual.Kind == ModuleViewKind.None) return null;
            if (!visual.HasModel) {
                reportUnresolved("module-group", module.Type, module.Id,
                    "unresolved:" + (visual.Detail.Length > 0 ? visual.Detail : "no-view"));
                return null;
            }
            if (!catalogue.TryGet(visual.Key, out var entry) || entry.prefab == null) {
                reportUnresolved("module-group", module.Type, module.Id, "unresolved:no-prefab:" + visual.Key);
                return null;
            }
            var style = module.Config != null ? module.Config.Text("style") : "";
            var root = UnityEngine.Object.Instantiate(entry.prefab, stagingRoot, false);
            StationCommonMaterials.UpgradePrefabHierarchy(root, entry.prefab.name);
            root.name = (string.IsNullOrEmpty(module.Id) ? "module" : module.Id) + " " + module.Type;
            StationEditTrace.AddInstantiatedPrefab();
            FitExitPrefab(root, record, visual.Key);

            if (string.Equals(style, "doorway", StringComparison.Ordinal)) {
                var pivot = Pivot(module, entry);
                double mountZ = module.Config != null ? module.Config.Number("mountZ", module.Z + 1) : (module.Z + 1);
                pivot.y += (float)(mountZ - (module.Z + 1));
                root.transform.SetPositionAndRotation(pivot, ModulePlacement.Rotation(module));
                List<Material> doorwayMats = null;
                ApplyDoorwayCityColour(document != null ? document.City : "", root, ref doorwayMats);
                bool hasBounds = TryDocumentBounds(root.transform, worldRoot, out var bounds);
                return new StagedStreetItem {
                    Module = module,
                    Built = new BuiltModule { ModuleId = module.Id, Type = module.Type, View = root, Key = visual.Key },
                    Record = new StationViewRecord {
                        Role = Role, ModuleId = module.Id, View = root,
                        Bounds = hasBounds ? bounds : default, HasBounds = hasBounds,
                        LevelMin = module.Z, LevelMax = module.Z + 1,
                    },
                    Materials = doorwayMats,
                    NeedsExitArtwork = true,
                    PrefabPath = entry.prefabPath,
                };
            }

            root.transform.SetPositionAndRotation(ModulePlacement.Resolve(record, entry, index),
                ModulePlacement.Rotation(module));
            List<Mesh> exitMeshes = null;
            AddExitLiftBay(index, record, shader, state, cache, root, ref exitMeshes);
            var openings = StationExitOpenings.For(rampRecords, record);
            if (openings != null && openings.IsHeadHouse) {
                var padMesh = BuildHeadHousePadStrips(shader, state, cache, module, openings, root, out _);
                (exitMeshes ??= new List<Mesh>()).Add(padMesh);
            }
            return new StagedStreetItem {
                Module = module,
                Built = new BuiltModule { ModuleId = module.Id, Type = module.Type, View = root, Key = visual.Key },
                Record = new StationViewRecord {
                    Role = Role, ModuleId = module.Id, View = root,
                    LevelMin = module.Z, LevelMax = module.Z + 1,
                },
                Meshes = exitMeshes,
                NeedsExitArtwork = true,
                PrefabPath = entry.prefabPath,
            };
        }

        StagedStreetItem StageGuidepostItem(
            StationDocument document, StationIndex index, RuntimeCatalogue catalogue, Transform stagingRoot, StationModuleRecord record,
            Action<string, string, string, string> reportUnresolved) {
            var module = record.Facts;
            var visual = ModuleViews.Resolve(module, Array.Empty<ModuleFacts>(), catalogue, document?.City);
            if (visual.Kind == ModuleViewKind.None) return null;
            if (!visual.HasModel) {
                reportUnresolved("module-group", module.Type, module.Id,
                    "unresolved:" + (visual.Detail.Length > 0 ? visual.Detail : "no-view"));
                return null;
            }
            if (!catalogue.TryGet(visual.Key, out var entry) || entry.prefab == null) {
                reportUnresolved("module-group", module.Type, module.Id, "unresolved:no-prefab:" + visual.Key);
                return null;
            }
            var root = UnityEngine.Object.Instantiate(entry.prefab, stagingRoot, false);
            StationCommonMaterials.UpgradePrefabHierarchy(root, entry.prefab.name);
            root.name = (string.IsNullOrEmpty(module.Id) ? "module" : module.Id) + " " + module.Type;
            root.transform.SetPositionAndRotation(ModulePlacement.Resolve(record, entry, index),
                ModulePlacement.Rotation(module));
            StationEditTrace.AddInstantiatedPrefab();
            return new StagedStreetItem {
                Module = module,
                Built = new BuiltModule { ModuleId = module.Id, Type = module.Type, View = root, Key = visual.Key },
                Record = new StationViewRecord {
                    Role = Role, ModuleId = module.Id, View = root,
                    LevelMin = module.Z, LevelMax = module.Z + 1,
                },
                NeedsExitArtwork = true,
                PrefabPath = entry.prefabPath,
            };
        }

        void AddExitLiftBay(StationIndex index, StationModuleRecord exit, Shader shader, WorldState state,
            StreetWorldCache cache, GameObject root, ref List<Mesh> meshes) {
            if (index == null || !StationExitSnapping.AcceptsLift(exit)) return;
            var lift = StationExitSnapping.AttachedLift(exit, index.ModulesOfType("lift"));
            if (!StationExitSnapping.TryLiftBay(exit, lift, out var bay)) return;
            int height = StationExitSnapping.LiftBayHeight(lift);
            if (height <= 0) return;
            Material glass = null;
            var span = StationFootprints.ExitSpan(exit);
            bool covered = exit.Config.Bool("covered", true);
            double backY = StationFootprints.ExitLengthMetrics(exit).BackY;
            foreach (var renderer in root.GetComponentsInChildren<MeshRenderer>(true)) {
                var material = renderer.sharedMaterial;
                var materialName = material ? material.name : "";
                bool glazing = materialName.IndexOf("glass", StringComparison.OrdinalIgnoreCase) >= 0;
                if (glazing && !glass) glass = material;
                bool rail = !covered && StationCommonMaterials.IsStainlessMaterial(material);
                if (glazing || rail) TrimExitBarrier(renderer, root.transform, span, bay, backY);
            }
            var concrete = ExitConcreteMaterial(shader, state, cache);
            var steel = ExitElevatorStainlessMaterial(shader, state, cache);
            var trim = TrackMaterial(shader, state, cache, "exit elevator trim", StationMaterials.Dark, .4f, .18f);
            var sign = TrackMaterial(shader, state, cache, "exitHeaderPlate_elevator", StationMaterials.Light, .5f, .02f);
            BuildExitLiftShell(bay, height, StationExitSnapping.LiftDoorFaces(exit, lift, bay), root.transform,
                concrete, steel, trim, glass ? glass : steel, sign,
                meshes ??= new List<Mesh>(), backY);
        }

        static void TrimExitBarrier(MeshRenderer renderer, Transform hall, StationFootprints.ExitSpanValue span, StationExitLiftBay bay, double backY) {
            var part = renderer.transform;
            var mesh = renderer.GetComponent<MeshFilter>()?.sharedMesh;
            if (!mesh) return;
            var bounds = mesh.bounds;
            var centre = hall.InverseTransformPoint(part.TransformPoint(bounds.center));
            bool rear = bay.Side == 0;
            float wall = rear ? (float)backY : (float)(span.Centre + span.Half * bay.Side);
            if (Mathf.Abs((rear ? centre.z : centre.x) - wall) > .18f) return;
            var alongWall = rear ? Vector3.right : Vector3.forward;
            int axis = 0;
            float depth = 0;
            for (int i = 0; i < 3; i++) {
                var direction = Vector3.zero;
                direction[i] = 1;
                float alignment = Mathf.Abs(Vector3.Dot(hall.InverseTransformDirection(part.TransformDirection(direction)), alongWall));
                if (alignment <= depth) continue;
                depth = alignment;
                axis = i;
            }
            var lengthAxis = Vector3.zero;
            lengthAxis[axis] = bounds.extents[axis];
            float half = Mathf.Abs(Vector3.Dot(hall.InverseTransformVector(part.TransformVector(lengthAxis)), alongWall));
            if (half <= .0001f) return;
            float mid = Vector3.Dot(centre, alongWall);
            float lo = mid - half, hi = mid + half;
            float cutLo = (float)(rear ? bay.X - bay.Size / 2.0 : bay.Back);
            float cutHi = (float)(rear ? bay.X + bay.Size / 2.0 : bay.Front);
            if (hi <= cutLo || lo >= cutHi) return;
            bool left = lo < cutLo - .001f, right = hi > cutHi + .001f;
            if (!left && !right) {
                part.gameObject.SetActive(false);
                return;
            }
            void Fit(Transform segment, float keepLo, float keepHi) {
                var scale = segment.localScale;
                scale[axis] *= (keepHi - keepLo) / (2 * half);
                segment.localScale = scale;
                float current = Vector3.Dot(hall.InverseTransformPoint(segment.TransformPoint(bounds.center)), alongWall);
                segment.position += hall.TransformVector(alongWall * ((keepLo + keepHi) * .5f - current));
            }
            if (left && right) {
                var other = UnityEngine.Object.Instantiate(part.gameObject, part.parent, false).transform;
                Fit(other, cutHi, hi);
            }
            if (left) Fit(part, lo, cutLo);
            else Fit(part, cutHi, hi);
        }

        internal const string ExitLiftShellName = "exit-elevator-bay";

        internal static void BuildExitLiftShell(StationExitLiftBay bay, int height, int doors,
            Transform parent, Material stone, Material steel, Material trim, Material glass, Material sign, List<Mesh> meshes, double? backY = null) {
            var root = new GameObject(ExitLiftShellName).transform;
            root.SetParent(parent, false);
            root.localPosition = new Vector3((float)bay.X, 0, (float)(bay.Back + bay.Front) * .5f);
            float k = bay.Size * .5f;
            float cap = height + .025f;
            var vertices = new List<Vector3>();
            var triangles = new List<int>();
            var uv = new List<Vector2>();
            Vector3 Point(float x, float y, float z, int turn) {
                StationExitSnapping.ExitRotate(x, y, turn, out var dx, out var dy);
                return new Vector3((float)dx, z, (float)dy);
            }
            void Box(float x, float y, float z, float w, float d, float h, int turn = 0) {
                var size = (turn & 1) == 0 ? new Vector3(w, h, d) : new Vector3(d, h, w);
                BoxFaces.AppendAxisAlignedUv(vertices, triangles, uv, Point(x, y, z, turn), size);
            }
            void Mount(string name, Material material) {
                if (vertices.Count == 0) return;
                var mesh = new Mesh { name = name };
                mesh.SetVertices(vertices);
                mesh.SetTriangles(triangles, 0);
                mesh.SetUVs(0, uv);
                mesh.RecalculateNormals();
                mesh.RecalculateBounds();
                var go = new GameObject(name, typeof(MeshFilter), typeof(MeshRenderer));
                go.transform.SetParent(root, false);
                go.GetComponent<MeshFilter>().sharedMesh = mesh;
                go.GetComponent<MeshRenderer>().sharedMaterial = material;
                meshes.Add(mesh);
                vertices.Clear(); triangles.Clear(); uv.Clear();
            }
            bool HasDoor(int turn) => (doors & (1 << turn)) != 0;
            for (int turn = 0; turn < 4; turn++) {
                bool door = HasDoor(turn);
                for (float bottom = 0; bottom < cap; bottom += .76f) {
                    float course = Math.Min(.752f, cap - bottom);
                    if (course < .018f) continue;
                    if (door) {
                        Box(-.858f * k, k - .012f, bottom + course * .5f, .276f * k, .066f, course, turn);
                        Box(.858f * k, k - .012f, bottom + course * .5f, .276f * k, .066f, course, turn);
                    } else Box(0, k - .027f, bottom + course * .5f, bay.Size, .056f, course, turn);
                }
                if (door) Box(0, k - .01f, (cap + 2.32f) * .5f, 1.45f * k, .075f, cap - 2.32f, turn);
            }
            Box(0, 0, cap - .045f, bay.Size + .02f, bay.Size + .04f, .09f);
            if (bay.Side == 0) {
                float extension = (float)((backY ?? bay.Front) - bay.Front);
                Box(0, k + .045f + extension * .5f, cap * .5f, bay.Size, .105f + extension, cap);
            }
            else Box(-bay.Side * (k + .045f), 0, cap * .5f, .105f, bay.Size, cap);
            Mount("exit-elevator-stone", stone);

            for (int turn = 0; turn < 4; turn++) {
                if (!HasDoor(turn)) continue;
                Box(0, k + .014f, .015f, 1.46f * k, .14f, .03f, turn);
                Box(0, k + .602f, 2.79f, 1.74f * k, .035f, .052f, turn);
                for (int side = -1; side <= 1; side += 2)
                    Box(side * .85f * k, k + .29f, 2.79f, .033f, .63f, .052f, turn);
            }
            Mount("exit-elevator-threshold-and-frame", steel);
            for (int turn = 0; turn < 4; turn++)
                if (HasDoor(turn)) Box(0, k + .29f, 2.79f, 1.7f * k, .63f, .042f, turn);
            Mount("exit-elevator-door-canopy", glass);
            for (int turn = 0; turn < 4; turn++) {
                if (!HasDoor(turn)) continue;
                Box(-.84f * k, k + .029f, 1.13f, .10f, .032f, .21f, turn);
                Box(0, k + .031f, cap - .145f, .86f, .035f, .1f, turn);
                Box(0, k + .029f, 2.59f, 1.71f * k, .055f, .315f, turn);
            }
            Mount("exit-elevator-trim", trim);
            if (!sign) return;
            for (int turn = 0; turn < 4; turn++) {
                if (!HasDoor(turn)) continue;
                float half = .83f * k;
                vertices.AddRange(new[] { Point(-half, k + .061f, 2.45f, turn), Point(half, k + .061f, 2.45f, turn),
                    Point(half, k + .061f, 2.73f, turn), Point(-half, k + .061f, 2.73f, turn) });
                triangles.AddRange(new[] { 0, 1, 2, 0, 2, 3 });
                uv.AddRange(new[] { Vector2.right, Vector2.zero, Vector2.up, Vector2.one });
                Mount("exit-elevator-sign", sign);
            }
        }

        internal static int RetireExitPadRenderers(GameObject root, out Material concrete) {
            int retired = 0;
            concrete = null;
            foreach (var renderer in root.GetComponentsInChildren<MeshRenderer>(true)) {
                if (!renderer) continue;
                // The promoted export used to tag its plinth **explicitly**: the GLB nodes are
                // named `exit-concrete-base` (the material is `exitConcrete`). A name is
                // the export contract; a substring in a material name was a heuristic that
                // missed a renamed material and left the whole pad in place.
                var nodeName = renderer.transform != null ? renderer.transform.name : "";
                bool pad = nodeName.StartsWith("exit-concrete-base", StringComparison.Ordinal) ||
                    nodeName.StartsWith("exit-pad", StringComparison.Ordinal) ||
                    nodeName.StartsWith("exit-plinth", StringComparison.Ordinal);
                if (!pad) {
                    foreach (var material in renderer.sharedMaterials) {
                        if (!material || material.name.IndexOf("exitConcrete", StringComparison.OrdinalIgnoreCase) < 0) continue;
                        pad = true;
                        break;
                    }
                }
                if (!pad) continue;
                foreach (var material in renderer.sharedMaterials)
                    if (material && concrete == null) concrete = material;
                RetirePadGeometry(renderer);
                retired++;
            }
            return retired;
        }

        Mesh BuildHeadHousePadStrips(Shader shader, WorldState state, StreetWorldCache cache,
            ModuleFacts module, StationExitOpenings openings, GameObject root, out int retired) {
            retired = RetireExitPadRenderers(root, out var concrete);
            if (concrete == null) {
                // The pad-free export carries no concrete material of its own, so the finish
                // comes from its explicit runtime binding: the same `floor.concrete` station
                // finish the web pad draws (`finishSlab(g, ctx.finish('floor.concrete'), …)`),
                // with the source's own metre UVs (18 §6). A missing finish library falls back
                // to the flat concrete palette slot and is named, never silently accepted.
                concrete = ExitConcreteMaterial(shader, state, cache);
            }
            if (retired == 0) {
                // New pad-free assets carry nothing to retire: that is the contract, not a gap.
                // A legacy prefab whose pad this has to strip is named so the export is traceable.
                ExitNotes.Add("exit-pad-free:" + module.Id + " pads=" + openings.Pads.Count);
            }
            var mesh = BuildExitPadMesh(openings, (string.IsNullOrEmpty(module.Id) ? "exit" : module.Id) + " pad");
            var strips = new GameObject("exit pad strips");
            strips.transform.SetParent(root.transform, false);
            strips.AddComponent<MeshFilter>().sharedMesh = mesh;
            var stripRenderer = strips.AddComponent<MeshRenderer>();
            stripRenderer.sharedMaterial = concrete;
            stripRenderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            return mesh;
        }

        internal static Mesh BuildExitPadMesh(StationExitOpenings openings, string name) {
            int padCount = openings.Pads.Count + openings.LandingPads.Count;
            var vertices = new List<Vector3>(padCount * 24);
            var triangles = new List<int>(padCount * 36);
            var uvs = new List<Vector2>(padCount * 24);
            for (int i = 0; i < openings.Pads.Count; i++) {
                var pad = openings.Pads[i];
                // The description is in the exit's own metres (x across the bays, y along the run);
                // the placed root already carries the cell centre and the saved quarter turn.
                BoxFaces.AppendAxisAlignedUv(vertices, triangles, uvs,
                    new Vector3((float)pad.X, (float)(pad.Height / 2), (float)pad.Y),
                    new Vector3((float)pad.Width, (float)pad.Height, (float)pad.Length));
            }
            // The source's per-run concrete landings (`buildExit`): a stair's upper landing is
            // floored even though the corridor below it is open. Escalators have none — their own
            // deck is the landing — so this changes nothing for the two loaded Zoo escalator runs
            // in one column, and closes exactly the 1 m square a stair column would otherwise leave
            // open under the street edge (RCA 16 §5.1).
            for (int i = 0; i < openings.LandingPads.Count; i++) {
                var pad = openings.LandingPads[i];
                BoxFaces.AppendAxisAlignedUv(vertices, triangles, uvs,
                    new Vector3((float)pad.X, (float)(pad.Height / 2), (float)pad.Y),
                    new Vector3((float)pad.Width, (float)pad.Height, (float)pad.Length));
            }
            var mesh = new Mesh { name = name };
            mesh.SetVertices(vertices);
            mesh.SetTriangles(triangles, 0);
            mesh.SetUVs(0, uvs);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }

        /// <summary>
        /// The head-house floor's concrete: the station finish the source pad draws
        /// (`floor.concrete`), resolved through the same library the cell mesher builds. It is
        /// acquired on first need and owned by the world, so a staged candidate never shares
        /// the outgoing station's finishes. A missing library falls back to the flat concrete
        /// palette slot and every head-house says so by name (18 §6).
        /// </summary>
        Material ExitConcreteMaterial(Shader shader, WorldState state, StreetWorldCache cache) {
            if (state.Finishes == null) state.Finishes = StationCellRenderer.AcquireLibrary(shader);
            var finish = state.Finishes != null ? state.Finishes.For(StationFinishIds.DefaultMaterial) : null;
            if (finish) return finish;
            ExitNotes.Add("exit-concrete-finish-missing:" + StationFinishIds.DefaultMaterial);
            return TrackMaterial(shader, state, cache, "exit concrete", StationMaterials.Platform, .8f, .02f);
        }

        /// <summary>
        /// Take a legacy prefab's baked plinth out of the drawn hierarchy. Switching the
        /// renderer off was not enough: the registered `StationVisibilityTarget` collected it
        /// and the next view-mode pass switched it back on, which is exactly how the street
        /// stayed capped over a wellway (18 §6). The mesh is cleared first so no triangle
        /// survives even the frame in which Unity defers the destroy, every collider under the
        /// node goes, and then the node itself.
        /// </summary>
        static void RetirePadGeometry(MeshRenderer renderer) {
            var filter = renderer.GetComponent<MeshFilter>();
            if (filter) filter.sharedMesh = null;
            renderer.enabled = false;
            foreach (var collider in renderer.GetComponentsInChildren<Collider>(true)) Destroy(collider);
            Destroy(renderer.gameObject);
        }

        /// <summary>
        /// Which layer still owns a triangle over a wellway. After the tagged pad is
        /// retired and the strips are laid from the shared opening description, any
        /// **enabled** renderer whose document plan box covers a wellway cell is a cover
        /// that must be named. A clear exit records none; the note names every survivor by
        /// node and material so the responsible layer is identifiable.
        /// </summary>
        void AuditExitWellway(StationViewBuildContext context, ModuleFacts module, StationExitOpenings openings,
            GameObject root) {
            var wells = openings.WellwayCells();
            if (wells.Count == 0) return;
            int covered = 0;
            foreach (var renderer in root.GetComponentsInChildren<MeshRenderer>(true)) {
                if (!renderer || !renderer.enabled) continue;
                var bounds = renderer.bounds;
                var min = StationCoordinates.WorldToDocument(bounds.min);
                var max = StationCoordinates.WorldToDocument(bounds.max);
                for (int i = 0; i < wells.Count; i++) {
                    var cell = wells[i];
                    if (max.x <= cell.X || min.x >= cell.X + 1 || max.z <= cell.Y || min.z >= cell.Y + 1) continue;
                    if (max.y <= cell.Z || min.y >= cell.Z + 1.2f) continue;
                    covered++;
                    var materialNames = new StringBuilder();
                    var sharedMaterials = renderer.sharedMaterials;
                    for (int m = 0; m < sharedMaterials.Length; m++) {
                        var material = sharedMaterials[m];
                        if (!material) continue;
                        if (materialNames.Length > 0) materialNames.Append(',');
                        materialNames.Append(material.name);
                    }
                    WellwayOwners.Add(module.Id + " well=" + cell.X + "," + cell.Y + "," + cell.Z +
                        " layer=" + (renderer.transform != null ? renderer.transform.name : "?") +
                        " materials=" + materialNames);
                    break;
                }
            }
            if (covered == 0) {
                WellwayOwners.Add(module.Id + " clear wells=" + wells.Count);
            } else {
                context.ReportUnresolved("exit-wellway-covered", module.Type, module.Id,
                    covered + " enabled renderer(s) still cover a wellway of " + module.Id + ": " +
                    string.Join("; ", WellwayOwners.FindAll(note => note.StartsWith(module.Id + " ", StringComparison.Ordinal))));
            }
        }

        /// <summary>
        /// Plan 16 §5.3 — a 导向柱's printed plates. The promoted `Guidepost.prefab` is the
        /// source builder's Guangzhou export: its station face (two upper 256×277 plates and
        /// one tall 256×993 rear plate) and its square exit letter plate are baked from the
        /// empty review document. `StationExitArtwork` disables each baked plate and mounts a
        /// replaceable one at the same node, painted from the committed station name/nameEn,
        /// the exit resolved by `cfg.exitId` and the shell locale. The pictogram, logo collar,
        /// column and base stay the promoted prefab's own parts.
        /// </summary>
        bool BuildGuidepost(StationViewBuildContext context, ModuleFacts module, ModuleFacts[] station, WorldState state) {
            if (!TryResolve(context, module, station, out var entry, out var key, out var diagnostic)) {
                if (diagnostic != null) context.ReportUnresolved("module-group", module.Type, module.Id, diagnostic);
                return true;
            }
            var built = Place(context, module, entry, key, state);
            StationExitArtwork.Bind(context, () => FacesFor(context, state), built.View, module, station, entry.prefabPath);
            return true;
        }

        /// <summary>This world's street-artwork scope, created on first need.</summary>
        StationExitArtworkScope FacesFor(StationViewBuildContext context, WorldState state) =>
            FacesForWorld(context.World, state);

        StationExitArtworkScope FacesForWorld(StationWorldView world, WorldState state) {
            if (state.Faces != null && state.Faces.gameObject != null) {
                if (state.Faces.World == null) state.Faces.World = world;
                return state.Faces;
            }
            state.Faces = StationExitArtwork.CreateScope(world.RoleRoot(Role), world);
            if (state.Faces != null) state.Faces.World = world;
            return state.Faces;
        }

        /// <summary>
        /// `DoorwayExitModel`: recolour `doorwayPanel_*` to `cityStyleFor(city).entranceColour`
        /// when the committed station uses a non-Guangzhou city style.
        /// </summary>
        static void ApplyDoorwayCityColour(string city, GameObject root, ref List<Material> ownedMaterials) {
            if (!root) return;
            var hex = DoorwayEntranceHex(city);
            if (string.IsNullOrEmpty(hex) || string.Equals(hex, "#c22f28", StringComparison.OrdinalIgnoreCase)) return;
            if (!ColorUtility.TryParseHtmlString(hex, out var srgb)) return;
            foreach (var renderer in root.GetComponentsInChildren<MeshRenderer>(true)) {
                if (!renderer) continue;
                var materials = renderer.sharedMaterials;
                bool changed = false;
                for (int i = 0; i < materials.Length; i++) {
                    var template = materials[i];
                    if (!template || template.name == null) continue;
                    if (template.name.IndexOf("doorwayPanel", StringComparison.OrdinalIgnoreCase) < 0) continue;
                    var clone = new Material(template) { name = template.name + " (" + city + ")" };
                    if (clone.HasProperty("baseColorFactor")) {
                        bool linearSlot = template.GetColor("baseColorFactor").r < .65f;
                        clone.SetColor("baseColorFactor", linearSlot ? srgb.linear : srgb);
                    }
                    if (clone.HasProperty("_BaseColor")) clone.SetColor("_BaseColor", srgb);
                    if (clone.HasProperty("_Color")) clone.color = srgb;
                    (ownedMaterials ??= new List<Material>(2)).Add(clone);
                    materials[i] = clone;
                    changed = true;
                }
                if (changed) renderer.sharedMaterials = materials;
            }
        }

        static string DoorwayEntranceHex(string city) {
            switch ((city ?? "").Trim().ToLowerInvariant()) {
                case "shenzhen": return "#101b2b";
                case "shanghai": return "#353b35";
                case "beijing": return "#073563";
                case "chengdu": return "#343433";
                case "chongqing": return "#f2f0dd";
                case "wuhan": return "#183b70";
                case "nanjing": return "#14213f";
                case "tianjin": return "#171b1d";
                case "hangzhou": return "#25292b";
                case "xian": return "#a51b31";
                case "zhengzhou": return "#282724";
                default: return "#c22f28";
            }
        }

        /// <summary>The parsed record behind a built module, by index first and then by cell.</summary>
        static StationModuleRecord ExitRecord(StationViewBuildContext context, ModuleFacts module) {
            if (context.Index != null && !string.IsNullOrEmpty(module.Id)) {
                var indexed = context.Index.GetModule(module.Id);
                if (indexed != null) return indexed;
            }
            var modules = context.Document.Modules;
            for (int i = 0; i < modules.Count; i++) {
                var record = modules[i];
                if (record?.Facts == null) continue;
                if (!string.IsNullOrEmpty(module.Id) && string.Equals(record.Facts.Id, module.Id, StringComparison.Ordinal)) return record;
            }
            for (int i = 0; i < modules.Count; i++) {
                var record = modules[i];
                if (record?.Facts == null) continue;
                if (record.Facts.X == module.X && record.Facts.Y == module.Y && record.Facts.Z == module.Z &&
                    string.Equals(record.Facts.Type, module.Type, StringComparison.Ordinal)) return record;
            }
            return null;
        }

        /// <summary>
        /// The bridge options a saved `track` run carries (`cfg.bridge`, `cfg.bridgeRailing`) —
        /// null for a run on the ground. The neighbouring-run upright list is only computed for an
        /// overhead run, because that is the only case the source asks for it
        /// (`neighboringGantryPosts` reads the gantry a bridge's own barrier must clear).
        /// </summary>
        static bool CellCoversBridgeOverhangEdge(StationCellRecord cell, int fx, int fy, float depth) {
            if (cell == null || !cell.IsSolid) return false;
            var shape = StationCellRules.ShapeOf(cell.Tags);
            if (shape.IsFull) return true;
            if (shape.Kind == StationShapeKind.Triangle) return false;
            var mask = StationCellRules.WallCutMask(cell.Tags);
            var rects = StationCellRules.CutRectangles(mask);
            if (rects.Count == 0) return false;
            double d = Math.Min(1d, Math.Max(0.01d, depth));
            double ax0, ax1, ay0, ay1, bx0, bx1, by0, by1;
            if (fx > 0) {
                ax0 = 1d - d; ax1 = 1d; ay0 = 0d; ay1 = 0.5d;
                bx0 = 1d - d; bx1 = 1d; by0 = 0.5d; by1 = 1d;
            } else if (fx < 0) {
                ax0 = 0d; ax1 = d; ay0 = 0d; ay1 = 0.5d;
                bx0 = 0d; bx1 = d; by0 = 0.5d; by1 = 1d;
            } else if (fy > 0) {
                ax0 = 0d; ax1 = 0.5d; ay0 = 1d - d; ay1 = 1d;
                bx0 = 0.5d; bx1 = 1d; by0 = 1d - d; by1 = 1d;
            } else {
                ax0 = 0d; ax1 = 0.5d; ay0 = 0d; ay1 = d;
                bx0 = 0.5d; bx1 = 1d; by0 = 0d; by1 = d;
            }
            bool coverA = false, coverB = false;
            for (int r = 0; r < rects.Count; r++) {
                var rect = rects[r];
                if (rect.X0 <= ax0 + 1e-6 && rect.X1 >= ax1 - 1e-6 && rect.Y0 <= ay0 + 1e-6 && rect.Y1 >= ay1 - 1e-6) coverA = true;
                if (rect.X0 <= bx0 + 1e-6 && rect.X1 >= bx1 - 1e-6 && rect.Y0 <= by0 + 1e-6 && rect.Y1 >= by1 - 1e-6) coverB = true;
            }
            return coverA && coverB;
        }

        static RailBridgeOptions RailBridgeOptionsFor(StationDocument document, StationIndex index, ModuleFacts module,
            ModuleFacts[] station, bool catenary, int thirdRail) {
            if (!module.Config.Bool("bridge")) return null;
            var options = new RailBridgeOptions {
                Railing = module.Config.Text("bridgeRailing"),
                GroundTrack = module.Z <= StationBridgePillars.GroundTrackMaxZ,
                VehicleWidth = StockWidthOf(document, module),
                StopperEnd = StationRailGeometry.BridgeStopperEnd(module.Config.Text("bridgeStopper")),
            };
            if (options.Railing.Length == 0) options.Railing = "railing";
            if (options.HasRailing) {
                if (catenary) options.NeighborPosts = NeighboringGantryPosts(document, module, station, thirdRail);
                ResolveBridgeBarrierCaps(document, module, station,
                    out options.CapNegStart, out options.CapNegEnd, out options.CapPosStart, out options.CapPosEnd);
            }
            if (index != null) {
                float d = Mathf.Max(1f, module.Depth);
                float support = StationRailGeometry.TrackSideFixtureOffset(d, options.VehicleWidth);
                bool hasGantry = catenary && string.Equals(
                    StationRailGeometry.EffectiveCatenaryStyle(module.Config.Bool("tunnel"), true, module.Config.Text("catenaryStyle")),
                    "gantry", StringComparison.Ordinal);
                float span = options.HasRailing || hasGantry || !options.GroundTrack ? Mathf.Max(d, support * 2f + .12f) : d;
                float shoulderDepth = (span - d) * .5f;
                if (shoulderDepth > 1e-6f) {
                    int w = Math.Max(1, module.Width);
                    int di = Math.Max(1, module.Depth);
                    int zBelow = module.Z - 1;
                    bool groundBelow = zBelow == (int)StationFootprints.GroundZ;
                    RotateLocal(module.Rotation, 0, 1, out var negFxD, out var negFyD);
                    RotateLocal(module.Rotation, 0, -1, out var posFxD, out var posFyD);
                    int negFx = (int)Math.Round(negFxD), negFy = (int)Math.Round(negFyD);
                    int posFx = (int)Math.Round(posFxD), posFy = (int)Math.Round(posFyD);
                    bool[] negOpen = null, posOpen = null, negSolid = null, posSolid = null;
                    for (int i = 0; i < w; i++) {
                        RotateLocal(module.Rotation, i, -1, out var ndx, out var ndy);
                        int nwx = module.X + (int)Math.Round(ndx);
                        int nwy = module.Y + (int)Math.Round(ndy);
                        bool nCovers = (index.TryGetCell(nwx, nwy, zBelow, out var nCell) &&
                                CellCoversBridgeOverhangEdge(nCell, negFx, negFy, shoulderDepth))
                            || (groundBelow && !StationFootprints.IsGroundHole(index, nwx, nwy));
                        if (nCovers) {
                            if (negOpen == null) {
                                negOpen = new bool[w];
                                for (int k = 0; k < w; k++) negOpen[k] = true;
                                negSolid = new bool[w];
                            }
                            negOpen[i] = false;
                            negSolid[i] = true;
                        }
                        RotateLocal(module.Rotation, i, di, out var pdx, out var pdy);
                        int pwx = module.X + (int)Math.Round(pdx);
                        int pwy = module.Y + (int)Math.Round(pdy);
                        bool pCovers = (index.TryGetCell(pwx, pwy, zBelow, out var pCell) &&
                                CellCoversBridgeOverhangEdge(pCell, posFx, posFy, shoulderDepth))
                            || (groundBelow && !StationFootprints.IsGroundHole(index, pwx, pwy));
                        if (pCovers) {
                            if (posOpen == null) {
                                posOpen = new bool[w];
                                for (int k = 0; k < w; k++) posOpen[k] = true;
                                posSolid = new bool[w];
                            }
                            posOpen[i] = false;
                            posSolid[i] = true;
                        }
                    }
                    options.NegDeckOpen = negOpen;
                    options.PosDeckOpen = posOpen;
                    options.NegShoulderSolidBelow = negSolid;
                    options.PosShoulderSolidBelow = posSolid;
                }
            }
            return options;
        }

        /// <summary>
        /// Port of `TrackGantry.ts:bridgeBarrierCaps`: each open end of a bridge track's negative
        /// (`-y`) and positive (`+y`) railings/sound barriers gets a vertical capping beam unless a
        /// parallel same-level bridge continues the exact same barrier line with height >= own height.
        /// </summary>
        static void ResolveBridgeBarrierCaps(StationDocument document, ModuleFacts bridge,
            IReadOnlyList<ModuleFacts> station, out bool negStart, out bool negEnd, out bool posStart, out bool posEnd) {
            negStart = negEnd = posStart = posEnd = true;
            if (bridge == null || station == null || !bridge.Config.Bool("bridge")) return;
            var ownRailing = bridge.Config.Text("bridgeRailing");
            if (ownRailing.Length == 0) ownRailing = "railing";
            if (string.Equals(ownRailing, "none", StringComparison.Ordinal)) return;

            float d = Mathf.Max(1f, bridge.Depth);
            float cy = (d - 1f) * .5f;
            float ownOffset = StationRailGeometry.TrackSideFixtureOffset(d, StockWidthOf(document, bridge));
            double ownTop = StationFootprints.BridgeBarrierTop(ownRailing);
            int ownAxis = StationFootprints.NormRot(bridge.Rotation) % 2;
            float yNeg = cy - ownOffset;
            float yPos = cy + ownOffset;
            float bridgeWidth = Mathf.Max(1f, bridge.Width);

            for (int i = 0; i < station.Count; i++) {
                var other = station[i];
                if (other == null || !string.Equals(other.Type, "track", StringComparison.Ordinal)) continue;
                if (string.Equals(other.Id, bridge.Id, StringComparison.Ordinal)) continue;
                if (other.Z != bridge.Z || !other.Config.Bool("bridge")) continue;
                var otherRailing = other.Config.Text("bridgeRailing");
                if (otherRailing.Length == 0) otherRailing = "railing";
                if (string.Equals(otherRailing, "none", StringComparison.Ordinal)) continue;
                if (StationFootprints.NormRot(other.Rotation) % 2 != ownAxis) continue;
                if (StationFootprints.BridgeBarrierTop(otherRailing) < ownTop - 1e-6) continue;

                float od = Mathf.Max(1f, other.Depth);
                float ocy = (od - 1f) * .5f;
                float otherOffset = StationRailGeometry.TrackSideFixtureOffset(od, StockWidthOf(document, other));
                float otherWidth = Mathf.Max(1f, other.Width);
                for (int side = -1; side <= 1; side += 2) {
                    float oy = ocy + side * otherOffset;
                    for (int endIdx = 0; endIdx < 2; endIdx++) {
                        float ox = endIdx == 0 ? -.5f : otherWidth - .5f;
                        RotateLocal(other.Rotation, ox, oy, out var dx, out var dy);
                        RotateLocal(-bridge.Rotation, other.X - bridge.X + dx, other.Y - bridge.Y + dy, out var localX, out var localY);
                        bool atStart = Math.Abs(localX + .5) < .02;
                        bool atEnd = Math.Abs(localX - (bridgeWidth - .5)) < .02;
                        if (!atStart && !atEnd) continue;
                        if (Math.Abs(localY - yNeg) < .02) {
                            if (atStart) negStart = false;
                            if (atEnd) negEnd = false;
                        }
                        if (Math.Abs(localY - yPos) < .02) {
                            if (atStart) posStart = false;
                            if (atEnd) posEnd = false;
                        }
                    }
                }
            }
        }

        /// <summary>`STOCK[line.stock].width` for a track's line, in metres.</summary>
        static float StockWidthOf(StationDocument document, ModuleFacts module) {
            var line = LineOf(document, module);
            return line != null ? StationRailGeometry.StockWidth(line.Stock) : 0f;
        }

        /// <summary>
        /// Port of `TrackGantry.neighboringGantryPosts`: the uprights **other** runs at the same
        /// elevation stand on the same module seam, expressed in this run's local frame, so the
        /// barrier and its concrete shoulder stop at their faces instead of passing through them.
        /// </summary>
        static IReadOnlyList<Vector2> NeighboringGantryPosts(StationDocument document, ModuleFacts bridge,
            ModuleFacts[] station, int bridgeSide) {
            var posts = new List<Vector2>();
            float bridgeWidth = Mathf.Max(1f, bridge.Width);
            for (int i = 0; i < station.Length; i++) {
                var other = station[i];
                if (other == null || !string.Equals(other.Type, "track", StringComparison.Ordinal)) continue;
                if (string.Equals(other.Id, bridge.Id, StringComparison.Ordinal)) continue;
                if (other.Z != bridge.Z) continue;
                string otherStyle = StationRailGeometry.EffectiveCatenaryStyle(
                    other.Config.Bool("tunnel"), other.Config.Bool("bridge"), other.Config.Text("catenaryStyle"));
                if (!string.Equals(otherStyle, "gantry", StringComparison.Ordinal)) continue;
                if (!string.Equals(StationRailGeometry.PowerOf(document, other), "catenary", StringComparison.Ordinal))
                    continue;
                int side = StationRailGeometry.ThirdRailSide(other, station, StationRailGeometry.LineDirectionOf(document, other));
                float offset = StationRailGeometry.TrackSideFixtureOffset(Mathf.Max(1f, other.Depth), StockWidthOf(document, other));
                float centreAcross = (Mathf.Max(1f, other.Depth) - 1f) * .5f;
                float otherWidth = Mathf.Max(1f, other.Width);
                // Match `TrackGantry.ts:trackGantryLayout`: bridges place posts every 8 m from 0,
                // open gantry platform/ground runs distribute ceil(w/8) posts across the span.
                if (other.Config.Bool("bridge")) {
                    for (float x = 0f; x < otherWidth; x += 8f) {
                        AddNeighborPost(posts, other, bridge, x, centreAcross + side * offset, bridgeWidth);
                    }
                } else {
                    int count = Mathf.Max(1, Mathf.CeilToInt(otherWidth / 8f));
                    for (int p = 0; p < count; p++) {
                        float x = count == 1 ? (otherWidth - 1f) * .5f : (p / (float)(count - 1)) * (otherWidth - 1f) - .5f;
                        AddNeighborPost(posts, other, bridge, x, centreAcross + side * offset, bridgeWidth);
                    }
                }
            }
            return posts;
        }

        static void AddNeighborPost(List<Vector2> posts, ModuleFacts other, ModuleFacts bridge,
            float x, float y, float bridgeWidth) {
            RotateLocal(other.Rotation, x, y, out var dx, out var dy);
            double globalX = other.X - bridge.X + dx;
            double globalY = other.Y - bridge.Y + dy;
            RotateLocal(-bridge.Rotation, globalX, globalY, out var localX, out var localY);
            if (localX < -.56 || localX > bridgeWidth - .44) return;
            posts.Add(new Vector2((float)localX, (float)localY));
        }

        /// <summary>`track.rotateLocal` on doubles (the source's own quarter-turn).</summary>
        static void RotateLocal(int rotation, double i, double j, out double x, out double y) {
            switch (((rotation % 4) + 4) % 4) {
                case 1: x = -j; y = i; break;
                case 2: x = -i; y = -j; break;
                case 3: x = j; y = -i; break;
                default: x = i; y = j; break;
            }
        }

        void BuildTrackRun(StationViewBuildContext context, ModuleFacts module, ModuleFacts[] station, WorldState state,
            StreetWorldCache cache) {
            var item = StageTrackRunItem(context.Document, context.Index, context.TrainCatalogue, context.Shader,
                context.RoleRoot(Role), context.Root, module, station, state, cache, recordNote: true);
            RegisterTrackItem(context, state, cache, item);
        }

        void RegisterTrackItem(StationViewBuildContext context, WorldState state, StreetWorldCache cache, StagedStreetItem item) {
            var module = item.Module;
            state.Modules.Add(item.Built);
            if (!string.IsNullOrEmpty(module.Id)) {
                state.ById[module.Id] = item.Built;
                if (item.IsCatenary) cache.CatenaryTrackIds.Add(module.Id);
            }
            if (item.Meshes != null && item.Meshes.Count > 0) {
                state.Meshes.AddRange(item.Meshes);
                if (!string.IsNullOrEmpty(module.Id)) cache.MeshesByModuleId[module.Id] = item.Meshes;
            }
            if (item.Materials != null && item.Materials.Count > 0) {
                state.Materials.AddRange(item.Materials);
                if (!string.IsNullOrEmpty(module.Id)) cache.MaterialsByModuleId[module.Id] = item.Materials;
            }
            context.World.RegisterModule(Role, module.Id, item.Built.View, item.Record.Part,
                item.Record.HasBounds ? item.Record.Bounds : (StationBox?)null,
                item.Record.LevelMin, item.Record.LevelMax, item.Record.LevelBands);
            state.Count++;
        }

        StagedStreetItem StageTunnelFixture(StationDocument document, Shader shader, Transform parent, Transform worldRoot,
            ModuleFacts module, WorldState state, StreetWorldCache cache) {
            var root = TunnelFixtureRoot(module, parent);
            var meshes = new List<Mesh>();
            AddTunnelParts(root.transform, StationTunnelMeshes.Fixture(module.Config.Text("variant")),
                TunnelMaterials(shader, state, cache), meshes);
            var bands = StationModuleLevels.Of(module, StationLevelGrid.FromDocument(document));
            int band = bands.Length > 0 ? bands[0] : module.Z;
            bool hasBounds = TryDocumentBounds(root.transform, worldRoot, out var bounds);
            return new StagedStreetItem {
                Module = module,
                Built = new BuiltModule { ModuleId = module.Id, Type = module.Type, View = root, Key = "generated:tunnel-fixture" },
                Record = new StationViewRecord { Role = Role, ModuleId = module.Id, Part = "tunnel-fixture", View = root,
                    Bounds = hasBounds ? bounds : BoxOf(module), HasBounds = true, LevelMin = band, LevelMax = band, LevelBands = bands },
                Meshes = meshes,
            };
        }

        static GameObject TunnelFixtureRoot(ModuleFacts module, Transform parent) {
            var root = new GameObject(module.Id + " tunnel fixture");
            root.transform.SetParent(parent, false);
            if (ModulePlacement.TryWallFacePose(module, out var wfPos, out var wfRot)) {
                root.transform.SetPositionAndRotation(wfPos, wfRot);
            } else {
                root.transform.SetPositionAndRotation(
                    new Vector3(module.X + .5f, (float)module.ExactZ + 1, module.Y + .5f) + ModulePlacement.AnchorOffset(module),
                    ModulePlacement.Rotation(module));
            }
            return root;
        }

        static float[] ResolveTurnoutToes(ModuleFacts module, ModuleFacts[] station) {
            if (module == null || !module.Diversion.HasValue) return null;
            var branchSpec = new RailTrackSpec(
                module.Id, module.Config.Text("line"), module.X, module.Y, module.Z,
                Math.Max(1, module.Width), Math.Max(1, module.Depth), module.EffectiveRotation,
                module.HasRailOffset ? module.RailOffsetX : 0.0,
                module.HasRailOffset ? module.RailOffsetY : 0.0,
                module.Diversion, module.JunctionSide);
            var trackSpecs = new List<RailTrackSpec>();
            if (station != null) {
                for (int i = 0; i < station.Length; i++) {
                    var m = station[i];
                    if (m == null || !string.Equals(m.Type, "track", StringComparison.Ordinal)) continue;
                    trackSpecs.Add(new RailTrackSpec(
                        m.Id, m.Config.Text("line"), m.X, m.Y, m.Z,
                        Math.Max(1, m.Width), Math.Max(1, m.Depth), m.EffectiveRotation,
                        m.HasRailOffset ? m.RailOffsetX : 0.0,
                        m.HasRailOffset ? m.RailOffsetY : 0.0,
                        m.Diversion, m.JunctionSide));
                }
            }
            var straight = StationRailSwitch.SwitchRails(branchSpec, trackSpecs);
            if (straight.Count == 0) return null;
            int sign = Math.Sign(module.Diversion.Across);
            var toes = new float[straight.Count];
            for (int i = 0; i < straight.Count; i++) {
                toes[i] = straight[i].JunctionSide == sign ? 0f : (float)module.Diversion.Across;
            }
            return toes;
        }

        public static GameObject BuildTunnelFixturePreview(ModuleFacts module, Transform parent, Material ghost, List<Mesh> meshes) {
            var root = TunnelFixtureRoot(module, parent);
            AddTunnelParts(root.transform, StationTunnelMeshes.Fixture(module.Config.Text("variant")),
                TrackPreviewPalette.Uniform(ghost), meshes);
            return root;
        }

        StagedStreetItem StageParkingModule(StationDocument document, StationIndex index, Shader shader, Transform parent,
            Transform worldRoot, ModuleFacts module) {
            var meshes = new List<Mesh>();
            var materials = new List<Material>();
            float lift = module.Type == "parking-gate"
                ? (index != null ? StationOutdoorSurfaceLift.ForIndex(index).LiftOf(module) : 0f)
                : 0f;
            var root = module.Type == "parking-lot"
                ? StationParkingLotView.BuildParkingLot(module, parent, shader, meshes, materials, null, document?.Modules)
                : StationParkingLotView.BuildParkingGate(module, parent, shader, meshes, materials, null, lift);
            var bands = StationModuleLevels.Of(module, StationLevelGrid.FromDocument(document));
            int band = bands.Length > 0 ? bands[0] : module.Z;
            bool hasBounds = TryDocumentBounds(root.transform, worldRoot, out var bounds);
            return new StagedStreetItem {
                Module = module,
                Built = new BuiltModule { ModuleId = module.Id, Type = module.Type, View = root, Key = "generated:" + module.Type },
                Record = new StationViewRecord {
                    Role = Role, ModuleId = module.Id, Part = module.Type, View = root,
                    Bounds = hasBounds ? bounds : BoxOf(module), HasBounds = true,
                    LevelMin = band, LevelMax = band, LevelBands = bands,
                },
                Meshes = meshes,
                Materials = materials,
            };
        }

        public static GameObject BuildParkingPreview(ModuleFacts module, Transform parent, Material ghost,
            List<Mesh> meshes, float lift = 0f) {
            return module.Type == "parking-lot"
                ? StationParkingLotView.BuildParkingLot(module, parent, null, meshes, null, ghost)
                : StationParkingLotView.BuildParkingGate(module, parent, null, meshes, null, ghost, lift);
        }

        StagedStreetItem StageTrackRunItem(
            StationDocument document, StationIndex index, TrainCatalogue trainCatalogue, Shader shader,
            Transform parent, Transform worldRoot, ModuleFacts module, ModuleFacts[] station,
            WorldState state, StreetWorldCache cache, bool recordNote = false) {
            float width = Mathf.Max(1f, module.Width);
            float depth = Mathf.Max(1f, module.Depth);
            var stock = StationRailGeometry.StockOf(document, module);
            float scale = StationRailGeometry.DefaultScale;
            // The promoted formation's own baked scale is the source's station scale; the
            // stock catalogue records it, so the running gear follows the stock drawn on it.
            if (trainCatalogue != null) {
                var line = LineOf(document, module);
                if (line != null) {
                    var formation = TrainFormations.Select(line.Stock, line.Cars, line.Power, trainCatalogue);
                    if (trainCatalogue.TryGet(formation, out var entry) && entry != null && entry.bakedScale > 0f)
                        scale = entry.bakedScale;
                }
            }
            int thirdRail = StationRailGeometry.ThirdRailSide(module, station,
                StationRailGeometry.LineDirectionOf(document, module));
            bool catenary = string.Equals(StationRailGeometry.PowerOf(document, module), "catenary",
                StringComparison.Ordinal);
            // Plan 22 §1: a bridge run draws a raised deck, edge shoulders and the barrier the
            // save names. `BuildTrackRun` used to drop the whole `cfg.bridge*` group, so Tanwei's
            // four 32 × 3 m bridge runs came out as dug trenches with nothing over them.
            var bridge = RailBridgeOptionsFor(document, index, module, station, catenary, thirdRail);
            bool roundTunnel = StationTunnelRules.IsRound(module.Config);
            StationTunnelCasing? tunnelCasing = roundTunnel ? StationTunnelRules.Casing(module, station) : null;
            RailCatenaryOptions catenaryOptions = null;
            if (catenary || roundTunnel) {
                bool tunnel = module.Config.Bool("tunnel");
                string catStyle = module.Config.Text("catenaryStyle");
                catenaryOptions = new RailCatenaryOptions {
                    Tunnel = tunnel,
                    TunnelLining = module.Config.Text("tunnelLining"),
                    TunnelCasingBottom = tunnelCasing?.Bottom ?? StationTunnelRules.Bottom,
                    Style = catStyle,
                    VehicleWidth = StockWidthOf(document, module),
                    CeilingZ = roundTunnel ? StationTunnelRules.Centre + StationTunnelRules.Radius : StationRailGeometry.TrackCeilingUndersideLocal(index, module,
                        true, tunnel, bridge != null, catStyle),
                };
            }
            bool ballasted = StationRailGeometry.IsBallasted(module.Config.Text("trackBed"));
            var turnoutToes = module.Diversion.HasValue ? ResolveTurnoutToes(module, station) : null;
            var run = RailRunGeometry.Build(width, depth, scale, thirdRail, catenary, bridge, catenaryOptions, ballasted,
                module.JunctionSide, module.Diversion, turnoutToes);
            var root = new GameObject((string.IsNullOrEmpty(module.Id) ? "track" : module.Id) + " run");
            root.transform.SetParent(parent, false);
            // `TrackModel.build` positions its group at the track record's **floor elevation**
            // (`mod.z`), not the cell top. Starting at `z + 1` put the ballast and rails one
            // metre up, at platform height.
            var trackOrigin = StationCoordinates.Point(new Vector3(module.X + .5f, module.Y + .5f, module.Z))
                + ModulePlacement.AnchorOffset(module);
            var trackRot = ModulePlacement.Rotation(module);
            root.transform.SetPositionAndRotation(trackOrigin, trackRot);
            if (recordNote) {
                trackNotes.Add(module.Id + " stock=" + stock + " scale=" + scale.ToString("0.###", CultureInfo.InvariantCulture) +
                    " power=" + (catenary ? "catenary" : "third-rail") + " " + string.Join(" ", run.Notes));
            }
            var concreteGrey = new Color32(141, 151, 153, 255);
            var sleeperConcrete = new Color32(197, 194, 186, 255);
            var thirdRailYellow = new Color32(0xf0, 0xc0, 0x00, 255);
            state.Finishes ??= StationCellRenderer.AcquireLibrary(shader);
            var defaultConcrete = state.Finishes?.For(StationFinishIds.DefaultMaterial);
            var bedMaterial = defaultConcrete ?? TrackMaterialColor(shader, state, cache, "track bed", concreteGrey, .14f, .02f);
            var ballastMaterial = ballasted ? TrackBallastMaterial(shader, state, cache) : null;
            var ballastSleeperMaterial = ballasted
                ? TrackMaterialColor(shader, state, cache, "track ballast sleeper", sleeperConcrete, .12f, .02f) : null;
            var railWebMaterial = TrackMaterialColor(shader, state, cache, "track rail web", new Color32(0x5c, 0x53, 0x4b, 255), .48f, .62f);
            var steelMaterial = TrackMaterialColor(shader, state, cache, "track rail", new Color32(0xd0, 0xd6, 0xdc, 255), .82f, .88f);
            var darkMaterial = TrackMaterial(shader, state, cache, "track hardware", StationMaterials.Dark, .45f, .4f);
            var powerMaterial = TrackMaterialColor(shader, state, cache, "track power", thirdRailYellow, .5f, .15f);
            var insulatorMaterial = TrackMaterial(shader, state, cache, "track insulator", StationMaterials.Light, .6f, .02f);
            // Bridge decks and platform beds use the station finish library (`floor.concrete` by
            // default, or `cfg.bridgeFinish` / `cfg.surfaceFinishes` when painted) so concrete
            // undersides and walls match adjacent station blocks identically.
            Material deckMaterial = null;
            if (bridge != null) {
                var bridgeFinish = module.Config.Text("bridgeFinish");
                deckMaterial = state.Finishes?.For(string.IsNullOrEmpty(bridgeFinish)
                    ? StationFinishIds.DefaultMaterial : bridgeFinish)
                    ?? TrackMaterialColor(shader, state, cache, "track deck", concreteGrey, .14f, .02f);
            }
            var panelMaterial = bridge != null
                ? TrackMaterial(shader, state, cache, "track barrier panel", StationMaterials.Light, .45f, .04f) : null;
            var copperMaterial = catenary
                ? TrackMaterialColor(shader, state, cache, "track contact wire", new Color(.68f, .42f, .24f, 1f), .45f, .65f) : null;
            var stopperMaterial = run.Stopper.TriangleCount > 0
                ? TrackMaterialColor(shader, state, cache, "track stopper", new Color(.784f, .290f, .212f, 1f), .58f, .05f) : null;
            var trackToDocWorld = Matrix4x4.TRS(trackOrigin, trackRot, Vector3.one);
            bool angledLocalUv = !StationBlockAxis.IsInteger(module.EffectiveRotation);
            var surfaceFinishes = bridge == null
                ? ParseTrackSurfaceFinishes(module.Config.Json("surfaceFinishes")) : null;
            if (surfaceFinishes != null && surfaceFinishes.Count > 0) {
                state.Finishes ??= StationCellRenderer.AcquireLibrary(shader);
            }
            var trackMeshes = new List<Mesh>(12);
            AddTrackConcretePart(root.transform, run.Bed, bedMaterial, state.Finishes, surfaceFinishes, trackToDocWorld, trackMeshes, "track-bed", angledLocalUv);
            AddTrackConcretePart(root.transform, run.Deck, deckMaterial, null, null, trackToDocWorld, trackMeshes, "track-deck", angledLocalUv);
            AddTrackPart(root.transform, run.Ballast, ballastMaterial, trackMeshes, "track-ballast");
            AddTrackPart(root.transform, run.BallastSleeper, ballastSleeperMaterial, trackMeshes, "track-ballast-sleeper");
            AddTrackPart(root.transform, run.RailWeb, railWebMaterial, trackMeshes, "track-rail-web");
            AddTrackPart(root.transform, run.Steel, steelMaterial, trackMeshes, "track-rail");
            AddTrackPart(root.transform, run.Dark, darkMaterial, trackMeshes, "track-hardware");
            AddTrackPart(root.transform, run.Power, powerMaterial, trackMeshes, "track-power");
            AddTrackPart(root.transform, run.Insulator, insulatorMaterial, trackMeshes, "track-insulator");
            AddTrackPart(root.transform, run.Panel, panelMaterial, trackMeshes, "track-barrier-panel");
            AddTrackPart(root.transform, run.Copper, copperMaterial, trackMeshes, "track-contact-wire");
            AddTrackPart(root.transform, run.Stopper, stopperMaterial, trackMeshes, "track-stopper");
            if (roundTunnel) {
                var palette = TunnelMaterials(shader, state, cache);
                var finish = module.Config.Text("tunnelFinish");
                Material casing = null;
                if (finish.Length > 0) {
                    state.Finishes ??= StationCellRenderer.AcquireLibrary(shader);
                    casing = state.Finishes?.For(finish);
                }
                casing ??= TrackMaterialColor(shader, state, cache, "tunnel casing", new Color32(136, 139, 137, 255), .12f, 0);
                AddTunnelParts(root.transform, StationTunnelMeshes.Lining(width, (int)depth, tunnelCasing),
                    palette, trackMeshes, casing, state.Finishes, surfaceFinishes, trackToDocWorld);
            }
            var grid = StationLevelGrid.FromDocument(document);
            var bands = StationModuleLevels.Of(module, grid);
            int levelMin = bands.Length > 0 ? bands[0] : module.Z;
            int levelMax = bands.Length > 0 ? bands[bands.Length - 1] : levelMin;
            bool hasBounds = TryDocumentBounds(root.transform, worldRoot, out var bounds);
            return new StagedStreetItem {
                Module = module,
                Built = new BuiltModule { ModuleId = module.Id, Type = module.Type, View = root, Key = "generated:track" },
                Record = new StationViewRecord {
                    Role = Role, ModuleId = module.Id, Part = "track-run", View = root,
                    Bounds = hasBounds ? bounds : BoxOf(module), HasBounds = true,
                    LevelMin = levelMin, LevelMax = levelMax, LevelBands = bands,
                },
                Meshes = trackMeshes,
                IsCatenary = catenary,
            };
        }

        /// <summary>Per-part materials for realistic 3D track previews (matching committed track bins).</summary>
        public struct TrackPreviewPalette {
            public Material Bed;
            public Material Deck;
            public Material Ballast;
            public Material BallastSleeper;
            public Material RailWeb;
            public Material Steel;
            public Material Dark;
            public Material Power;
            public Material Insulator;
            public Material Panel;
            public Material Copper;
            public Material Stopper;
            public Material TunnelConcrete;
            public Material TunnelLamp;

            public static TrackPreviewPalette Uniform(Material material) => new TrackPreviewPalette {
                Bed = material, Deck = material, Ballast = material, BallastSleeper = material,
                RailWeb = material, Steel = material, Dark = material,
                Power = material, Insulator = material, Panel = material, Copper = material, Stopper = material,
                TunnelConcrete = material, TunnelLamp = material,
            };
        }

        /// <summary>
        /// Build a translucent placement/bridge/tunnel preview for a track run using the exact
        /// same <see cref="RailRunGeometry"/> builder the live street renderer commits.
        /// </summary>
        public static bool TryBuildTrackPreview(
            StationDocument document, StationIndex index, TrainCatalogue trainCatalogue,
            ModuleFacts module, Transform parent, Material ghostMaterial,
            out GameObject root, out List<Mesh> meshes, bool aboveFloorOnly = false) {
            if (ghostMaterial == null) { root = null; meshes = null; return false; }
            return TryBuildTrackPreview(document, index, trainCatalogue, module, parent,
                TrackPreviewPalette.Uniform(ghostMaterial), out root, out meshes, out _, aboveFloorOnly);
        }

        /// <summary>
        /// Build a placement/bridge/tunnel track preview using per-part materials (e.g. realistic
        /// lit concrete/steel/red-stopper materials for excavated open-track previews).
        /// </summary>
        public static bool TryBuildTrackPreview(
            StationDocument document, StationIndex index, TrainCatalogue trainCatalogue,
            ModuleFacts module, Transform parent, TrackPreviewPalette palette,
            out GameObject root, out List<Mesh> meshes, out float bedTop, bool aboveFloorOnly = false) {
            root = null;
            meshes = null;
            bedTop = StationRailGeometry.BedTop(StationRailGeometry.DefaultScale);
            if (module == null || parent == null) return false;
            bool catenary = string.Equals(StationRailGeometry.PowerOf(document, module), "catenary",
                StringComparison.Ordinal);
            if (aboveFloorOnly && !catenary) return false;
            float width = Mathf.Max(1f, module.Width);
            float depth = Mathf.Max(1f, module.Depth);
            float scale = StationRailGeometry.DefaultScale;
            if (trainCatalogue != null && document != null) {
                var line = LineOf(document, module);
                if (line != null) {
                    var formation = TrainFormations.Select(line.Stock, line.Cars, line.Power, trainCatalogue);
                    if (trainCatalogue.TryGet(formation, out var entry) && entry != null && entry.bakedScale > 0f)
                        scale = entry.bakedScale;
                }
            }
            ModuleFacts[] stationFacts;
            if (document != null && document.Modules != null) {
                stationFacts = new ModuleFacts[document.Modules.Count];
                for (int i = 0; i < stationFacts.Length; i++) stationFacts[i] = document.Modules[i]?.Facts;
            } else {
                stationFacts = Array.Empty<ModuleFacts>();
            }
            int thirdRail = StationRailGeometry.ThirdRailSide(module, stationFacts,
                StationRailGeometry.LineDirectionOf(document, module));
            var bridge = aboveFloorOnly ? null : RailBridgeOptionsFor(document, index, module, stationFacts, catenary, thirdRail);
            bool roundTunnel = StationTunnelRules.IsRound(module.Config);
            StationTunnelCasing? tunnelCasing = roundTunnel ? StationTunnelRules.Casing(module, stationFacts) : null;
            RailCatenaryOptions catenaryOptions = null;
            if (catenary || roundTunnel) {
                bool tunnel = module.Config.Bool("tunnel");
                string catStyle = module.Config.Text("catenaryStyle");
                catenaryOptions = new RailCatenaryOptions {
                    Tunnel = tunnel,
                    TunnelLining = module.Config.Text("tunnelLining"),
                    TunnelCasingBottom = tunnelCasing?.Bottom ?? StationTunnelRules.Bottom,
                    Style = catStyle,
                    VehicleWidth = StockWidthOf(document, module),
                    CeilingZ = roundTunnel ? StationTunnelRules.Centre + StationTunnelRules.Radius : StationRailGeometry.TrackCeilingUndersideLocal(index, module,
                        true, tunnel, bridge != null, catStyle),
                    AboveFloorOnly = aboveFloorOnly,
                };
            }
            bool ballasted = StationRailGeometry.IsBallasted(module.Config.Text("trackBed"));
            var turnoutToes = module.Diversion.HasValue ? ResolveTurnoutToes(module, stationFacts) : null;
            var run = RailRunGeometry.Build(width, depth, scale, thirdRail, catenary, bridge, catenaryOptions, ballasted,
                module.JunctionSide, module.Diversion, turnoutToes);
            bedTop = run.BedTop;
            root = new GameObject("ghost " + (string.IsNullOrEmpty(module.Id) ? "track" : module.Id) + " track");
            root.transform.SetParent(parent, false);
            root.transform.SetPositionAndRotation(
                StationCoordinates.Point(new Vector3(module.X + .5f, module.Y + .5f, module.Z)) + ModulePlacement.AnchorOffset(module),
                ModulePlacement.Rotation(module));
            meshes = new List<Mesh>(12);
            if (palette.Bed != null) AddTrackPart(root.transform, run.Bed, palette.Bed, meshes, "track-bed");
            if (palette.Deck != null) AddTrackPart(root.transform, run.Deck, palette.Deck, meshes, "track-deck");
            if (palette.Ballast != null) AddTrackPart(root.transform, run.Ballast, palette.Ballast, meshes, "track-ballast");
            if (palette.BallastSleeper != null) AddTrackPart(root.transform, run.BallastSleeper, palette.BallastSleeper, meshes, "track-ballast-sleeper");
            if (palette.RailWeb != null) AddTrackPart(root.transform, run.RailWeb, palette.RailWeb, meshes, "track-rail-web");
            if (palette.Steel != null) AddTrackPart(root.transform, run.Steel, palette.Steel, meshes, "track-rail");
            if (palette.Dark != null) AddTrackPart(root.transform, run.Dark, palette.Dark, meshes, "track-hardware");
            if (palette.Power != null) AddTrackPart(root.transform, run.Power, palette.Power, meshes, "track-power");
            if (palette.Insulator != null) AddTrackPart(root.transform, run.Insulator, palette.Insulator, meshes, "track-insulator");
            if (palette.Panel != null) AddTrackPart(root.transform, run.Panel, palette.Panel, meshes, "track-barrier-panel");
            if (palette.Copper != null) AddTrackPart(root.transform, run.Copper, palette.Copper, meshes, "track-contact-wire");
            if (palette.Stopper != null) AddTrackPart(root.transform, run.Stopper, palette.Stopper, meshes, "track-stopper");
            if (roundTunnel && !aboveFloorOnly) AddTunnelParts(root.transform,
                StationTunnelMeshes.Lining(width, (int)depth, tunnelCasing), palette, meshes);
            foreach (var r in root.GetComponentsInChildren<Renderer>(true)) {
                if (r == null) continue;
                r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                r.receiveShadows = false;
            }
            return meshes.Count > 0;
        }

        /// <summary>Per-track composition notes (`trackNotes`), one per saved track run.</summary>
        public List<string> TrackNotes => trackNotes;
        readonly List<string> trackNotes = new List<string>();

        Material ExitElevatorStainlessMaterial(Shader worldShader, WorldState state, StreetWorldCache cache) {
            const string matKey = "exit elevator steel|stainless-satin";
            if (cache != null && cache.SharedTrackMaterials.TryGetValue(matKey, out var cached) && cached) return cached;
            var material = StationCommonMaterials.CreateStainless(
                worldShader, "exit elevator steel", StationStainlessPreset.SatinSheet)
                ?? TrackMaterial(worldShader, state, cache, "exit elevator steel", StationMaterials.Steel, .65f, .46f);
            if (material != null && !state.Materials.Contains(material)) state.Materials.Add(material);
            if (cache != null && material != null) cache.SharedTrackMaterials[matKey] = material;
            return material;
        }

        Material TrackMaterial(Shader worldShader, WorldState state, StreetWorldCache cache, string name, int colour,
            float smoothness, float metallic) =>
            TrackMaterialColor(worldShader, state, cache, name, StationMaterials.Colours[colour], smoothness, metallic);

        Material TrackMaterialColor(Shader worldShader, WorldState state, StreetWorldCache cache, string name, Color value,
            float smoothness, float metallic) {
            string matKey = name + "|" +
                value.r.ToString("0.###", CultureInfo.InvariantCulture) + "," +
                value.g.ToString("0.###", CultureInfo.InvariantCulture) + "," +
                value.b.ToString("0.###", CultureInfo.InvariantCulture) + "|" +
                smoothness.ToString("0.###", CultureInfo.InvariantCulture) + "|" +
                metallic.ToString("0.###", CultureInfo.InvariantCulture);
            if (cache != null && cache.SharedTrackMaterials.TryGetValue(matKey, out var cached) && cached) return cached;
            var shader = StationFinishLibrary.FindShader() ?? worldShader;
            var material = new Material(shader) { name = name };
            if (material.HasProperty("_BaseColor")) material.SetColor("_BaseColor", value);
            else material.color = value;
            if (material.HasProperty("_Smoothness")) material.SetFloat("_Smoothness", smoothness);
            if (material.HasProperty("_Metallic")) material.SetFloat("_Metallic", metallic);
            if (material.HasProperty("_VertexColorWeight")) material.SetFloat("_VertexColorWeight", 0f);
            if (name == "track rail" && material.HasProperty("_FixtureReflection"))
                material.SetVector("_FixtureReflection", new Vector4(.95f, .24f, 4f, 0f));
            material.EnableKeyword("_ENVIRONMENTREFLECTIONS_OFF");
            state.Materials.Add(material);
            if (cache != null) cache.SharedTrackMaterials[matKey] = material;
            return material;
        }

        Material TrackBallastMaterial(Shader worldShader, WorldState state, StreetWorldCache cache) {
            const string matKey = "track ballast|procedural-gravel";
            if (cache != null && cache.SharedTrackMaterials.TryGetValue(matKey, out var cached) && cached) return cached;
            var shader = StationFinishLibrary.FindShader() ?? worldShader;
            var material = new Material(shader) { name = "track ballast" };
            var tex = cache != null ? cache.BallastTexture : null;
            if (tex == null) {
                tex = BuildBallastTexture();
                if (cache != null) cache.BallastTexture = tex;
            }
            if (material.HasProperty("_BaseColor")) material.SetColor("_BaseColor", Color.white);
            else material.color = Color.white;
            if (material.HasProperty("_BaseMap")) {
                material.SetTexture("_BaseMap", tex);
                material.SetTextureScale("_BaseMap", new Vector2(1.35f, 1.35f));
            } else {
                material.mainTexture = tex;
                material.mainTextureScale = new Vector2(1.35f, 1.35f);
            }
            if (material.HasProperty("_Smoothness")) material.SetFloat("_Smoothness", .04f);
            if (material.HasProperty("_Metallic")) material.SetFloat("_Metallic", .02f);
            if (material.HasProperty("_VertexColorWeight")) material.SetFloat("_VertexColorWeight", 0f);
            material.EnableKeyword("_ENVIRONMENTREFLECTIONS_OFF");
            state.Materials.Add(material);
            if (cache != null) cache.SharedTrackMaterials[matKey] = material;
            return material;
        }

        /// <summary>
        /// Deterministic seamless 256×256 crushed-granite/basalt railway ballast texture
        /// (Voronoi stone facets + dark crevices + crystal grit), matching `PieceBuilder.ts`.
        /// </summary>
        static Texture2D BuildBallastTexture() {
            const int size = 256;
            const int cells = 22;
            var ptsX = new float[cells * cells];
            var ptsY = new float[cells * cells];
            var toneIdx = new int[cells * cells];
            uint seed = 0x5b411a57u;
            float Next() {
                seed += 0x6d2b79f5u;
                uint t = seed;
                t = (t ^ (t >> 15)) * (t | 1u);
                t ^= t + (t ^ (t >> 7)) * (t | 61u);
                return ((t ^ (t >> 14)) & 0xffffffffu) / 4294967296f;
            }
            var tones = new Color32[] {
                new Color32(74, 76, 80, 255),
                new Color32(94, 96, 100, 255),
                new Color32(114, 115, 118, 255),
                new Color32(132, 130, 127, 255),
                new Color32(148, 145, 139, 255),
                new Color32(104, 100, 96, 255),
                new Color32(64, 66, 71, 255),
                new Color32(158, 157, 153, 255),
            };
            for (int cy = 0; cy < cells; cy++) {
                for (int cx = 0; cx < cells; cx++) {
                    int idx = cy * cells + cx;
                    ptsX[idx] = cx + .15f + Next() * .7f;
                    ptsY[idx] = cy + .15f + Next() * .7f;
                    toneIdx[idx] = Mathf.Clamp((int)(Next() * tones.Length), 0, tones.Length - 1);
                }
            }
            var pixels = new Color32[size * size];
            float scale = cells / (float)size;
            for (int py = 0; py < size; py++) {
                float fy = py * scale;
                int baseCy = (int)fy;
                for (int px = 0; px < size; px++) {
                    float fx = px * scale;
                    int baseCx = (int)fx;
                    float d1 = 99f, d2 = 99f;
                    int bestIdx = 0;
                    float bestDx = 0f, bestDy = 0f;
                    for (int oy = -1; oy <= 1; oy++) {
                        int ncy = (baseCy + oy + cells) % cells;
                        float wrapY = baseCy + oy < 0 ? -cells : (baseCy + oy >= cells ? cells : 0f);
                        for (int ox = -1; ox <= 1; ox++) {
                            int ncx = (baseCx + ox + cells) % cells;
                            float wrapX = baseCx + ox < 0 ? -cells : (baseCx + ox >= cells ? cells : 0f);
                            int cIdx = ncy * cells + ncx;
                            float dx = (ptsX[cIdx] + wrapX) - fx;
                            float dy = (ptsY[cIdx] + wrapY) - fy;
                            // Mild anisotropic angular metric for crushed rock silhouettes.
                            float dist = Mathf.Sqrt(dx * dx + dy * dy);
                            if (dist < d1) {
                                d2 = d1; d1 = dist; bestIdx = cIdx; bestDx = dx; bestDy = dy;
                            } else if (dist < d2) {
                                d2 = dist;
                            }
                        }
                    }
                    float edge = Mathf.Clamp01((d2 - d1) * 5.5f);
                    // Directional facet highlight so crushed stone faces read in 3D.
                    float facet = Mathf.Clamp((bestDx + bestDy) * 0.45f, -0.18f, 0.22f);
                    uint h = (uint)((px * 374761393) ^ (py * 668265263));
                    h = (h ^ (h >> 13)) * 1274126177u;
                    float grit = (((h ^ (h >> 16)) & 255u) / 255f - .5f) * 18f;
                    var t = tones[toneIdx[bestIdx]];
                    float shade = (.46f + .54f * edge) * (1f + facet);
                    byte r = (byte)Mathf.Clamp(Mathf.RoundToInt(t.r * shade + grit), 24, 230);
                    byte g = (byte)Mathf.Clamp(Mathf.RoundToInt(t.g * shade + grit), 24, 230);
                    byte b = (byte)Mathf.Clamp(Mathf.RoundToInt(t.b * shade + grit), 24, 230);
                    pixels[py * size + px] = new Color32(r, g, b, 255);
                }
            }
            var tex = new Texture2D(size, size, TextureFormat.RGBA32, mipChain: true, linear: false) {
                name = "track-ballast-gravel",
                wrapMode = TextureWrapMode.Repeat,
                filterMode = FilterMode.Bilinear,
                anisoLevel = 4,
            };
            tex.SetPixels32(pixels);
            tex.Apply(updateMipmaps: true, makeNoLongerReadable: true);
            return tex;
        }

        TrackPreviewPalette TunnelMaterials(Shader shader, WorldState state, StreetWorldCache cache) {
            var concrete = TrackMaterialColor(shader, state, cache, "tunnel concrete", Color.white, .12f, 0);
            if (concrete.HasProperty("_VertexColorWeight")) concrete.SetFloat("_VertexColorWeight", 1);
            var lamp = StationBulbMaterials.TunnelLamp ??
                TrackMaterialColor(shader, state, cache, "tunnel light", new Color(1, .92f, .78f), .25f, 0);
            return new TrackPreviewPalette {
                TunnelConcrete = concrete, TunnelLamp = lamp,
                Bed = TrackMaterialColor(shader, state, cache, "tunnel walkway", new Color32(139, 136, 125, 255), .08f, 0),
                Steel = TrackMaterialColor(shader, state, cache, "tunnel galvanised steel", new Color32(145, 150, 150, 255), .30f, .12f),
                Dark = TrackMaterialColor(shader, state, cache, "tunnel cable jacket", new Color32(48, 52, 53, 255), .29f, .03f),
                Copper = TrackMaterialColor(shader, state, cache, "tunnel brown cable", new Color32(111, 65, 47, 255), .30f, 0),
                Power = TrackMaterialColor(shader, state, cache, "tunnel warning plate", new Color32(218, 169, 55, 255), .18f, 0),
            };
        }

        static void AddTunnelParts(Transform root, StationTunnelMeshes parts, TrackPreviewPalette palette, List<Mesh> ownedMeshes,
            Material casing = null, StationFinishLibrary finishes = null, Dictionary<string, string> surfaceFinishes = null,
            Matrix4x4? trackToDocWorld = null) {
            // The casing and lining are the bore's walls: they sit under a StationWallPart so
            // the view registry hides/fades them with 隐藏墙壁 while the rails stay drawn.
            // The upper half sits under a separate StationWallPart with TunnelTop = true so
            // 隐藏天花板 / 隐藏屋顶 hide the top half while keeping the lower cradle visible.
            var wallObj = new GameObject("tunnel-walls");
            StationWallPart.Attach(wallObj, wall: true, tunnelTop: false);
            var wallHolder = wallObj.transform;
            wallHolder.SetParent(root, false);
            if (trackToDocWorld.HasValue) {
                AddTrackConcretePart(wallHolder, parts.Casing, casing ?? palette.TunnelConcrete, finishes, surfaceFinishes,
                    trackToDocWorld.Value, ownedMeshes, StationTunnelMeshes.CasingPart);
            } else {
                AddTrackPart(wallHolder, parts.Casing, casing ?? palette.TunnelConcrete, ownedMeshes, StationTunnelMeshes.CasingPart);
            }
            AddTrackPart(wallHolder, parts.Concrete, palette.TunnelConcrete, ownedMeshes, "tunnel-concrete-lining", parts.LiningColours);

            if (parts.CasingTop.VertexCount > 0 || parts.ConcreteTop.VertexCount > 0) {
                var topWallObj = new GameObject("tunnel-top-walls");
                StationWallPart.Attach(topWallObj, wall: true, tunnelTop: true);
                var topWallHolder = topWallObj.transform;
                topWallHolder.SetParent(root, false);
                if (trackToDocWorld.HasValue) {
                    AddTrackConcretePart(topWallHolder, parts.CasingTop, casing ?? palette.TunnelConcrete, finishes, surfaceFinishes,
                        trackToDocWorld.Value, ownedMeshes, StationTunnelMeshes.CasingTopPart);
                } else {
                    AddTrackPart(topWallHolder, parts.CasingTop, casing ?? palette.TunnelConcrete, ownedMeshes, StationTunnelMeshes.CasingTopPart);
                }
                AddTrackPart(topWallHolder, parts.ConcreteTop, palette.TunnelConcrete, ownedMeshes, "tunnel-concrete-lining-top", parts.LiningColoursTop);
            }

            if (parts.TopSteel.VertexCount > 0 || parts.TopDark.VertexCount > 0 || parts.TopCopper.VertexCount > 0 ||
                parts.TopWarning.VertexCount > 0 || parts.TopLamp.VertexCount > 0) {
                var topFixtureObj = new GameObject("tunnel-top-fixtures");
                StationWallPart.Attach(topFixtureObj, wall: false, tunnelTop: true);
                var topFixtureHolder = topFixtureObj.transform;
                topFixtureHolder.SetParent(root, false);
                AddTrackPart(topFixtureHolder, parts.TopSteel, palette.Steel, ownedMeshes, "tunnel-fixture-steel-top");
                AddTrackPart(topFixtureHolder, parts.TopDark, palette.Dark, ownedMeshes, "tunnel-cables-and-drainage-top");
                AddTrackPart(topFixtureHolder, parts.TopCopper, palette.Copper, ownedMeshes, "tunnel-copper-cables-top");
                AddTrackPart(topFixtureHolder, parts.TopWarning, palette.Power, ownedMeshes, "tunnel-junction-warning");
                AddTrackPart(topFixtureHolder, parts.TopLamp, palette.TunnelLamp, ownedMeshes, "tunnel-light-diffuser");
            }

            AddTrackPart(root, parts.Walkway, palette.Bed, ownedMeshes, "tunnel-service-walkway");
            AddTrackPart(root, parts.Steel, palette.Steel, ownedMeshes, "tunnel-fixture-steel");
            AddTrackPart(root, parts.Dark, palette.Dark, ownedMeshes, "tunnel-cables-and-drainage");
            AddTrackPart(root, parts.Copper, palette.Copper, ownedMeshes, "tunnel-copper-cables");
            AddTrackPart(root, parts.Warning, palette.Power, ownedMeshes, "tunnel-junction-warning");
            AddTrackPart(root, parts.Lamp, palette.TunnelLamp, ownedMeshes, "tunnel-light-diffuser");
        }

        static Dictionary<string, string> ParseTrackSurfaceFinishes(string json) {
            if (string.IsNullOrEmpty(json) || json.Length < 4 || json[0] != '{') return null;
            Dictionary<string, string> result = null;
            int i = 1;
            int len = json.Length;
            while (i < len) {
                while (i < len && (json[i] == ' ' || json[i] == '\t' || json[i] == '\r' || json[i] == '\n' || json[i] == ',')) i++;
                if (i >= len || json[i] != '"') break;
                int kStart = ++i;
                while (i < len && json[i] != '"') i++;
                if (i >= len) break;
                string key = json.Substring(kStart, i - kStart);
                i++;
                while (i < len && (json[i] == ' ' || json[i] == ':')) i++;
                if (i >= len || json[i] != '"') break;
                int vStart = ++i;
                while (i < len && json[i] != '"') i++;
                if (i >= len) break;
                string value = json.Substring(vStart, i - vStart);
                i++;
                if (key.Length > 0 && value.Length > 0) {
                    result ??= new Dictionary<string, string>(StringComparer.Ordinal);
                    result[key] = value;
                }
            }
            return result;
        }

        static string TrackFaceKeyFromDocNormal(Vector3 docN) {
            float ax = Mathf.Abs(docN.x);
            float ay = Mathf.Abs(docN.y);
            float az = Mathf.Abs(docN.z);
            if (az >= ax && az >= ay) return docN.z >= 0f ? "top" : "bottom";
            if (ax >= ay) return docN.x >= 0f ? "e" : "w";
            return docN.y >= 0f ? "n" : "s";
        }

        static void AddTrackConcretePart(Transform root, RailMeshBin bin, Material defaultMaterial,
            StationFinishLibrary finishes, Dictionary<string, string> surfaceFinishes,
            Matrix4x4 trackToDocWorld, List<Mesh> ownedMeshes, string name, bool angledLocalUv = false) {
            if (bin.VertexCount == 0 || defaultMaterial == null) return;
            var mesh = bin.ToMesh(name);
            RailMeshBin.ApplyConcreteFinishAttributes(mesh, trackToDocWorld, angledLocalUv: angledLocalUv);
            Material[] multiMaterials = null;
            if (finishes != null && surfaceFinishes != null && surfaceFinishes.Count > 0) {
                var tris = mesh.triangles;
                var normals = mesh.normals;
                var byMaterial = new Dictionary<Material, List<int>>();
                var matOrder = new List<Material>();
                for (int t = 0; t + 2 < tris.Length; t += 3) {
                    int i0 = tris[t], i1 = tris[t + 1], i2 = tris[t + 2];
                    var worldN = trackToDocWorld.MultiplyVector(normals[i0]);
                    var docN = new Vector3(worldN.x, worldN.z, worldN.y);
                    var faceKey = TrackFaceKeyFromDocNormal(docN);
                    var mat = surfaceFinishes.TryGetValue(faceKey, out var finishId)
                        ? (finishes.For(finishId) ?? defaultMaterial) : defaultMaterial;
                    if (!byMaterial.TryGetValue(mat, out var list)) {
                        list = new List<int>();
                        byMaterial[mat] = list;
                        matOrder.Add(mat);
                    }
                    list.Add(i0);
                    list.Add(i1);
                    list.Add(i2);
                }
                if (matOrder.Count > 1) {
                    mesh.subMeshCount = matOrder.Count;
                    for (int s = 0; s < matOrder.Count; s++) {
                        mesh.SetTriangles(byMaterial[matOrder[s]], s);
                    }
                    multiMaterials = matOrder.ToArray();
                } else if (matOrder.Count == 1) {
                    defaultMaterial = matOrder[0];
                }
            }
            var part = new GameObject(name, typeof(MeshFilter), typeof(MeshRenderer));
            part.transform.SetParent(root, false);
            part.GetComponent<MeshFilter>().sharedMesh = mesh;
            var renderer = part.GetComponent<MeshRenderer>();
            if (multiMaterials != null) renderer.sharedMaterials = multiMaterials;
            else renderer.sharedMaterial = defaultMaterial;
            renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            ownedMeshes.Add(mesh);
        }

        static void AddTrackPart(Transform root, RailMeshBin bin, Material material, List<Mesh> ownedMeshes, string name,
            List<Color> colours = null) {
            if (bin.VertexCount == 0 || material == null) return;
            var mesh = bin.ToMesh(name);
            if (colours != null) mesh.SetColors(colours);
            var part = new GameObject(name, typeof(MeshFilter), typeof(MeshRenderer));
            part.transform.SetParent(root, false);
            part.GetComponent<MeshFilter>().sharedMesh = mesh;
            var renderer = part.GetComponent<MeshRenderer>();
            renderer.sharedMaterial = material;
            renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            ownedMeshes.Add(mesh);
        }

        static StationLineRecord LineOf(StationDocument document, ModuleFacts module) {
            if (document == null || module == null) return null;
            var lineId = module.Config.Text("line");
            for (int i = 0; i < document.Lines.Count; i++) {
                var line = document.Lines[i];
                if (line != null && string.Equals(line.Id, lineId, StringComparison.Ordinal)) return line;
            }
            return null;
        }
    }

    /// <summary>
    /// Concourse equipment: `light` (139), `cctv` (35), `desk` (21), `extinguisher` (18),
    /// `bin` (17), `bench` (14), `shelf` (10), `electrical-cabinet` (8), `tvm` (5), `sink`
    /// (3), `vending` (2), `checkout` (2), `booth` (2), `glass` (2) and `ac-unit` (1). Each
    /// is a catalogue prefab instanced at its authored cell, run centre and rotation.
    /// </summary>
    public sealed class StationEquipmentModuleRenderer : StationModuleGroupRenderer {
        public static StationEquipmentModuleRenderer Active { get; private set; }
        protected override string Group => StationModuleClaims.Equipment;
        public override string Role => StationModuleClaims.Equipment;

        /// <summary>
        /// Repaint all placed TVM touchscreens and top marquees across active worlds when
        /// the user toggles UI language (<c>exit.locale</c>).
        /// </summary>
        public void RefreshTvmLocale(string locale) {
            Purge();
            for (int i = 0; i < states.Count; i++) {
                var state = states[i];
                if (state == null || state.World == null || state.World.IsDisposed) continue;
                Action<Renderer> recapture = state.World.RecaptureArtwork;
                for (int m = 0; m < state.Modules.Count; m++) {
                    var built = state.Modules[m];
                    if (built == null || built.View == null) continue;
                    if (!string.Equals(built.Type, "tvm", StringComparison.Ordinal) ||
                        !string.Equals(built.Key, "tvm", StringComparison.Ordinal)) {
                        continue;
                    }
                    StationTvmStyle.ApplyScreenAndMarquee(
                        built.View, state.TvmCity, locale,
                        state.TvmMaterials, state.TvmMarquees, state.Materials, state.Textures,
                        recapture);
                }
            }
        }

        const int EquipChunkSize = 64;
        const int EquipBatchThreshold = 3;

        static int EquipChunkCoord(int value) => value >= 0 ? value / EquipChunkSize : (value - (EquipChunkSize - 1)) / EquipChunkSize;

        readonly struct EquipChunkKey : IEquatable<EquipChunkKey> {
            public readonly int Band, ChunkX, ChunkY;
            public readonly string ViewKey;
            public readonly bool GradeOwned;

            public EquipChunkKey(int band, int chunkX, int chunkY, string viewKey, bool gradeOwned) {
                Band = band; ChunkX = chunkX; ChunkY = chunkY; ViewKey = viewKey ?? ""; GradeOwned = gradeOwned;
            }

            public bool Equals(EquipChunkKey other) =>
                Band == other.Band && ChunkX == other.ChunkX && ChunkY == other.ChunkY &&
                GradeOwned == other.GradeOwned &&
                string.Equals(ViewKey, other.ViewKey, StringComparison.Ordinal);

            public override bool Equals(object obj) => obj is EquipChunkKey other && Equals(other);

            public override int GetHashCode() {
                unchecked {
                    int h = Band;
                    h = (h * 397) ^ ChunkX;
                    h = (h * 397) ^ ChunkY;
                    h = (h * 397) ^ StringComparer.Ordinal.GetHashCode(ViewKey);
                    h = (h * 397) ^ (GradeOwned ? 1 : 0);
                    return h;
                }
            }

            public string Label() => "equip " + Band + " " + ChunkX + "," + ChunkY + " " + ViewKey + (GradeOwned ? " grade" : "");
        }

        sealed class EquipmentBatchCache {
            public StationWorldView World;
            public StationPrefabTemplateCache Templates = new StationPrefabTemplateCache();
            public StationInstancedSurfaceDrawer Drawer;
            public readonly Dictionary<EquipChunkKey, StationInstancedPrefabChunk> Chunks =
                new Dictionary<EquipChunkKey, StationInstancedPrefabChunk>();
            public readonly Dictionary<EquipChunkKey, (StationPrefabMeshTemplate Template, Dictionary<string, StationStaticPrefabItem> Items)> ChunkItems =
                new Dictionary<EquipChunkKey, (StationPrefabMeshTemplate, Dictionary<string, StationStaticPrefabItem>)>();
            public readonly Dictionary<string, EquipChunkKey> ModuleToChunk =
                new Dictionary<string, EquipChunkKey>(StringComparer.Ordinal);
            public readonly Dictionary<long, List<string>> BatchedCeilingByColumn =
                new Dictionary<long, List<string>>();
            public readonly Dictionary<string, long> BatchedCeilingColById =
                new Dictionary<string, long>(StringComparer.Ordinal);
            public readonly HashSet<(int Band, string ViewKey, bool GradeOwned)> BatchedGroups =
                new HashSet<(int Band, string ViewKey, bool GradeOwned)>();
            public readonly HashSet<string> BatchedTypes = new HashSet<string>(StringComparer.Ordinal);
            public readonly Dictionary<string, List<Mesh>> ProceduralMeshesById =
                new Dictionary<string, List<Mesh>>(StringComparer.Ordinal);

            public void Dispose() {
                foreach (var chunk in Chunks.Values) {
                    if (chunk == null) continue;
                    for (int i = 0; i < chunk.ProxyMeshes.Count; i++) {
                        var mesh = chunk.ProxyMeshes[i];
                        if (mesh == null) continue;
                        Destroy(mesh);
                    }
                    chunk.ProxyMeshes.Clear();
                }
                Chunks.Clear();
                ChunkItems.Clear();
                ModuleToChunk.Clear();
                BatchedCeilingByColumn.Clear();
                BatchedCeilingColById.Clear();
                BatchedGroups.Clear();
                BatchedTypes.Clear();
                ProceduralMeshesById.Clear();
                Templates?.Dispose();
                Templates = null;
            }
        }

        sealed class StagedProceduralItem {
            public BuiltModule Built;
            public StationViewRecord Record;
            public List<Mesh> Meshes;
        }

        sealed class StagedEquipmentDelta : IStationLocalRendererStage {
            readonly WorldState state;
            readonly EquipmentBatchCache cache;
            readonly IStationLocalRendererStage individualStage;
            readonly List<EquipChunkKey> dirtyChunks;
            readonly Dictionary<EquipChunkKey, StationInstancedPrefabChunk> stagedChunks;
            readonly Dictionary<EquipChunkKey, (StationPrefabMeshTemplate Template, Dictionary<string, StationStaticPrefabItem> Items)> stagedChunkItems;
            readonly List<(string Id, long Col)> newCeilingLinks;
            readonly HashSet<string> removedOrMovedIds;
            readonly HashSet<string> retiredUnbatchedForBatchIds;
            readonly HashSet<string> proceduralRetiredIds;
            readonly List<StagedProceduralItem> stagedProcedural;
            bool committed;

            public StagedEquipmentDelta(
                WorldState state,
                EquipmentBatchCache cache,
                IStationLocalRendererStage individualStage,
                List<EquipChunkKey> dirtyChunks,
                Dictionary<EquipChunkKey, StationInstancedPrefabChunk> stagedChunks,
                Dictionary<EquipChunkKey, (StationPrefabMeshTemplate Template, Dictionary<string, StationStaticPrefabItem> Items)> stagedChunkItems,
                List<(string Id, long Col)> newCeilingLinks,
                HashSet<string> removedOrMovedIds,
                HashSet<string> retiredUnbatchedForBatchIds,
                HashSet<string> proceduralRetiredIds,
                List<StagedProceduralItem> stagedProcedural) {
                this.state = state;
                this.cache = cache;
                this.individualStage = individualStage;
                this.dirtyChunks = dirtyChunks;
                this.stagedChunks = stagedChunks;
                this.stagedChunkItems = stagedChunkItems;
                this.newCeilingLinks = newCeilingLinks;
                this.removedOrMovedIds = removedOrMovedIds;
                this.retiredUnbatchedForBatchIds = retiredUnbatchedForBatchIds;
                this.proceduralRetiredIds = proceduralRetiredIds;
                this.stagedProcedural = stagedProcedural;
            }

            public void Commit(StationWorldView world, StationLocalViewCommit commit) {
                committed = true;
                individualStage?.Commit(world, commit);

                if (retiredUnbatchedForBatchIds != null && retiredUnbatchedForBatchIds.Count > 0) {
                    world.RetireRecordsWhere(rec => rec.Role == StationModuleClaims.Equipment && retiredUnbatchedForBatchIds.Contains(rec.ModuleId),
                        commit, retireViewObjects: true);
                    state.Modules.RemoveAll(m => retiredUnbatchedForBatchIds.Contains(m.ModuleId));
                    foreach (var id in retiredUnbatchedForBatchIds) state.ById.Remove(id);
                    foreach (var pair in state.CeilingByColumn) {
                        pair.Value.RemoveAll(m => retiredUnbatchedForBatchIds.Contains(m.ModuleId));
                    }
                }

                if (proceduralRetiredIds != null && proceduralRetiredIds.Count > 0) {
                    foreach (var id in proceduralRetiredIds) {
                        if (state.ById.TryGetValue(id, out var oldBuilt) && oldBuilt?.View != null &&
                            oldBuilt.View.TryGetComponent<AssemblyOwner>(out var oldOwner)) {
                            oldOwner.DetachMeshes(commit.RetiredMeshes);
                        }
                    }
                    world.RetireRecordsWhere(rec => rec.Role == StationModuleClaims.Equipment && proceduralRetiredIds.Contains(rec.ModuleId),
                        commit, retireViewObjects: true);
                    state.Modules.RemoveAll(m => proceduralRetiredIds.Contains(m.ModuleId));
                    foreach (var id in proceduralRetiredIds) {
                        state.ById.Remove(id);
                        if (cache.ProceduralMeshesById.TryGetValue(id, out var oldMeshes)) {
                            cache.ProceduralMeshesById.Remove(id);
                            for (int i = 0; i < oldMeshes.Count; i++) {
                                var m = oldMeshes[i];
                                if (m == null) continue;
                                state.Meshes.Remove(m);
                                commit.RetiredMeshes.Add(m);
                            }
                        }
                    }
                }

                if (stagedProcedural != null && stagedProcedural.Count > 0) {
                    var roleRoot = world.RoleRoot(StationModuleClaims.Equipment);
                    for (int i = 0; i < stagedProcedural.Count; i++) {
                        var item = stagedProcedural[i];
                        item.Built.View.transform.SetParent(roleRoot, false);
                        state.Modules.Add(item.Built);
                        if (!string.IsNullOrEmpty(item.Built.ModuleId)) state.ById[item.Built.ModuleId] = item.Built;
                        if (item.Meshes != null && item.Meshes.Count > 0) {
                            state.Meshes.AddRange(item.Meshes);
                            if (!string.IsNullOrEmpty(item.Built.ModuleId)) cache.ProceduralMeshesById[item.Built.ModuleId] = item.Meshes;
                        }
                        world.AddLocalRecord(item.Record, commit);
                    }
                }

                if (removedOrMovedIds != null && removedOrMovedIds.Count > 0 && cache.BatchedCeilingColById.Count > 0) {
                    foreach (var id in removedOrMovedIds) {
                        if (cache.BatchedCeilingColById.TryGetValue(id, out var col)) {
                            cache.BatchedCeilingColById.Remove(id);
                            if (cache.BatchedCeilingByColumn.TryGetValue(col, out var list)) {
                                list.Remove(id);
                                if (list.Count == 0) cache.BatchedCeilingByColumn.Remove(col);
                            }
                        }
                    }
                }

                if (dirtyChunks != null && dirtyChunks.Count > 0) {
                    var roleRoot = world.RoleRoot(StationModuleClaims.Equipment);
                    for (int i = 0; i < dirtyChunks.Count; i++) {
                        var ck = dirtyChunks[i];
                        if (cache.Chunks.TryGetValue(ck, out var oldChunk)) {
                            foreach (var id in oldChunk.ModuleIds) cache.ModuleToChunk.Remove(id);
                            oldChunk.RetireFrom(world, cache.Drawer, commit);
                            cache.Chunks.Remove(ck);
                        }
                        cache.ChunkItems.Remove(ck);
                        if (stagedChunks != null && stagedChunks.TryGetValue(ck, out var newChunk) && newChunk.Views.Count > 0) {
                            for (int v = 0; v < newChunk.Views.Count; v++) {
                                newChunk.Views[v].transform.SetParent(roleRoot, false);
                            }
                            if (cache.Drawer != null) {
                                for (int b = 0; b < newChunk.Batches.Count; b++) cache.Drawer.Add(newChunk.Batches[b]);
                            }
                            for (int r = 0; r < newChunk.Records.Count; r++) {
                                world.AddLocalRecord(newChunk.Records[r], commit);
                            }
                            foreach (var id in newChunk.ModuleIds) cache.ModuleToChunk[id] = ck;
                            cache.Chunks[ck] = newChunk;
                            if (stagedChunkItems != null && stagedChunkItems.TryGetValue(ck, out var itemsEntry)) {
                                cache.ChunkItems[ck] = itemsEntry;
                            }
                        }
                    }
                }

                if (newCeilingLinks != null) {
                    for (int i = 0; i < newCeilingLinks.Count; i++) {
                        var (id, col) = newCeilingLinks[i];
                        if (!cache.BatchedCeilingByColumn.TryGetValue(col, out var list)) {
                            cache.BatchedCeilingByColumn[col] = list = new List<string>(2);
                        }
                        if (!list.Contains(id)) list.Add(id);
                        cache.BatchedCeilingColById[id] = col;
                    }
                }

                state.Count = state.Modules.Count + cache.ModuleToChunk.Count;
            }

            public void Dispose() {
                if (committed) return;
                individualStage?.Dispose();
                if (stagedChunks != null) {
                    foreach (var chunk in stagedChunks.Values) chunk?.DestroyUncommitted();
                    stagedChunks.Clear();
                }
                DestroyUncommittedProcedural(stagedProcedural);
            }
        }

        static void DestroyUncommittedProcedural(List<StagedProceduralItem> items) {
            if (items == null) return;
            for (int i = 0; i < items.Count; i++) {
                var item = items[i];
                if (item == null) continue;
                if (item.Built?.View != null) {
                    if (item.Built.View.TryGetComponent<AssemblyOwner>(out var owner)) owner.DetachMeshes(null);
                    Destroy(item.Built.View);
                }
                if (item.Meshes != null) {
                    for (int m = 0; m < item.Meshes.Count; m++) {
                        if (item.Meshes[m] != null) Destroy(item.Meshes[m]);
                    }
                }
            }
            items.Clear();
        }

        readonly List<EquipmentBatchCache> batchCaches = new List<EquipmentBatchCache>();

        EquipmentBatchCache BatchCacheOf(StationWorldView world) {
            for (int i = batchCaches.Count - 1; i >= 0; i--) {
                if (batchCaches[i].World == world) return batchCaches[i];
            }
            return null;
        }

        void PurgeBatchCaches() {
            for (int i = batchCaches.Count - 1; i >= 0; i--) {
                if (batchCaches[i].World == null || batchCaches[i].World.IsDisposed) {
                    batchCaches[i].Dispose();
                    batchCaches.RemoveAt(i);
                }
            }
        }

        public override void Release() {
            base.Release();
            PurgeBatchCaches();
        }

        static bool IsBatchableEquipment(string type) =>
            !string.Equals(type, "glass", StringComparison.Ordinal) &&
            !string.Equals(type, "mirror", StringComparison.Ordinal) &&
            !string.Equals(type, "exit-light", StringComparison.Ordinal) &&
            !string.Equals(type, "booth", StringComparison.Ordinal) &&
            !string.Equals(type, "tvm", StringComparison.Ordinal) &&
            !string.Equals(type, "desk", StringComparison.Ordinal);

        protected override bool IsLocalPrefabSupported(string type) => true;

        bool TryResolveStaticEquipmentPose(
            StationIndex index,
            StationLevelGrid grid,
            StationCeilingMounts ceilingMounts,
            int storeyHeight,
            RuntimeCatalogue catalogue,
            ModuleFacts module,
            out RuntimeCatalogue.Entry entry,
            out string key,
            out Vector3 pos,
            out Quaternion rot,
            out int band,
            out bool ceilingHung) {
            entry = null;
            key = null;
            pos = default;
            rot = Quaternion.identity;
            band = 0;
            ceilingHung = false;
            if (module == null || !IsBatchableEquipment(module.Type)) return false;
            var visual = ModuleViews.Resolve(module, Array.Empty<ModuleFacts>(), catalogue);
            if (!visual.HasModel) return false;
            if (!catalogue.TryGet(visual.Key, out entry) || entry.prefab == null) return false;
            key = visual.Key;

            if (module.CeilingAnchored || StationFootprints.IsCeilingHung(module)) {
                ceilingHung = true;
                if (ceilingMounts == null) return false;
                var bands = StationModuleLevels.Of(module, grid);
                if (bands == null || bands.Length != 1) return false;
                band = bands[0];
                var mount = ceilingMounts.Resolve(module, StationCeilingMounts.FallbackFor(module, grid.BandHeight(module.ExactZ)));
                rot = ModulePlacement.Rotation(module);
                var pivot = Pivot(module, entry);
                bool measured = TryAttachHeight(entry, key, out float attach);
                float elevation = measured
                    ? (float)mount.Underside - StationCeilingMounts.CeilingMountClearance - attach
                    : pivot.y;
                pos = new Vector3(pivot.x, elevation, pivot.z);
                return true;
            }

            var record = index != null ? index.GetModule(module.Id) : null;
            if (module.Type == "court" || module.Type == "building") {
                pos = record != null
                    ? ModulePlacement.Resolve(record, entry, index)
                    : ModulePlacement.Position(module, entry) +
                      new Vector3(0f, StationOutdoorSurfaceLift.ForIndex(index).LiftOf(module), 0f);
                rot = ModulePlacement.Rotation(module);
                band = StationModuleLevels.Band(grid, module.Z);
                return true;
            }

            pos = record != null
                ? ModulePlacement.Resolve(record, entry, index)
                : ModulePlacement.Position(module, entry) + StationCoordinates.Point(ModulePlacement.RunCentre(module)) +
                  new Vector3(0f, StationOutdoorSurfaceLift.ForIndex(index).LiftOf(module), 0f);
            rot = ModulePlacement.Rotation(module);
            band = StationModuleLevels.Band(grid, module.Z);
            return true;
        }

        protected override void BuildGroup(StationViewBuildContext context, ModuleFacts[] station, WorldState state) {
            Active = this;
            state.TvmCity = StationTvmStyle.NormalizeCity(context.Document?.City);
            PurgeBatchCaches();
            var batchCache = new EquipmentBatchCache { World = context.World };
            batchCaches.Add(batchCache);

            StationCeilingMounts ceilingMounts = null;
            int storeyHeight = Math.Max(1, context.Document.StoreyHeight);
            var grid = StationLevelGrid.FromDocument(context.Document);
            bool canInstance = SystemInfo.supportsInstancing;
            glassNotes.Clear();

            var candidates = new List<(ModuleFacts Module, RuntimeCatalogue.Entry Entry, string Key, int Band, bool GradeOwned, Matrix4x4 Matrix, StationBox DocBox, StationPrefabMeshTemplate Template, bool CeilingHung)>();
            var groupCounts = new Dictionary<(int Band, string ViewKey, bool GradeOwned), int>();
            var remaining = new List<ModuleFacts>();

            for (int i = 0; i < station.Length; i++) {
                var module = station[i];
                if (!Owns(module.Type)) continue;
                if (module.Type == "glass") {
                    if (BuildWallGlass(context, module, station, state, batchCache)) continue;
                }
                if (module.Type == "mirror" || module.Type == "exit-light" || StationFootprints.IsWallLight(module.Type, module.Config)) {
                    if (BuildWallFixture(context, module, state, batchCache)) continue;
                }
                if (module.Type == "booth") {
                    if (BuildBooth(context, module, station, state, batchCache)) continue;
                }
                if (module.Type == "tvm") {
                    if (BuildTvm(context, module, state, batchCache)) continue;
                }
                if (module.Type == "desk") {
                    if (BuildDesk(context, module, state, batchCache)) continue;
                }
                if (canInstance && IsBatchableEquipment(module.Type)) {
                    if ((module.CeilingAnchored || StationFootprints.IsCeilingHung(module)) && ceilingMounts == null) {
                        ceilingMounts = context.Index != null
                            ? StationCeilingMounts.ForIndex(context.Index)
                            : StationCeilingMounts.For(context.Document);
                    }
                    if (TryResolveStaticEquipmentPose(context.Index, grid, ceilingMounts, storeyHeight, context.Catalogue,
                            module, out var entry, out var key, out var pos, out var rot, out int band, out bool ceilingHung) &&
                        batchCache.Templates.TryGetTemplate(entry.prefab, out var template)) {
                        var worldMatrix = Matrix4x4.TRS(pos, rot, template.PrefabLocalScale);
                        if (!template.TryDocumentBounds(worldMatrix, out var docBox)) docBox = BoxOf(module);
                        bool gradeOwned = StationViewFeature.IsGradeModule(module);
                        candidates.Add((module, entry, key, band, gradeOwned, worldMatrix, docBox, template, ceilingHung));
                        var gk = (band, key, gradeOwned);
                        groupCounts.TryGetValue(gk, out int c);
                        groupCounts[gk] = c + 1;
                        continue;
                    }
                }
                remaining.Add(module);
            }

            foreach (var kv in groupCounts) {
                if (kv.Value >= EquipBatchThreshold) batchCache.BatchedGroups.Add(kv.Key);
            }

            if (batchCache.BatchedGroups.Count > 0) {
                batchCache.Drawer = StationInstancedSurfaceDrawer.EnsureFor(context.Root);
                var roleRoot = context.RoleRoot(Role);
                var chunkItems = new Dictionary<EquipChunkKey, (StationPrefabMeshTemplate Template, List<StationStaticPrefabItem> Items)>();
                int batchedCount = 0;
                for (int i = 0; i < candidates.Count; i++) {
                    var c = candidates[i];
                    if (!batchCache.BatchedGroups.Contains((c.Band, c.Key, c.GradeOwned))) {
                        remaining.Add(c.Module);
                        continue;
                    }
                    var ck = new EquipChunkKey(c.Band, EquipChunkCoord(c.Module.X), EquipChunkCoord(c.Module.Y), c.Key, c.GradeOwned);
                    if (!chunkItems.TryGetValue(ck, out var entryList)) {
                        entryList = (c.Template, new List<StationStaticPrefabItem>());
                        chunkItems[ck] = entryList;
                    }
                    entryList.Items.Add(new StationStaticPrefabItem(c.Module.Id, c.Matrix, c.DocBox));
                    batchCache.BatchedTypes.Add(c.Module.Type);
                    batchedCount++;
                    if (c.CeilingHung && !string.IsNullOrEmpty(c.Module.Id)) {
                        long col = StationLocalDeltaContext.PackColumn(c.Module.X, c.Module.Y);
                        if (!batchCache.BatchedCeilingByColumn.TryGetValue(col, out var list)) {
                            batchCache.BatchedCeilingByColumn[col] = list = new List<string>(2);
                        }
                        list.Add(c.Module.Id);
                        batchCache.BatchedCeilingColById[c.Module.Id] = col;
                    }
                }
                foreach (var kv in chunkItems) {
                    var ck = kv.Key;
                    var chunk = StationInstancedPrefabChunk.Build(
                        Role,
                        ck.Label(),
                        kv.Value.Template,
                        batchCache.Templates,
                        roleRoot,
                        kv.Value.Items,
                        ck.Band,
                        ck.Band,
                        new[] { ck.Band },
                        ck.GradeOwned);
                    chunk.RegisterInto(context.World, batchCache.Drawer);
                    batchCache.Chunks[ck] = chunk;
                    var map = new Dictionary<string, StationStaticPrefabItem>(kv.Value.Items.Count, StringComparer.Ordinal);
                    for (int j = 0; j < kv.Value.Items.Count; j++) {
                        map[kv.Value.Items[j].ModuleId] = kv.Value.Items[j];
                    }
                    batchCache.ChunkItems[ck] = (kv.Value.Template, map);
                    foreach (var id in chunk.ModuleIds) batchCache.ModuleToChunk[id] = ck;
                }
                state.Count += batchedCount;
            } else {
                for (int i = 0; i < candidates.Count; i++) remaining.Add(candidates[i].Module);
            }

            for (int i = 0; i < remaining.Count; i++) {
                var module = remaining[i];
                if (module.CeilingAnchored || StationFootprints.IsCeilingHung(module)) {
                    if (ceilingMounts == null) {
                        ceilingMounts = context.Index != null
                            ? StationCeilingMounts.ForIndex(context.Index)
                            : StationCeilingMounts.For(context.Document);
                    }
                    if (PlaceCeilingFixture(context, module, station, state, ceilingMounts, storeyHeight)) continue;
                }
                if (!TryResolve(context, module, station, out var entry, out var key, out var diagnostic)) {
                    if (diagnostic != null) context.ReportUnresolved("module-group", module.Type, module.Id, diagnostic);
                    continue;
                }
                if (module.Type == "court" || module.Type == "building") {
                    PlaceCourt(context, module, entry, key, state);
                    continue;
                }
                if (batchCache.Templates != null &&
                    batchCache.Templates.TryGetTemplate(entry.prefab, out var compactTemplate)) {
                    var compactPos = ModulePlacement.Resolve(context.Index != null ? context.Index.GetModule(module.Id) : null, entry, context.Index);
                    var compactRot = ModulePlacement.Rotation(module);
                    if (compactTemplate.TryInstantiateCompacted(
                        context.RoleRoot(Role),
                        (string.IsNullOrEmpty(module.Id) ? "module" : module.Id) + " " + module.Type,
                        compactPos,
                        compactRot,
                        out var compactedGo)) {
                        var compactMatrix = Matrix4x4.TRS(compactPos, compactRot, compactTemplate.PrefabLocalScale);
                        StationBox? compactBounds = compactTemplate.TryDocumentBounds(compactMatrix, out var docBox) ? docBox : (StationBox?)null;
                        context.World.RegisterModule(Role, module.Id, compactedGo, "", compactBounds, module.Z, module.Z + 1);
                        var built = new BuiltModule { ModuleId = module.Id, Type = module.Type, View = compactedGo, Key = key };
                        state.Modules.Add(built);
                        if (!string.IsNullOrEmpty(module.Id)) state.ById[module.Id] = built;
                        state.Count++;
                        continue;
                    }
                }
                Place(context, module, entry, key, state);
            }
        }

        public override bool TryStageLocalDelta(
            StationLocalDeltaContext context,
            out IStationLocalRendererStage stage,
            out string fallbackReason) {
            var state = StateOf(context.World);
            var batchCache = BatchCacheOf(context.World);
            if (state == null || batchCache == null) {
                stage = null;
                fallbackReason = "no-group-state:" + Role;
                return false;
            }

            stage = null;
            fallbackReason = null;

            var delta = context.Delta;
            var grid = StationLevelGrid.FromDocument(context.NextDocument);
            int storeyHeight = Math.Max(1, context.NextDocument.StoreyHeight);
            var catalogue = context.World.Catalogue;
            bool hasBatchedGroups = batchCache.BatchedGroups.Count > 0;

            var dirtyChunkSet = new HashSet<EquipChunkKey>();
            var removedOrMovedIds = new HashSet<string>(StringComparer.Ordinal);
            var newCeilingLinks = new List<(string Id, long Col)>();
            bool hasUnbatchedChange = false;
            var batchedAffectedIds = new HashSet<string>(StringComparer.Ordinal);
            HashSet<string> retiredUnbatchedForBatchIds = null;
            var proceduralRemovedIds = new HashSet<string>(StringComparer.Ordinal);
            var proceduralDirtyIds = new HashSet<string>(StringComparer.Ordinal);
            HashSet<(int Z, int X, int Y)> touchedGlassCells = null;
            HashSet<(int X, int Y, int Z)> touchedSurfaceCells = null;
            var updatedItemsByChunk = new Dictionary<EquipChunkKey, (StationPrefabMeshTemplate Template, List<StationStaticPrefabItem> Items)>();

            void AddUpdatedBatchedItem(EquipChunkKey ck, StationPrefabMeshTemplate template, StationStaticPrefabItem item) {
                if (!updatedItemsByChunk.TryGetValue(ck, out var list)) {
                    list = (template, new List<StationStaticPrefabItem>(2));
                    updatedItemsByChunk[ck] = list;
                }
                list.Items.Add(item);
            }

            void RecordGlassCells(StationModuleRecord rec, int width) {
                if (rec?.Facts == null) return;
                var cells = GlassCells(rec.Facts, width);
                touchedGlassCells ??= new HashSet<(int Z, int X, int Y)>();
                for (int c = 0; c < cells.Count; c++) {
                    touchedGlassCells.Add((rec.Z, (int)Math.Round(cells[c].X), (int)Math.Round(cells[c].Y)));
                }
            }

            for (int i = 0; i < delta.RemovedModules.Count; i++) {
                var id = delta.RemovedModules[i];
                if (!context.PrevIndex.TryGetModule(id, out var oldMod) || oldMod == null) continue;
                if (StationSurfaceRules.IsSurface(oldMod.Type)) {
                    (touchedSurfaceCells ??= new HashSet<(int, int, int)>()).Add((oldMod.X, oldMod.Y, oldMod.Z));
                    continue;
                }
                if (string.Equals(oldMod.Type, "door", StringComparison.Ordinal)) {
                    RecordGlassCells(oldMod, Mathf.Max(1, oldMod.Width));
                    continue;
                }
                if (!Owns(oldMod.Type)) continue;
                if (!IsBatchableEquipment(oldMod.Type) || StationFootprints.IsWallLight(oldMod.Type, oldMod.Config)) {
                    proceduralRemovedIds.Add(id);
                    batchedAffectedIds.Add(id);
                    if (string.Equals(oldMod.Type, "glass", StringComparison.Ordinal) &&
                        StationFootprints.GlassStandsOnFloor(oldMod.Config)) {
                        RecordGlassCells(oldMod, GlassRun(oldMod));
                    }
                    continue;
                }
                if (hasBatchedGroups && batchCache.ModuleToChunk.TryGetValue(id, out var oldCk)) {
                    dirtyChunkSet.Add(oldCk);
                    removedOrMovedIds.Add(id);
                    batchedAffectedIds.Add(id);
                } else {
                    hasUnbatchedChange = true;
                }
            }

            StationCeilingMounts nextMounts = null;
            for (int i = 0; i < delta.ChangedModules.Count; i++) {
                var mod = delta.ChangedModules[i];
                if (mod == null) continue;
                context.PrevIndex.TryGetModule(mod.Id, out var prevMod);
                if (StationSurfaceRules.IsSurface(mod.Type)) {
                    (touchedSurfaceCells ??= new HashSet<(int, int, int)>()).Add((mod.X, mod.Y, mod.Z));
                    if (prevMod != null) touchedSurfaceCells.Add((prevMod.X, prevMod.Y, prevMod.Z));
                    continue;
                }
                if (string.Equals(mod.Type, "door", StringComparison.Ordinal)) {
                    if (prevMod != null && string.Equals(prevMod.Type, "door", StringComparison.Ordinal)) {
                        RecordGlassCells(prevMod, Mathf.Max(1, prevMod.Width));
                    }
                    RecordGlassCells(mod, Mathf.Max(1, mod.Width));
                    continue;
                }
                if (!Owns(mod.Type)) continue;
                if (!IsBatchableEquipment(mod.Type) || StationFootprints.IsWallLight(mod.Type, mod.Config)) {
                    proceduralDirtyIds.Add(mod.Id);
                    batchedAffectedIds.Add(mod.Id);
                    if (string.Equals(mod.Type, "glass", StringComparison.Ordinal)) {
                        if (prevMod != null && string.Equals(prevMod.Type, "glass", StringComparison.Ordinal) &&
                            StationFootprints.GlassStandsOnFloor(prevMod.Config)) {
                            RecordGlassCells(prevMod, GlassRun(prevMod));
                        }
                        if (StationFootprints.GlassStandsOnFloor(mod.Config)) {
                            RecordGlassCells(mod, GlassRun(mod));
                        }
                    }
                    continue;
                }
                EquipChunkKey oldCk = default;
                bool wasBatched = hasBatchedGroups && batchCache.ModuleToChunk.TryGetValue(mod.Id, out oldCk);
                if (wasBatched) {
                    dirtyChunkSet.Add(oldCk);
                    removedOrMovedIds.Add(mod.Id);
                }
                if (hasBatchedGroups && catalogue != null) {
                    if ((mod.Facts.CeilingAnchored || StationFootprints.IsCeilingHung(mod.Facts)) && nextMounts == null) {
                        nextMounts = context.GetNextCeilingMounts();
                    }
                    bool modGradeOwned = StationViewFeature.IsGradeModule(mod);
                    if (TryResolveStaticEquipmentPose(context.NextIndex, grid, nextMounts, storeyHeight, catalogue,
                            mod.Facts, out var entry, out var key, out var pos, out var rot, out int band, out bool ceilingHung) &&
                        batchCache.BatchedGroups.Contains((band, key, modGradeOwned)) &&
                        batchCache.Templates.TryGetTemplate(entry.prefab, out var template)) {
                        var ck = new EquipChunkKey(band, EquipChunkCoord(mod.X), EquipChunkCoord(mod.Y), key, modGradeOwned);
                        dirtyChunkSet.Add(ck);
                        batchCache.BatchedTypes.Add(mod.Type);
                        batchedAffectedIds.Add(mod.Id);
                        var worldMatrix = Matrix4x4.TRS(pos, rot, template.PrefabLocalScale);
                        if (!template.TryDocumentBounds(worldMatrix, out var docBox)) docBox = BoxOf(mod.Facts);
                        AddUpdatedBatchedItem(ck, template, new StationStaticPrefabItem(mod.Id, worldMatrix, docBox));
                        if (ceilingHung) {
                            newCeilingLinks.Add((mod.Id, StationLocalDeltaContext.PackColumn(mod.X, mod.Y)));
                        }
                        if (!wasBatched && state.ById.ContainsKey(mod.Id)) {
                            (retiredUnbatchedForBatchIds ??= new HashSet<string>(StringComparer.Ordinal)).Add(mod.Id);
                        }
                        continue;
                    }
                }
                hasUnbatchedChange = true;
            }

            if (touchedGlassCells != null && touchedGlassCells.Count > 0) {
                var allGlass = context.NextIndex.ModulesOfType("glass");
                for (int i = 0; i < allGlass.Count; i++) {
                    var g = allGlass[i];
                    if (g == null || proceduralRemovedIds.Contains(g.Id) || proceduralDirtyIds.Contains(g.Id)) continue;
                    if (!StationFootprints.GlassStandsOnFloor(g.Config)) continue;
                    var cells = GlassCells(g.Facts, GlassRun(g));
                    bool hit = false;
                    for (int c = 0; c < cells.Count && !hit; c++) {
                        int cx = (int)Math.Round(cells[c].X);
                        int cy = (int)Math.Round(cells[c].Y);
                        if (touchedGlassCells.Contains((g.Z, cx, cy))) {
                            hit = true;
                        } else {
                            foreach (var tc in touchedGlassCells) {
                                if (tc.X == cx && tc.Y == cy && g.Z > tc.Z) {
                                    hit = true;
                                    break;
                                }
                            }
                        }
                    }
                    if (hit) {
                        proceduralDirtyIds.Add(g.Id);
                        batchedAffectedIds.Add(g.Id);
                    }
                }
            }

            if (hasBatchedGroups && context.CeilingSupportChanged && batchCache.BatchedCeilingByColumn.Count > 0 && catalogue != null) {
                foreach (long col in context.TouchedCeilingColumns) {
                    if (!batchCache.BatchedCeilingByColumn.TryGetValue(col, out var ids)) continue;
                    for (int i = 0; i < ids.Count; i++) {
                        var cid = ids[i];
                        if (batchedAffectedIds.Contains(cid)) continue;
                        if (!batchCache.ModuleToChunk.TryGetValue(cid, out var oldCk)) continue;
                        if (!context.NextIndex.TryGetModule(cid, out var rec) || rec == null) continue;
                        if (nextMounts == null) nextMounts = context.GetNextCeilingMounts();
                        if (!TryResolveStaticEquipmentPose(context.NextIndex, grid, nextMounts, storeyHeight, catalogue,
                                rec.Facts, out var entry, out var key, out var pos, out var rot, out int band, out _)) {
                            continue;
                        }
                        if (!batchCache.Templates.TryGetTemplate(entry.prefab, out var template)) continue;
                        var nextCk = new EquipChunkKey(band, EquipChunkCoord(rec.X), EquipChunkCoord(rec.Y), key, StationViewFeature.IsGradeModule(rec));
                        var worldMatrix = Matrix4x4.TRS(pos, rot, template.PrefabLocalScale);
                        if (nextCk.Equals(oldCk) &&
                            batchCache.ChunkItems.TryGetValue(oldCk, out var oldMap) &&
                            oldMap.Items.TryGetValue(cid, out var prevItem) &&
                            prevItem.WorldMatrix == worldMatrix) {
                            continue;
                        }
                        dirtyChunkSet.Add(oldCk);
                        dirtyChunkSet.Add(nextCk);
                        removedOrMovedIds.Add(cid);
                        batchedAffectedIds.Add(cid);
                        if (!template.TryDocumentBounds(worldMatrix, out var docBox)) docBox = BoxOf(rec.Facts);
                        AddUpdatedBatchedItem(nextCk, template, new StationStaticPrefabItem(cid, worldMatrix, docBox));
                        newCeilingLinks.Add((cid, col));
                    }
                }
            }

            if (context.CeilingSupportChanged) {
                var allBooths = context.NextIndex.ModulesOfType("booth");
                for (int i = 0; i < allBooths.Count; i++) {
                    var b = allBooths[i];
                    if (b == null || proceduralRemovedIds.Contains(b.Id) || proceduralDirtyIds.Contains(b.Id)) continue;
                    if (!string.Equals(b.Config.Text("kind"), "info", StringComparison.Ordinal)) continue;
                    int x0 = b.X, x1 = b.X + Mathf.Max(1, b.Width) - 1;
                    int y0 = b.Y, y1 = b.Y + Mathf.Max(1, b.Depth) - 1;
                    if (context.TouchedCeilingColumns.Contains(StationLocalDeltaContext.PackColumn(x0, y0)) ||
                        context.TouchedCeilingColumns.Contains(StationLocalDeltaContext.PackColumn(x1, y0)) ||
                        context.TouchedCeilingColumns.Contains(StationLocalDeltaContext.PackColumn(x0, y1)) ||
                        context.TouchedCeilingColumns.Contains(StationLocalDeltaContext.PackColumn(x1, y1))) {
                        proceduralDirtyIds.Add(b.Id);
                        batchedAffectedIds.Add(b.Id);
                    }
                }
            }

            if (touchedSurfaceCells != null && touchedSurfaceCells.Count > 0) {
                int sMinX = int.MaxValue, sMaxX = int.MinValue, sMinY = int.MaxValue, sMaxY = int.MinValue, sMinZ = int.MaxValue, sMaxZ = int.MinValue;
                foreach (var c in touchedSurfaceCells) {
                    if (c.X < sMinX) sMinX = c.X; if (c.X > sMaxX) sMaxX = c.X;
                    if (c.Y < sMinY) sMinY = c.Y; if (c.Y > sMaxY) sMaxY = c.Y;
                    if (c.Z < sMinZ) sMinZ = c.Z; if (c.Z > sMaxZ) sMaxZ = c.Z;
                }
                int bMinX = sMinX - 8, bMaxX = sMaxX + 8, bMinY = sMinY - 8, bMaxY = sMaxY + 8;
                foreach (var equipType in StationModuleClaims.TypesOf(Group)) {
                    var list = context.NextIndex.ModulesOfType(equipType);
                    for (int i = 0; i < list.Count; i++) {
                        var rec = list[i];
                        if (rec == null) continue;
                        if (rec.Z < sMinZ || rec.Z > sMaxZ || rec.X < bMinX || rec.X > bMaxX || rec.Y < bMinY || rec.Y > bMaxY) continue;
                        if (batchedAffectedIds.Contains(rec.Id)) continue;
                        bool surfaceAffected = StationOutdoorSurfaceLift.OverlapsAnyCell(rec.Facts, rec, touchedSurfaceCells);
                        if (!surfaceAffected) continue;
                        if (!IsBatchableEquipment(rec.Type) || StationFootprints.IsWallLight(rec.Type, rec.Config)) {
                            proceduralDirtyIds.Add(rec.Id);
                            batchedAffectedIds.Add(rec.Id);
                            continue;
                        }
                        if (hasBatchedGroups && catalogue != null && batchCache.ModuleToChunk.TryGetValue(rec.Id, out var oldCk)) {
                            if (!TryResolveStaticEquipmentPose(context.NextIndex, grid, nextMounts, storeyHeight, catalogue,
                                    rec.Facts, out var entry, out var key, out var pos, out var rot, out int band, out _)) {
                                hasUnbatchedChange = true;
                                continue;
                            }
                            if (!batchCache.Templates.TryGetTemplate(entry.prefab, out var template)) {
                                hasUnbatchedChange = true;
                                continue;
                            }
                            var nextCk = new EquipChunkKey(band, EquipChunkCoord(rec.X), EquipChunkCoord(rec.Y), key, StationViewFeature.IsGradeModule(rec));
                            var worldMatrix = Matrix4x4.TRS(pos, rot, template.PrefabLocalScale);
                            dirtyChunkSet.Add(oldCk);
                            dirtyChunkSet.Add(nextCk);
                            removedOrMovedIds.Add(rec.Id);
                            batchedAffectedIds.Add(rec.Id);
                            if (!template.TryDocumentBounds(worldMatrix, out var docBox)) docBox = BoxOf(rec.Facts);
                            AddUpdatedBatchedItem(nextCk, template, new StationStaticPrefabItem(rec.Id, worldMatrix, docBox));
                        } else {
                            hasUnbatchedChange = true;
                        }
                    }
                }
            }

            if (context.CityChanged) {
                state.TvmCity = StationTvmStyle.NormalizeCity(context.NextDocument?.City);
            }
            if (context.CityChanged ||
                (context.VisualChangedLineIds.Count > 0 && StationTvmStyle.UsesPrimaryLineColour(context.NextDocument?.City))) {
                var allTvms = context.NextIndex.ModulesOfType("tvm");
                for (int i = 0; i < allTvms.Count; i++) {
                    var t = allTvms[i];
                    if (t == null || proceduralRemovedIds.Contains(t.Id) || proceduralDirtyIds.Contains(t.Id)) continue;
                    proceduralDirtyIds.Add(t.Id);
                    batchedAffectedIds.Add(t.Id);
                }
            }

            if (dirtyChunkSet.Count == 0 && proceduralRemovedIds.Count == 0 && proceduralDirtyIds.Count == 0) {
                return TryStagePrefabGroupDelta(context, state, out stage, out fallbackReason);
            }

            if (dirtyChunkSet.Count > 0 && catalogue == null) {
                fallbackReason = "no-catalogue:" + Role;
                return false;
            }

            // Stage any non-batched equipment deltas (if an edit touched both batched/procedural and unbatched items)
            // using a filtered path only when needed.
            IStationLocalRendererStage individualStage = null;
            if (hasUnbatchedChange || (context.CeilingSupportChanged && state.CeilingByColumn.Count > 0)) {
                if (!TryStagePrefabGroupDeltaExcluding(context, state, batchedAffectedIds, out individualStage,
                        out fallbackReason, retireExcludedInState: false)) {
                    return false;
                }
            }

            var proceduralRetiredIds = proceduralRemovedIds.Count > 0 || proceduralDirtyIds.Count > 0
                ? new HashSet<string>(proceduralRemovedIds, StringComparer.Ordinal)
                : null;
            List<StagedProceduralItem> stagedProcedural = null;
            var dirtyChunkList = dirtyChunkSet.Count > 0 ? new List<EquipChunkKey>(dirtyChunkSet) : null;
            var stagedChunks = dirtyChunkList != null ? new Dictionary<EquipChunkKey, StationInstancedPrefabChunk>(dirtyChunkList.Count) : null;
            var stagedChunkItems = dirtyChunkList != null
                ? new Dictionary<EquipChunkKey, (StationPrefabMeshTemplate Template, Dictionary<string, StationStaticPrefabItem> Items)>(dirtyChunkList.Count)
                : null;
            try {
                if (proceduralDirtyIds.Count > 0) {
                    foreach (var id in proceduralDirtyIds) {
                        proceduralRetiredIds.Add(id);
                        if (!context.NextIndex.TryGetModule(id, out var modRec) || modRec?.Facts == null) continue;
                        StagedProceduralItem builtItem = null;
                        if (string.Equals(modRec.Type, "glass", StringComparison.Ordinal)) {
                            builtItem = BuildWallGlassCore(context.NextDocument, context.NextIndex, context.World.Shader,
                                context.StagingRoot, context.World.Root, modRec, state, context.ReportUnresolved,
                                recordNote: false);
                        } else if (modRec.Type == "mirror" || modRec.Type == "exit-light" || StationFootprints.IsWallLight(modRec.Type, modRec.Config)) {
                            builtItem = BuildWallFixtureCore(context.NextDocument, context.World.Shader,
                                context.StagingRoot, context.World.Root, modRec, state, context.ReportUnresolved);
                        } else if (string.Equals(modRec.Type, "booth", StringComparison.Ordinal)) {
                            builtItem = BuildBoothCore(context.NextDocument, context.NextIndex, context.World.Shader,
                                catalogue, context.StagingRoot, context.World.Root, modRec.Facts, state,
                                context.ReportUnresolved);
                        } else if (string.Equals(modRec.Type, "tvm", StringComparison.Ordinal)) {
                            builtItem = BuildTvmCore(context.NextDocument, context.NextIndex, catalogue,
                                context.StagingRoot, context.World.Root, modRec.Facts, state,
                                context.ReportUnresolved);
                        } else if (string.Equals(modRec.Type, "desk", StringComparison.Ordinal)) {
                            builtItem = BuildDeskCore(context.NextDocument, context.NextIndex, catalogue,
                                context.StagingRoot, context.World.Root, modRec.Facts, state,
                                context.ReportUnresolved);
                        }
                        if (builtItem != null) (stagedProcedural ??= new List<StagedProceduralItem>()).Add(builtItem);
                    }
                }

                if (dirtyChunkList != null) {
                    for (int i = 0; i < dirtyChunkList.Count; i++) {
                        var ck = dirtyChunkList[i];
                        StationPrefabMeshTemplate template = null;
                        Dictionary<string, StationStaticPrefabItem> nextMap;
                        if (batchCache.ChunkItems.TryGetValue(ck, out var existingEntry)) {
                            template = existingEntry.Template;
                            nextMap = new Dictionary<string, StationStaticPrefabItem>(existingEntry.Items, StringComparer.Ordinal);
                        } else {
                            nextMap = new Dictionary<string, StationStaticPrefabItem>(StringComparer.Ordinal);
                        }
                        foreach (var rid in removedOrMovedIds) nextMap.Remove(rid);
                        if (updatedItemsByChunk.TryGetValue(ck, out var added)) {
                            template ??= added.Template;
                            for (int j = 0; j < added.Items.Count; j++) {
                                var item = added.Items[j];
                                nextMap[item.ModuleId] = item;
                            }
                        }
                        if (nextMap.Count == 0 || template == null) continue;
                        var itemList = new List<StationStaticPrefabItem>(nextMap.Count);
                        foreach (var kv in nextMap) itemList.Add(kv.Value);
                        stagedChunks[ck] = StationInstancedPrefabChunk.Build(
                            Role,
                            ck.Label(),
                            template,
                            batchCache.Templates,
                            context.StagingRoot,
                            itemList,
                            ck.Band,
                            ck.Band,
                            new[] { ck.Band },
                            ck.GradeOwned);
                        stagedChunkItems[ck] = (template, nextMap);
                    }
                }

                stage = new StagedEquipmentDelta(state, batchCache, individualStage, dirtyChunkList, stagedChunks,
                    stagedChunkItems, newCeilingLinks, removedOrMovedIds, retiredUnbatchedForBatchIds,
                    proceduralRetiredIds, stagedProcedural);
                return true;
            } catch {
                individualStage?.Dispose();
                if (stagedChunks != null) {
                    foreach (var chunk in stagedChunks.Values) chunk?.DestroyUncommitted();
                }
                DestroyUncommittedProcedural(stagedProcedural);
                throw;
            }
        }

        /// <summary>
        /// Place one ball-court bay (`court-pickleball`, `court-badminton`) or portable divider
        /// (`court-divider`). `CourtModel.ts` bakes the 14×7 m / 2×1 m bay extent relative to
        /// anchor cell (0, 0) and calls `placeLocal` at `(x + 0.5, y + 0.5, z + 1)`, while saved
        /// records omit `w` and `d`; registering the measured rendered box here keeps scene
        /// picking and selection accurate even when the world is staged or another floor starts
        /// active.
        /// </summary>
        void PlaceCourt(StationViewBuildContext context, ModuleFacts module, RuntimeCatalogue.Entry entry,
            string key, WorldState state) {
            var parent = context.RoleRoot(Role);
            var go = UnityEngine.Object.Instantiate(entry.prefab, parent, false);
            StationCommonMaterials.UpgradePrefabHierarchy(go, entry.prefab.name);
            go.name = (string.IsNullOrEmpty(module.Id) ? "module" : module.Id) + " " + module.Type;
            go.transform.SetPositionAndRotation(
                ModulePlacement.Resolve(context.Index != null ? context.Index.GetModule(module.Id) : null, entry, context.Index),
                ModulePlacement.Rotation(module));
            var grid = StationLevelGrid.FromDocument(context.Document);
            int band = StationModuleLevels.Band(grid, module.Z);
            if (TryDocumentBounds(go.transform, context.Root, out var bounds)) {
                context.World.RegisterModule(Role, module.Id, go, key, bounds, band, band, new[] { band });
            } else {
                context.World.RegisterModule(Role, module.Id, go, key, null, band, band, new[] { band });
            }
            var built = new BuiltModule { ModuleId = module.Id, Type = module.Type, View = go, Key = key };
            state.Modules.Add(built);
            if (!string.IsNullOrEmpty(module.Id)) state.ById[module.Id] = built;
            state.Count++;
        }



        /// <summary>
        /// Place one ticket booth on its authored <c>w × h</c> rectangle. The promoted
        /// model may only stand in when its measured plan matches that rectangle; the
        /// canonical prefab is 5.45 × 3 m, so Zoo's 3 × 3 booths are drawn by the
        /// dimension-aware builder instead (RCA 14 §3.4 / plan C2). The record carries
        /// the measured bounds and the storey band, and a builder approximation rides a
        /// named caveat.
        /// </summary>
        static readonly Dictionary<(Mesh Source, int Tile), Mesh> DeskScreenMeshCache =
            new Dictionary<(Mesh Source, int Tile), Mesh>();

        static int PickDeskScreenTile(uint seed, int monitorIndex) {
            uint h0 = (seed ^ 0x9e3779b9u) * 0x85ebca6bu;
            int[] active = { 0, 1, 2, 5 };
            int Pick(uint h) {
                uint r = h % 100u;
                if (r < 14u) return 4; // ~14% powered off / dark screen
                if (r < 24u) return 3; // ~10% shutting down
                return active[r % (uint)active.Length];
            }
            int t0 = Pick(h0);
            if (monitorIndex <= 0) return t0;
            uint h1 = ((seed + (uint)monitorIndex * 0x27d4eb2du) ^ 0xc2b2ae35u) * 0x165667b1u;
            int t1 = Pick(h1);
            if (t1 == t0) {
                int idx = Array.IndexOf(active, t0);
                t1 = active[(idx + 1) % active.Length];
            }
            return t1;
        }

        static uint HashDeskSeed(ModuleFacts module) {
            string key = (module.Id ?? "") + ":" + module.X + ":" + module.Y + ":" + module.Z;
            uint h = 2166136261u;
            for (int i = 0; i < key.Length; i++) {
                h ^= key[i];
                h *= 16777619u;
            }
            return h;
        }

        static Mesh GetRemappedDeskScreenMesh(Mesh source, int tile) {
            if (source == null) return null;
            int idx = ((tile % 6) + 6) % 6;
            var cacheKey = (source, idx);
            if (DeskScreenMeshCache.TryGetValue(cacheKey, out var cached) && cached != null) return cached;
            var srcUv = source.uv;
            if (srcUv == null || srcUv.Length == 0) return source;
            float uMin = float.MaxValue, uMax = float.MinValue;
            float vMin = float.MaxValue, vMax = float.MinValue;
            for (int i = 0; i < srcUv.Length; i++) {
                if (srcUv[i].x < uMin) uMin = srcUv[i].x;
                if (srcUv[i].x > uMax) uMax = srcUv[i].x;
                if (srcUv[i].y < vMin) vMin = srcUv[i].y;
                if (srcUv[i].y > vMax) vMax = srcUv[i].y;
            }
            float du = uMax - uMin, dv = vMax - vMin;
            if (du < 1e-4f || dv < 1e-4f) return source;
            int col = idx % 3;
            int row = idx / 3;
            const float pad = 0.002f;
            float u0 = col / 3f + pad;
            float u1 = (col + 1) / 3f - pad;
            float v0 = row * 0.5f + pad;
            float v1 = (row + 1) * 0.5f - pad;
            var clone = UnityEngine.Object.Instantiate(source);
            clone.name = source.name + "_tile" + idx;
            clone.hideFlags = HideFlags.HideAndDontSave;
            var uvs = new Vector2[srcUv.Length];
            for (int i = 0; i < srcUv.Length; i++) {
                float tu = (srcUv[i].x - uMin) / du;
                float tv = (srcUv[i].y - vMin) / dv;
                uvs[i] = new Vector2(u0 + tu * (u1 - u0), v0 + tv * (v1 - v0));
            }
            clone.uv = uvs;
            DeskScreenMeshCache[cacheKey] = clone;
            return clone;
        }

        static void ApplyDeskScreenVariants(GameObject go, ModuleFacts module) {
            if (go == null || module == null) return;
            uint seed = HashDeskSeed(module);
            var filters = go.GetComponentsInChildren<MeshFilter>(true);
            int monitorIdx = 0;
            for (int i = 0; i < filters.Length; i++) {
                var mf = filters[i];
                if (mf == null || mf.sharedMesh == null) continue;
                var name = mf.gameObject.name;
                if (name == null || !name.StartsWith("monitor-screen", StringComparison.Ordinal)) continue;
                int tile = PickDeskScreenTile(seed, monitorIdx++);
                mf.sharedMesh = GetRemappedDeskScreenMesh(mf.sharedMesh, tile);
            }
        }

        bool BuildDesk(StationViewBuildContext context, ModuleFacts module, WorldState state,
            EquipmentBatchCache batchCache) {
            var item = BuildDeskCore(context.Document, context.Index, context.Catalogue,
                context.RoleRoot(Role), context.Root, module, state, context.ReportUnresolved);
            if (item == null) return false;
            state.Modules.Add(item.Built);
            if (!string.IsNullOrEmpty(module.Id)) state.ById[module.Id] = item.Built;
            state.Count++;
            context.World.RegisterModule(Role, item.Record.ModuleId, item.Record.View, item.Record.Part,
                item.Record.HasBounds ? item.Record.Bounds : (StationBox?)null,
                item.Record.LevelMin, item.Record.LevelMax, item.Record.LevelBands);
            return true;
        }

        StagedProceduralItem BuildDeskCore(
            StationDocument document, StationIndex index, RuntimeCatalogue catalogue,
            Transform parent, Transform worldRoot, ModuleFacts module, WorldState state,
            Action<string, string, string, string> reportUnresolved) {
            if (catalogue == null) return null;
            var visual = ModuleViews.Resolve(module, Array.Empty<ModuleFacts>(), catalogue);
            if (!visual.HasModel || !catalogue.TryGet(visual.Key, out var entry) || entry.prefab == null) {
                reportUnresolved("module-group", module.Type, module.Id,
                    !visual.HasModel ? "unresolved:" + (visual.Detail.Length > 0 ? visual.Detail : "no-view")
                                     : "unresolved:no-prefab:" + visual.Key);
                return null;
            }
            var go = UnityEngine.Object.Instantiate(entry.prefab, parent, false);
            ApplyDeskScreenVariants(go, module);
            StationCommonMaterials.UpgradePrefabHierarchy(go, entry.prefab.name);
            go.name = (string.IsNullOrEmpty(module.Id) ? "module" : module.Id) + " " + module.Type;
            var record = index != null ? index.GetModule(module.Id) : null;
            go.transform.SetPositionAndRotation(
                record != null
                    ? ModulePlacement.Resolve(record, entry, index)
                    : ModulePlacement.Position(module, entry) + StationCoordinates.Point(ModulePlacement.RunCentre(module)) +
                      new Vector3(0f, StationOutdoorSurfaceLift.ForIndex(index).LiftOf(module), 0f),
                ModulePlacement.Rotation(module));
            var grid = StationLevelGrid.FromDocument(document);
            int band = StationModuleLevels.Band(grid, module.Z);
            bool hasBounds = TryDocumentBounds(go.transform, worldRoot, out var bounds);
            return new StagedProceduralItem {
                Built = new BuiltModule { ModuleId = module.Id, Type = module.Type, View = go, Key = visual.Key },
                Record = new StationViewRecord {
                    Role = Role,
                    ModuleId = module.Id,
                    Part = visual.Key,
                    View = go,
                    Bounds = hasBounds ? bounds : BoxOf(module),
                    HasBounds = true,
                    LevelMin = band,
                    LevelMax = band,
                    LevelBands = new[] { band },
                },
            };
        }

        bool BuildTvm(StationViewBuildContext context, ModuleFacts module, WorldState state,
            EquipmentBatchCache batchCache) {
            var item = BuildTvmCore(context.Document, context.Index, context.Catalogue,
                context.RoleRoot(Role), context.Root, module, state, context.ReportUnresolved);
            if (item == null) return false;
            state.Modules.Add(item.Built);
            if (!string.IsNullOrEmpty(module.Id)) state.ById[module.Id] = item.Built;
            state.Count++;
            context.World.RegisterModule(Role, item.Record.ModuleId, item.Record.View, item.Record.Part,
                item.Record.HasBounds ? item.Record.Bounds : (StationBox?)null,
                item.Record.LevelMin, item.Record.LevelMax, item.Record.LevelBands);
            return true;
        }

        StagedProceduralItem BuildTvmCore(
            StationDocument document, StationIndex index, RuntimeCatalogue catalogue,
            Transform parent, Transform worldRoot, ModuleFacts module, WorldState state,
            Action<string, string, string, string> reportUnresolved) {
            if (catalogue == null) return null;
            var visual = ModuleViews.Resolve(module, Array.Empty<ModuleFacts>(), catalogue);
            if (!visual.HasModel || !catalogue.TryGet(visual.Key, out var entry) || entry.prefab == null) {
                reportUnresolved("module-group", module.Type, module.Id,
                    !visual.HasModel ? "unresolved:" + (visual.Detail.Length > 0 ? visual.Detail : "no-view")
                                     : "unresolved:no-prefab:" + visual.Key);
                return null;
            }
            var go = UnityEngine.Object.Instantiate(entry.prefab, parent, false);
            if (visual.Key == "tvm")
                StationTvmStyle.Apply(go, document?.City, StationTvmStyle.PrimaryLineHex(document),
                    state.TvmMaterials, state.TvmMarquees, state.Materials, state.Textures);
            StationCommonMaterials.UpgradePrefabHierarchy(go, entry.prefab.name);
            go.name = (string.IsNullOrEmpty(module.Id) ? "module" : module.Id) + " " + module.Type;
            var record = index != null ? index.GetModule(module.Id) : null;
            go.transform.SetPositionAndRotation(
                record != null
                    ? ModulePlacement.Resolve(record, entry, index)
                    : ModulePlacement.Position(module, entry) + StationCoordinates.Point(ModulePlacement.RunCentre(module)) +
                      new Vector3(0f, StationOutdoorSurfaceLift.ForIndex(index).LiftOf(module), 0f),
                ModulePlacement.Rotation(module));
            var grid = StationLevelGrid.FromDocument(document);
            int band = StationModuleLevels.Band(grid, module.Z);
            bool hasBounds = TryDocumentBounds(go.transform, worldRoot, out var bounds);
            return new StagedProceduralItem {
                Built = new BuiltModule { ModuleId = module.Id, Type = module.Type, View = go, Key = visual.Key },
                Record = new StationViewRecord {
                    Role = Role,
                    ModuleId = module.Id,
                    Part = visual.Key,
                    View = go,
                    Bounds = hasBounds ? bounds : BoxOf(module),
                    HasBounds = true,
                    LevelMin = band,
                    LevelMax = band,
                    LevelBands = new[] { band },
                },
            };
        }

        bool BuildBooth(StationViewBuildContext context, ModuleFacts module, ModuleFacts[] station, WorldState state,
            EquipmentBatchCache batchCache) {
            var item = BuildBoothCore(context.Document, context.Index, context.Shader, context.Catalogue,
                context.RoleRoot(Role), context.Root, module, state, context.ReportUnresolved);
            if (item == null) return true;
            state.Modules.Add(item.Built);
            if (!string.IsNullOrEmpty(module.Id)) state.ById[module.Id] = item.Built;
            if (item.Meshes != null && item.Meshes.Count > 0) {
                state.Meshes.AddRange(item.Meshes);
                if (!string.IsNullOrEmpty(module.Id)) batchCache.ProceduralMeshesById[module.Id] = item.Meshes;
            }
            state.Count++;
            context.World.RegisterModule(Role, item.Record.ModuleId, item.Record.View, item.Record.Part,
                item.Record.HasBounds ? item.Record.Bounds : (StationBox?)null,
                item.Record.LevelMin, item.Record.LevelMax, item.Record.LevelBands);
            return true;
        }

        StagedProceduralItem BuildBoothCore(
            StationDocument document, StationIndex index, Shader shader, RuntimeCatalogue catalogue,
            Transform parent, Transform worldRoot, ModuleFacts module, WorldState state,
            Action<string, string, string, string> reportUnresolved) {
            var grid = StationLevelGrid.FromDocument(document);
            int band = StationModuleLevels.Band(grid, module.Z);
            var palette = shader != null ? Palette(shader, state) : null;
            EnsureArchitecturalGlazing(state, palette);
            var boothPalette = state.BoothPalette ?? (palette != null
                ? (state.BoothPalette = BoothModuleViews.BoothPalette.FromCatalogue(catalogue, shader, palette, state.Materials,
                    state.ArchitecturalGlass, state.GlazingSteel))
                : null);
            if (boothPalette != null) {
                GameObject generated = null;
                string note = "";
                try {
                    BoothModuleViews.TryBuild(module, parent, boothPalette, out generated, out note,
                        StationOutdoorSurfaceLift.ForIndex(index).LiftOf(module), index);
                } catch (Exception error) {
                    generated = null;
                    note = error.GetType().Name + ": " + error.Message;
                }
                if (generated != null) {
                    var boothMeshes = new List<Mesh>(6);
                    if (generated.TryGetComponent<AssemblyOwner>(out var owner)) {
                        owner.DetachMeshes(boothMeshes);
                    }
                    if (!string.IsNullOrEmpty(note)) {
                        reportUnresolved("booth-caveat", module.Type, module.Id, note);
                    }
                    bool hasBounds = TryDocumentBounds(generated.transform, worldRoot, out var bounds);
                    return new StagedProceduralItem {
                        Built = new BuiltModule { ModuleId = module.Id, Type = module.Type, View = generated, Key = "generated:booth" },
                        Record = new StationViewRecord {
                            Role = Role, ModuleId = module.Id, Part = "booth", View = generated,
                            Bounds = hasBounds ? bounds : BoxOf(module), HasBounds = true,
                            LevelMin = band, LevelMax = band, LevelBands = new[] { band },
                        },
                        Meshes = boothMeshes,
                    };
                }
                reportUnresolved("booth-build-failed", module.Type, module.Id,
                    "the dimensioned booth could not be built" + (string.IsNullOrEmpty(note) ? "." : ": " + note));
            }
            // No shader or a failed assembly: the promoted prefab is the only remaining
            // geometry, and it is reported because its dimensions are not the saved ones.
            if (catalogue == null) return null;
            var visual = ModuleViews.Resolve(module, Array.Empty<ModuleFacts>(), catalogue);
            if (visual.Kind == ModuleViewKind.None) return null;
            if (!visual.HasModel || !catalogue.TryGet(visual.Key, out var entry) || entry.prefab == null) {
                reportUnresolved("module-group", module.Type, module.Id,
                    !visual.HasModel ? "unresolved:" + (visual.Detail.Length > 0 ? visual.Detail : "no-view")
                                     : "unresolved:no-prefab:" + visual.Key);
                return null;
            }
            int width = Mathf.Max(1, module.Width), depth = Mathf.Max(1, module.Depth);
            reportUnresolved("booth-prefab-fallback", module.Type, module.Id,
                "the canonical booth prefab stands in for the saved " + width + "×" + depth + " m booth.");
            var go = UnityEngine.Object.Instantiate(entry.prefab, parent, false);
            StationCommonMaterials.UpgradePrefabHierarchy(go, entry.prefab.name);
            go.name = (string.IsNullOrEmpty(module.Id) ? "module" : module.Id) + " " + module.Type;
            go.transform.SetPositionAndRotation(ModulePlacement.Resolve(index != null ? index.GetModule(module.Id) : null, entry, index),
                ModulePlacement.Rotation(module));
            StationEditTrace.AddInstantiatedPrefab();
            return new StagedProceduralItem {
                Built = new BuiltModule { ModuleId = module.Id, Type = module.Type, View = go, Key = visual.Key },
                Record = new StationViewRecord {
                    Role = Role, ModuleId = module.Id, View = go,
                    LevelMin = module.Z, LevelMax = module.Z + 1,
                },
            };
        }

        /// <summary>
        /// One authored 玻璃板 / 玻璃幕墙 (plan 22 §2). The promoted `curtain-wall` prefab is one
        /// fixed 2 × 4 m panel with an uninterrupted pane, so instancing it could not honour a
        /// saved run, a `curtainHeight` override, a corner join or a fitted door's opening — and
        /// its catalogue pivot is the panel's own centre, while the source places a
        /// floor-standing curtain on the tile's **leading edge** (0.45 m off the cell centre).
        /// That missing offset is what left a 0.41 m gap between `curtain-wall-434` and the
        /// `door-glass-1-437` fitted into it.
        ///
        /// The frame and panes are therefore generated exactly as `GlassModel.ts:buildGlass`
        /// draws them: one sill, one head and two end posts around the whole run, one pane
        /// between them, the `curtainCornerJoin` end-post trim and the `curtainDoorShare` lower
        /// opening. Storey membership is the envelope midpoint band, and the record carries the
        /// measured rendered bounds instead of the raw record Z.
        /// </summary>
        bool BuildWallGlass(StationViewBuildContext context, ModuleFacts module, ModuleFacts[] station, WorldState state,
            EquipmentBatchCache batchCache) {
            var record = context.Index != null && !string.IsNullOrEmpty(module.Id)
                ? context.Index.GetModule(module.Id)
                : RecordOf(context.Document, module);
            var item = BuildWallGlassCore(context.Document, context.Index, context.Shader, context.RoleRoot(Role),
                context.Root, record, state, context.ReportUnresolved, recordNote: true, fallbackModule: module);
            state.Modules.Add(item.Built);
            if (!string.IsNullOrEmpty(module.Id)) state.ById[module.Id] = item.Built;
            if (item.Meshes != null && item.Meshes.Count > 0) {
                state.Meshes.AddRange(item.Meshes);
                if (!string.IsNullOrEmpty(module.Id)) batchCache.ProceduralMeshesById[module.Id] = item.Meshes;
            }
            state.Count++;
            context.World.RegisterModule(Role, item.Record.ModuleId, item.Record.View, item.Record.Part,
                item.Record.HasBounds ? item.Record.Bounds : (StationBox?)null,
                item.Record.LevelMin, item.Record.LevelMax, item.Record.LevelBands);
            return true;
        }

        /// <summary>
        /// Build a placement/move ghost for a 玻璃板 or 玻璃幕墙 using the exact same framed panel,
        /// leading-edge offset, corner-join trim, and fitted-door cutout geometry that
        /// <see cref="BuildWallGlassCore"/> commits to the scene.
        /// </summary>
        public static bool TryBuildGlassPreview(
            StationModuleRecord record, StationIndex index, Transform parent, Material ghostMaterial,
            out GameObject root, out List<Mesh> meshes) {
            root = null;
            meshes = null;
            if (record?.Facts == null || parent == null || ghostMaterial == null) return false;
            BuildWallGlassGeometry(index?.Document, index, record, record.Facts, parent,
                ghostMaterial, ghostMaterial, ghostMaterial, ghostMaterial, ghostMaterial, ghostMaterial,
                out root, out meshes, out _, out _, out _, out _, out _);
            if (root == null || meshes == null || meshes.Count == 0) return false;
            root.name = "ghost " + (string.IsNullOrEmpty(record.Id) ? "glass" : record.Id) + " glass";
            foreach (var r in root.GetComponentsInChildren<Renderer>(true)) {
                if (r == null) continue;
                r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                r.receiveShadows = false;
            }
            return true;
        }

        static void BuildWallGlassGeometry(
            StationDocument document, StationIndex index, StationModuleRecord record, ModuleFacts module,
            Transform parent, Material steelMat, Material capMat, Material gasketMat, Material spacerMat,
            Material outerGlassMat, Material innerGlassMat,
            out GameObject root, out List<Mesh> glassMeshes,
            out int run, out float h, out bool floorStanding, out int doorCount, out int joinedCount) {
            var spec = StationFootprints.GlassSpec(module.Config);
            run = module.Width > 0 ? module.Width : spec.W;
            floorStanding = StationFootprints.GlassStandsOnFloor(module.Config);
            // The group origin: the run's centre, on the leading edge for a floor-standing
            // curtain (`buildGlass`'s `edgeIn`) or on the cell centre for wall cladding.
            double glassAcross = (floorStanding ? GlassEdgeIn : 0) + ModulePlacement.AlignDeltaY(module);
            StationBlockAxis.RotateLocal(module.EffectiveRotation, (run - 1) * .5, glassAcross,
                out var centreX, out var centreY);
            root = new GameObject((string.IsNullOrEmpty(module.Id) ? "glass" : module.Id) + " glass");
            root.transform.SetParent(parent, false);
            float lift = floorStanding ? StationOutdoorSurfaceLift.ForIndex(index).LiftOf(module, record) : 0f;
            if (!floorStanding && ModulePlacement.TryWallFacePose(module, out var glassPos, out var glassRot)) {
                root.transform.SetPositionAndRotation(glassPos, glassRot);
            } else {
                root.transform.SetPositionAndRotation(
                    StationCoordinates.Point(new Vector3(module.X + .5f + (float)centreX, module.Y + .5f + (float)centreY, (float)module.ExactZ + 1f + lift)) + ModulePlacement.AnchorOffset(module),
                    ModulePlacement.Rotation(module));
            }

            var beams = new GlassParts();
            var caps = new GlassParts();
            var gaskets = new GlassParts();
            var spacers = new GlassParts();
            var outerPanes = new GlassParts();
            var innerPanes = new GlassParts();

            float w = run;
            // Shrink a floor-standing curtain lifted by a raised sidewalk/lawn so its top
            // always terminates at the exact integer metre `ExactZ + 1 + spec.H` and stacked
            // upper rows remain on integer-metre elevations with zero offset drift.
            h = Mathf.Max(GlassRail * 2f + .04f, spec.H - lift);
            // A short 玻璃板 sits flush against the −y wall; a floor-standing curtain sits on the leading edge.
            float across = floorStanding ? 0f : -GlassWallOffset;
            float dir = floorStanding ? -1f : 1f;
            float span = w * .5f;
            const float rail = GlassRail, post = GlassPost, depth = GlassDepth;

            (float cy, float sy) BandAcross(float t0, float t1) =>
                (across + dir * ((t0 + t1) * .5f), Mathf.Abs(t1 - t0));

            void AddVerticalMullion(float cx, float z0, float z1) {
                float length = z1 - z0;
                if (length <= 1e-4f) return;
                float cz = (z0 + z1) * .5f;
                int count = length > GlassWeldMaxSpan ? Mathf.CeilToInt(length / GlassWeldMaxSpan) : 1;
                float seg = count > 1 ? (length - GlassWeldGap * (count - 1)) / count : length;
                var beamBand = BandAcross(SecBeamBack, SecBeamFront);
                var coreBand = BandAcross(SecCoreBack, SecCoreFront);
                var plateBand = BandAcross(SecPlateBack, SecPlateFront);
                var capBand = BandAcross(SecCapBack, SecCapMullionFront);
                var weldBand = BandAcross(SecBeamBack + SecWeldBackingInset, SecCapMullionFront - SecWeldBackingInset);

                float cursor = z0;
                for (int i = 0; i < count; i++) {
                    float end = i == count - 1 ? z1 : cursor + seg;
                    float segH = end - cursor;
                    float segZ = (cursor + end) * .5f;
                    beams.AddBeam(cx, beamBand.cy, segZ, post, beamBand.sy, segH, verticalGrain: true);
                    caps.AddBeam(cx, plateBand.cy, segZ, SecPlateWidth, plateBand.sy, segH, verticalGrain: true);
                    caps.AddBeam(cx, capBand.cy, segZ, SecMullionCapWidth, capBand.sy, segH, verticalGrain: true);
                    if (i < count - 1) {
                        float gapZ = end + GlassWeldGap * .5f;
                        gaskets.AddBeam(cx, weldBand.cy, gapZ, post - SecWeldBackingInset * 2f, weldBand.sy, GlassWeldGap + .004f, verticalGrain: true);
                        cursor = end + GlassWeldGap;
                    }
                }
                gaskets.AddBeam(cx, coreBand.cy, cz, SecCoreWidth, coreBand.sy, length, verticalGrain: true);
            }

            void AddHorizontalTransom(float x0, float x1, float cz) {
                float length = x1 - x0;
                if (length <= 1e-4f) return;
                float cx = (x0 + x1) * .5f;
                int count = length > GlassWeldMaxSpan ? Mathf.CeilToInt(length / GlassWeldMaxSpan) : 1;
                float seg = count > 1 ? (length - GlassWeldGap * (count - 1)) / count : length;
                var beamBand = BandAcross(SecBeamBack, SecBeamFront);
                var coreBand = BandAcross(SecCoreBack, SecCoreFront);
                var plateBand = BandAcross(SecPlateBack, SecPlateFront);
                var capBand = BandAcross(SecCapBack, SecCapTransomFront);
                var weldBand = BandAcross(SecBeamBack + SecWeldBackingInset, SecCapTransomFront - SecWeldBackingInset);

                float cursor = x0;
                for (int i = 0; i < count; i++) {
                    float end = i == count - 1 ? x1 : cursor + seg;
                    float segW = end - cursor;
                    float segX = (cursor + end) * .5f;
                    beams.AddBeam(segX, beamBand.cy, cz, segW, beamBand.sy, rail, verticalGrain: false);
                    caps.AddBeam(segX, plateBand.cy, cz, segW, plateBand.sy, SecPlateWidth, verticalGrain: false);
                    caps.AddBeam(segX, capBand.cy, cz, segW, capBand.sy, SecTransomCapWidth, verticalGrain: false);
                    if (i < count - 1) {
                        float gapX = end + GlassWeldGap * .5f;
                        gaskets.AddBeam(gapX, weldBand.cy, cz, GlassWeldGap + .004f, weldBand.sy, rail - SecWeldBackingInset * 2f, verticalGrain: false);
                        cursor = end + GlassWeldGap;
                    }
                }
                gaskets.AddBeam(cx, coreBand.cy, cz, length, coreBand.sy, SecCoreWidth, verticalGrain: false);
            }

            void AddPerimeter(GlassParts target, float x0, float x1, float z0, float z1, float py, float psy, float lip) {
                float openW = x1 - x0;
                float openH = z1 - z0;
                float cx = (x0 + x1) * .5f;
                float cz = (z0 + z1) * .5f;
                float innerH = Mathf.Max(.005f, openH - lip * 2f);
                target.AddBeam(cx, py, z0 + lip * .5f, openW, psy, lip, verticalGrain: false);
                target.AddBeam(cx, py, z1 - lip * .5f, openW, psy, lip, verticalGrain: false);
                target.AddBeam(x0 + lip * .5f, py, cz, lip, psy, innerH, verticalGrain: true);
                target.AddBeam(x1 - lip * .5f, py, cz, lip, psy, innerH, verticalGrain: true);
            }

            void AddGlazedOpening(float x0, float x1, float z0, float z1) {
                float openW = x1 - x0;
                float openH = z1 - z0;
                if (openW <= .02f || openH <= .02f) return;
                float cx = (x0 + x1) * .5f;
                float cz = (z0 + z1) * .5f;
                float bite = Mathf.Min(SecGlassBite, Mathf.Min(openW * .1f, openH * .1f));
                float glassW = openW + bite * 2f;
                float glassH = openH + bite * 2f;

                // Double-layer IGU:
                // 1) `glass-pane` gets only the two outward-facing broad faces (+dir on outer sheet,
                //    -dir on inner sheet) with normalized [0..1] UVs so planar mirror reflection
                //    renders crisply from either side with zero double-vision ghosting.
                // 2) `glass-inner` gets the two inward cavity faces + all 4 cut-glass perimeter edges
                //    of both glass panes, giving visible double-glazing thickness and green edge depth.
                float outerOutZ = across + dir * SecOuterGlassFront;
                float outerInZ = across + dir * SecOuterGlassBack;
                float innerOutZ = across + dir * SecInnerGlassFront;
                float innerInZ = across + dir * SecInnerGlassBack;
                var ex = new Vector3(glassW, 0f, 0f);
                var ey = new Vector3(0f, glassH, 0f);
                var dirVec = new Vector3(0f, 0f, dir);

                outerPanes.AddQuadUnitUv(new Vector3(cx, cz, outerOutZ), dirVec, ex, ey);
                outerPanes.AddQuadUnitUv(new Vector3(cx, cz, innerInZ), -dirVec, ex, ey);

                innerPanes.AddQuadUnitUv(new Vector3(cx, cz, outerInZ), -dirVec, ex, ey);
                innerPanes.AddQuadUnitUv(new Vector3(cx, cz, innerOutZ), dirVec, ex, ey);
                // Perimeter cut-glass edges of both panes.
                var outerBand = BandAcross(SecOuterGlassBack, SecOuterGlassFront);
                var innerBand = BandAcross(SecInnerGlassBack, SecInnerGlassFront);
                innerPanes.AddPaneEdges(cx, outerBand.cy, cz, glassW, outerBand.sy, glassH);
                innerPanes.AddPaneEdges(cx, innerBand.cy, cz, glassW, innerBand.sy, glassH);

                // Warm-edge spacer bar inside the 18 mm air gap.
                float sw = Mathf.Min(SecSpacerWidth, Mathf.Min(openW * .25f, openH * .25f));
                var spBand = BandAcross(SecInnerGlassFront, SecOuterGlassBack);
                AddPerimeter(spacers, x0, x1, z0, z1, spBand.cy, spBand.sy, sw);

                // Interior & exterior EPDM rubber glazing gaskets.
                float lip = Mathf.Min(SecGasketLip, Mathf.Min(openW * .2f, openH * .2f));
                var gInBand = BandAcross(SecGasketInBack, SecGasketInFront);
                var gOutBand = BandAcross(SecGasketOutBack, SecGasketOutFront);
                AddPerimeter(gaskets, x0, x1, z0, z1, gInBand.cy, gInBand.sy, lip);
                AddPerimeter(gaskets, x0, x1, z0, z1, gOutBand.cy, gOutBand.sy, lip);
            }

            var joined = new HashSet<string>(StringComparer.Ordinal);
            if (floorStanding && record != null) {
                // A same-tile crossing trims the end post that would project into the other
                // panel's frame (`curtainCornerJoin`), so two curtains read as one corner.
                var glassList = index != null ? index.ModulesOfType("glass") : document?.Modules;
                if (glassList != null) {
                    for (int i = 0; i < glassList.Count; i++) {
                        var other = glassList[i];
                        if (other == null || !string.Equals(other.Type, "glass", StringComparison.Ordinal)) continue;
                        if (string.Equals(other.Id, module.Id, StringComparison.Ordinal)) continue;
                        foreach (var end in GlassCornerJoin(record, other)) joined.Add(end);
                    }
                }
            }
            float leftEndX = -span + (joined.Contains("start") ? depth : post);
            float rightEndX = span - (joined.Contains("end") ? depth : post);

            // A 门 fitted into a curtain replaces the lower doorway-sized section of that
            // panel: keep the upper glazing continuous and retain lower glazing only in the run
            // cells the door does not occupy.
            var covered = new HashSet<int>();
            var runCells = GlassCells(module, run);
            float cut = 0f;
            if (floorStanding && record != null) {
                var doorList = index != null ? index.ModulesOfType("door") : document?.Modules;
                if (doorList != null) {
                    for (int i = 0; i < doorList.Count; i++) {
                        var otherRecord = doorList[i];
                        if (otherRecord?.Facts == null || !string.Equals(otherRecord.Type, "door", StringComparison.Ordinal)) continue;
                        if (!GlassDoorShare(record, otherRecord)) continue;
                        cut = Mathf.Max(cut, (float)StationFootprints.DoorHeight(otherRecord));
                        foreach (var cell in GlassCells(otherRecord.Facts, Mathf.Max(1, otherRecord.Width))) {
                            int cellIdx = runCells.FindIndex(candidate => candidate.X == cell.X && candidate.Y == cell.Y);
                            if (cellIdx >= 0) covered.Add(cellIdx);
                        }
                    }
                }
            }
            if (covered.Count > 0 && cut > 0f) {
                cut = Mathf.Min(h, cut);
                bool hasUpperBand = cut + rail * 2f < h - 1e-4f;
                if (!joined.Contains("start")) {
                    if (!covered.Contains(0)) AddVerticalMullion(-(span - post * .5f), 0f, h);
                    else if (hasUpperBand) AddVerticalMullion(-(span - post * .5f), cut, h);
                }
                if (!joined.Contains("end")) {
                    if (!covered.Contains(run - 1)) AddVerticalMullion(span - post * .5f, 0f, h);
                    else if (hasUpperBand) AddVerticalMullion(span - post * .5f, cut, h);
                }
                if (hasUpperBand) {
                    AddHorizontalTransom(leftEndX, rightEndX, cut + rail * .5f);
                    AddHorizontalTransom(leftEndX, rightEndX, h - rail * .5f);
                    AddGlazedOpening(leftEndX, rightEndX, cut + rail, h - rail);
                }

                float sideTop = hasUpperBand ? cut : h;
                int cellIndex = 0;
                while (cellIndex < run) {
                    if (covered.Contains(cellIndex)) { cellIndex++; continue; }
                    int first = cellIndex;
                    while (cellIndex + 1 < run && !covered.Contains(cellIndex + 1)) cellIndex++;
                    int last = cellIndex;
                    float lo = first == 0 ? leftEndX : first - (w - 1) * .5f - .5f;
                    float hi = last == run - 1 ? rightEndX : last - (w - 1) * .5f + .5f;
                    AddHorizontalTransom(lo, hi, rail * .5f);
                    AddHorizontalTransom(lo, hi, sideTop - rail * .5f);
                    AddGlazedOpening(lo, hi, rail, sideTop - rail);
                    cellIndex++;
                }
            } else {
                if (!joined.Contains("start")) AddVerticalMullion(-(span - post * .5f), 0f, h);
                if (!joined.Contains("end")) AddVerticalMullion(span - post * .5f, 0f, h);
                AddHorizontalTransom(leftEndX, rightEndX, rail * .5f);
                AddHorizontalTransom(leftEndX, rightEndX, h - rail * .5f);
                AddGlazedOpening(leftEndX, rightEndX, rail, h - rail);
            }

            glassMeshes = new List<Mesh>(6);
            beams.Emit(root.transform, glassMeshes, "glass-posts", steelMat);
            caps.Emit(root.transform, glassMeshes, "glass-frame", capMat);
            gaskets.Emit(root.transform, glassMeshes, "glass-gasket", gasketMat);
            spacers.Emit(root.transform, glassMeshes, "glass-spacer", spacerMat);
            outerPanes.Emit(root.transform, glassMeshes, "glass-pane", outerGlassMat);
            innerPanes.Emit(root.transform, glassMeshes, "glass-inner", innerGlassMat);
            doorCount = covered.Count;
            joinedCount = joined.Count;
        }

        static void EnsureArchitecturalGlazing(WorldState state, StationMaterials materials) {
            if (state.ArchitecturalGlass != null || materials == null) return;
            var fallbackGlass = materials[StationMaterials.Glass].shader;
            var fallbackSteel = materials[StationMaterials.Steel].shader;
            state.ArchitecturalGlass = StationGlazing.Pane(fallbackGlass, "architectural glass", .26f);
            state.GlazingSteel = StationGlazing.Steel(fallbackSteel, "glazing posts", StationMaterials.Colours[StationMaterials.Steel]);
            state.CurtainGlassOuter = StationGlazing.CurtainPaneOuter(fallbackGlass, "curtain glass outer");
            state.CurtainGlassInner = StationGlazing.CurtainPaneInner(fallbackGlass, "curtain glass inner");
            state.CurtainSteel = StationGlazing.CurtainSteel(fallbackSteel, "curtain structural steel");
            state.CurtainCap = StationGlazing.CurtainCap(fallbackSteel, "curtain anodized cap");
            state.CurtainGasket = StationGlazing.CurtainGasket(fallbackSteel, "curtain epdm gasket");
            state.CurtainSpacer = StationGlazing.CurtainSpacer(fallbackSteel, "curtain igu spacer");
            state.MirrorGlass = StationGlazing.Mirror(fallbackGlass, "wall mirror glass");
            state.Materials.Add(state.ArchitecturalGlass);
            state.Materials.Add(state.GlazingSteel);
            state.Materials.Add(state.CurtainGlassOuter);
            state.Materials.Add(state.CurtainGlassInner);
            state.Materials.Add(state.CurtainSteel);
            state.Materials.Add(state.CurtainCap);
            state.Materials.Add(state.CurtainGasket);
            state.Materials.Add(state.CurtainSpacer);
            state.Materials.Add(state.MirrorGlass);
        }

        const float MirrorDepth = .032f;
        const float MirrorBackingDepth = .020f;
        const float MirrorBorder = .012f;
        const float MirrorRimDepth = .018f;

        bool BuildWallFixture(StationViewBuildContext context, ModuleFacts module, WorldState state,
            EquipmentBatchCache batchCache) {
            var record = context.Index != null && !string.IsNullOrEmpty(module.Id)
                ? context.Index.GetModule(module.Id)
                : RecordOf(context.Document, module);
            var item = BuildWallFixtureCore(context.Document, context.Shader, context.RoleRoot(Role),
                context.Root, record, state, context.ReportUnresolved, fallbackModule: module);
            state.Modules.Add(item.Built);
            if (!string.IsNullOrEmpty(module.Id)) state.ById[module.Id] = item.Built;
            if (item.Meshes != null && item.Meshes.Count > 0) {
                state.Meshes.AddRange(item.Meshes);
                if (!string.IsNullOrEmpty(module.Id)) batchCache.ProceduralMeshesById[module.Id] = item.Meshes;
            }
            state.Count++;
            context.World.RegisterModule(Role, item.Record.ModuleId, item.Record.View, item.Record.Part,
                item.Record.HasBounds ? item.Record.Bounds : (StationBox?)null,
                item.Record.LevelMin, item.Record.LevelMax, item.Record.LevelBands);
            return true;
        }

        public static bool TryBuildMirrorPreview(
            StationModuleRecord record, Transform parent, Material ghostMaterial,
            out GameObject root, out List<Mesh> meshes) =>
            TryBuildWallFixturePreview(record, parent, ghostMaterial, out root, out meshes);

        public static bool TryBuildWallFixturePreview(
            StationModuleRecord record, Transform parent, Material ghostMaterial,
            out GameObject root, out List<Mesh> meshes) {
            root = null;
            meshes = null;
            if (record?.Facts == null || parent == null || ghostMaterial == null) return false;
            if (StationFootprints.IsWallLight(record.Type, record.Config))
                BuildWallLight(record.Facts, parent, ghostMaterial, ghostMaterial, ghostMaterial, out root, out meshes);
            else if (record.Type == "exit-light")
                BuildExitLight(record.Facts, parent, ghostMaterial, ghostMaterial, ghostMaterial, out root, out meshes, out _);
            else
                BuildWallMirrorGeometry(record.Facts, parent, ghostMaterial, ghostMaterial, ghostMaterial,
                    out root, out meshes, out _);
            if (root == null || meshes == null || meshes.Count == 0) return false;
            root.name = "ghost " + record.Id + " " + record.Type;
            foreach (var r in root.GetComponentsInChildren<Renderer>(true)) {
                if (r == null) continue;
                r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                r.receiveShadows = false;
            }
            return true;
        }

        static void BuildWallLight(ModuleFacts module, Transform parent, Material steel, Material body,
            Material lens, out GameObject root, out List<Mesh> meshes) {
            root = new GameObject(module.Id + " light-" + module.Config.Text("variant"));
            root.transform.SetParent(parent, false);
            if (ModulePlacement.TryWallFacePose(module, out var lightPos, out var lightRot)) {
                root.transform.SetPositionAndRotation(lightPos, lightRot);
            } else {
                root.transform.SetPositionAndRotation(
                    StationCoordinates.FloorTop(module.X, module.Y, module.ExactZ) + ModulePlacement.AnchorOffset(module),
                    ModulePlacement.Rotation(module));
            }
            meshes = new List<Mesh>();
            var mount = new StructureParts();
            var head = new StructureParts();
            var pivot = new GameObject("lamp head").transform;
            pivot.SetParent(root.transform, false);
            bool spot = module.Config.Text("variant") == "spot";
            pivot.localPosition = StationBulbLights.WallHeadPosition(spot);
            pivot.localRotation = StationBulbLights.WallHeadRotation(spot);
            if (spot) {
                mount.CylinderAxis(body, 0, -.46f, .5f, .155f, .08f, 1, 32);
                mount.CylinderAxis(steel, 0, -.418f, .5f, .131f, .006f, 1, 32);
                mount.CylinderAxis(body, 0, -.412f, .5f, .126f, .008f, 1, 32);
                for (int side = -1; side <= 1; side += 2) {
                    mount.RotatedXBox(body, side * .101f, -.328f, .542f, .018f, .18f, .045f, 0);
                    mount.CylinderAxis(steel, side * .113f, -.253f, .542f, .014f, .009f, 0, 12);
                }
                head.CylinderAxis(body, 0, 0, 0, .098f, .27f, 1, 32);
                head.CylinderAxis(steel, 0, .138f, 0, .094f, .008f, 1, 32);
                head.CylinderAxis(lens, 0, .144f, 0, .081f, .006f, 1, 32);
            } else {
                mount.RotatedXBox(body, 0, -.478f, .5f, .32f, .044f, .205f, 0);
                mount.RotatedXBox(body, 0, -.4445f, .53f, .295f, .035f, .135f, 0);
                head.RotatedXBox(body, 0, 0, 0, .31f, .048f, .175f, 0);
                head.RotatedXBox(steel, 0, .0265f, 0, .287f, .006f, .1505f, 0);
                head.RotatedXBox(lens, 0, .0345f, 0, .2735f, .011f, .138f, 0);
                for (int i = -8; i <= 8; i++)
                    head.RotatedXBox(steel, i * .015f, .0405f, 0, .001f, .0015f, .134f, 0);
            }
            mount.Emit(root.transform, meshes, "lamp mount");
            head.Emit(pivot, meshes, "lamp head");
        }

        static void BuildExitLight(
            ModuleFacts module, Transform parent, Material steel, Material dark, Material faceMat,
            out GameObject root, out List<Mesh> meshes, out float h) {
            var variant = StationFootprints.ExitLightVariant(module.Config);
            bool wall = StationFootprints.IsWallExitLight(module.Type, module.Config);
            root = new GameObject((string.IsNullOrEmpty(module.Id) ? "exit-light" : module.Id) + " exit-light-" + variant);
            root.transform.SetParent(parent, false);
            meshes = new List<Mesh>();

            if (wall) {
                h = 1f;
                if (ModulePlacement.TryWallFacePose(module, out var pos, out var rot)) {
                    root.transform.SetPositionAndRotation(pos, rot);
                } else {
                    root.transform.SetPositionAndRotation(
                        StationCoordinates.FloorTop(module.X, module.Y, module.ExactZ) + ModulePlacement.AnchorOffset(module),
                        ModulePlacement.Rotation(module));
                }

                float w = (float)StationFootprints.ExitLightWallWidth;
                float sh = (float)StationFootprints.ExitLightWallHeight;
                float depth = (float)StationFootprints.ExitLightWallDepth;
                float cz = (float)StationFootprints.ExitLightWallCenterZ;
                const float wallY = -0.5f;
                const float bezelW = 0.011f;
                float bodyDepth = depth - 0.004f;

                var body = new StructureParts();
                body.RotatedXBox(steel, 0f, wallY + bodyDepth * 0.5f, cz, w, bodyDepth, sh, 0f);
                body.RotatedXBox(dark, 0f, wallY + bodyDepth + 0.001f, cz, w - bezelW * 2f, 0.004f, sh - bezelW * 2f, 0f);
                body.Emit(root.transform, meshes, "exit-light-housing");

                var face = new GlassParts();
                float faceW = w - bezelW * 2.4f;
                float faceH = sh - bezelW * 2.4f;
                face.AddQuadUnitUv(
                    new Vector3(0f, cz, wallY + depth),
                    Vector3.forward,
                    new Vector3(-faceW, 0f, 0f),
                    new Vector3(0f, faceH, 0f));
                face.Emit(root.transform, meshes, "exit-light-face", faceMat);
                var faceTf = root.transform.Find("exit-light-face");
                if (faceTf != null && faceTf.TryGetComponent<MeshRenderer>(out var faceRenderer)) {
                    faceRenderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                    faceRenderer.receiveShadows = false;
                }
                return;
            }

            // Ground-mounted flush circular indicator
            float r = (float)StationFootprints.ExitLightFloorRadius;
            float ir = (float)StationFootprints.ExitLightFloorInnerRadius;
            float fh = (float)StationFootprints.ExitLightFloorHeight;
            h = fh;
            root.transform.SetPositionAndRotation(
                StationCoordinates.FloorTop(module.X, module.Y, module.ExactZ) + ModulePlacement.AnchorOffset(module),
                ModulePlacement.Rotation(module));

            var discBody = new StructureParts();
            discBody.CylinderAxis(steel, 0f, 0f, fh * 0.375f, r, fh * 0.75f, 2, 24);
            discBody.CylinderAxis(dark, 0f, 0f, fh * 0.78f, ir + 0.005f, fh * 0.16f, 2, 24);
            discBody.Emit(root.transform, meshes, "exit-light-bezel");

            var lensMesh = BuildHorizontalDiscMesh(ir, fh, 24);
            meshes.Add(lensMesh);
            var lensGo = new GameObject("exit-light-lens");
            lensGo.transform.SetParent(root.transform, false);
            lensGo.AddComponent<MeshFilter>().sharedMesh = lensMesh;
            var lensRenderer = lensGo.AddComponent<MeshRenderer>();
            lensRenderer.sharedMaterial = faceMat;
            lensRenderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            lensRenderer.receiveShadows = false;
        }

        static Mesh BuildHorizontalDiscMesh(float radius, float y, int segments) {
            int segs = Mathf.Max(8, segments);
            var verts = new Vector3[segs + 1];
            var normals = new Vector3[segs + 1];
            var uvs = new Vector2[segs + 1];
            var tris = new int[segs * 3];
            verts[0] = new Vector3(0f, y, 0f);
            normals[0] = Vector3.up;
            uvs[0] = new Vector2(0.5f, 0.5f);
            for (int i = 0; i < segs; i++) {
                float a = (i / (float)segs) * Mathf.PI * 2f;
                float c = Mathf.Cos(a);
                float s = Mathf.Sin(a);
                verts[i + 1] = new Vector3(c * radius, y, s * radius);
                normals[i + 1] = Vector3.up;
                uvs[i + 1] = new Vector2(0.5f + 0.5f * c, 0.5f + 0.5f * s);
                int next = (i + 1) % segs;
                tris[i * 3] = 0;
                tris[i * 3 + 1] = next + 1;
                tris[i * 3 + 2] = i + 1;
            }
            var mesh = new Mesh { name = "exit-light-floor-lens" };
            mesh.vertices = verts;
            mesh.normals = normals;
            mesh.uv = uvs;
            mesh.triangles = tris;
            mesh.RecalculateBounds();
            return mesh;
        }

        static void BuildWallMirrorGeometry(
            ModuleFacts module, Transform parent, Material frameMat, Material backingMat, Material mirrorMat,
            out GameObject root, out List<Mesh> mirrorMeshes, out float h) {
            int widthCells = StationFootprints.MirrorSpan(module.Width);
            int heightCells = StationFootprints.MirrorHeight(module.Config);
            float w = widthCells;
            h = heightCells;

            StationBlockAxis.RotateLocal(module.EffectiveRotation, (widthCells - 1) * .5, 0,
                out var centreX, out var centreY);
            root = new GameObject((string.IsNullOrEmpty(module.Id) ? "mirror" : module.Id) + " mirror");
            root.transform.SetParent(parent, false);
            if (ModulePlacement.TryWallFacePose(module, out var mirrorPos, out var mirrorRot)) {
                root.transform.SetPositionAndRotation(mirrorPos, mirrorRot);
            } else {
                root.transform.SetPositionAndRotation(
                    StationCoordinates.Point(new Vector3(module.X + .5f + (float)centreX, module.Y + .5f + (float)centreY, (float)module.ExactZ + 1f)) + ModulePlacement.AnchorOffset(module),
                    ModulePlacement.Rotation(module));
            }

            var backing = new GlassParts();
            var frame = new GlassParts();
            var glass = new GlassParts();

            const float wallY = -.5f;
            float backInset = .022f;
            float backW = Mathf.Max(.05f, w - backInset * 2f);
            float backH = Mathf.Max(.05f, h - backInset * 2f);
            backing.AddBeam(0f, wallY + MirrorBackingDepth * .5f, h * .5f, backW, MirrorBackingDepth, backH, verticalGrain: false);

            float cleatW = Mathf.Max(.24f, w - .16f);
            float cleatLow = Mathf.Max(.10f, h * .22f);
            float cleatHigh = Mathf.Min(h - .10f, h * .78f);
            backing.AddBeam(0f, wallY + .006f, cleatLow, cleatW, .012f, .042f, verticalGrain: false);
            backing.AddBeam(0f, wallY + .006f, cleatHigh, cleatW, .012f, .042f, verticalGrain: false);

            // Slim brushed metallic outer perimeter bezel spanning exact w × h (zero internal mullions).
            float rimCy = wallY + MirrorDepth - MirrorRimDepth * .5f;
            float innerH = Mathf.Max(.02f, h - MirrorBorder * 2f);
            frame.AddBeam(0f, rimCy, MirrorBorder * .5f, w, MirrorRimDepth, MirrorBorder, verticalGrain: false);
            frame.AddBeam(0f, rimCy, h - MirrorBorder * .5f, w, MirrorRimDepth, MirrorBorder, verticalGrain: false);
            frame.AddBeam(-(w * .5f - MirrorBorder * .5f), rimCy, h * .5f, MirrorBorder, MirrorRimDepth, innerH, verticalGrain: true);
            frame.AddBeam(w * .5f - MirrorBorder * .5f, rimCy, h * .5f, MirrorBorder, MirrorRimDepth, innerH, verticalGrain: true);

            // Uninterrupted silvered mirror glass front face facing local +Z (into the room).
            float paneW = Mathf.Max(.02f, w - MirrorBorder * 2f);
            float paneH = innerH;
            float glassFrontZ = wallY + MirrorDepth - .002f;
            glass.AddQuadUnitUv(new Vector3(0f, h * .5f, glassFrontZ), Vector3.forward,
                new Vector3(paneW, 0f, 0f), new Vector3(0f, paneH, 0f));

            mirrorMeshes = new List<Mesh>(3);
            backing.Emit(root.transform, mirrorMeshes, "mirror-backing", backingMat);
            frame.Emit(root.transform, mirrorMeshes, "mirror-frame", frameMat);
            glass.Emit(root.transform, mirrorMeshes, "mirror-glass", mirrorMat);
            var glassTf = root.transform.Find("mirror-glass");
            if (glassTf != null && glassTf.TryGetComponent<MeshRenderer>(out var glassRenderer)) {
                glassRenderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            }
        }

        StagedProceduralItem BuildWallFixtureCore(
            StationDocument document, Shader shader, Transform parent, Transform worldRoot,
            StationModuleRecord record, WorldState state,
            Action<string, string, string, string> reportUnresolved,
            ModuleFacts fallbackModule = null) {
            var module = record?.Facts ?? fallbackModule;
            var materials = Palette(shader, state);
            GameObject root;
            List<Mesh> meshes;
            float h = 1f;
            if (StationFootprints.IsWallLight(module.Type, module.Config)) {
                BuildWallLight(module, parent, Mat(materials, StationMaterials.Steel),
                    Mat(materials, StationMaterials.Dark), StationBulbMaterials.TunnelLamp, out root, out meshes);
            } else if (module.Type == "exit-light") {
                var variant = StationFootprints.ExitLightVariant(module.Config);
                BuildExitLight(module, parent, Mat(materials, StationMaterials.Steel),
                    Mat(materials, StationMaterials.Dark), StationExitLightArtwork.MaterialFor(variant),
                    out root, out meshes, out h);
            } else {
                EnsureArchitecturalGlazing(state, materials);
                BuildWallMirrorGeometry(module, parent,
                    state.CurtainSteel ?? Mat(materials, StationMaterials.Steel),
                    state.CurtainGasket ?? Mat(materials, StationMaterials.Dark),
                    state.MirrorGlass ?? Mat(materials, StationMaterials.Glass),
                    out root, out meshes, out h);
            }

            var built = new BuiltModule { ModuleId = module.Id, Type = module.Type, View = root, Key = "generated:" + module.Type };
            var grid = StationLevelGrid.FromDocument(document);
            if (!TryDocumentBounds(root.transform, worldRoot, out var bounds)) {
                double midZ = module.ExactZ + 1 + h * .5;
                int fallbackBand = module.Z < 0 ? grid.Band(midZ) : StationModuleLevels.Band(grid, midZ);
                reportUnresolved("wall-fixture-bounds-missing", module.Type, module.Id,
                    "the generated wall fixture has no readable mesh bounds; membership uses the authored envelope.");
                return new StagedProceduralItem {
                    Built = built,
                    Record = new StationViewRecord {
                        Role = Role, ModuleId = module.Id, Part = "wall-" + module.Type, View = root,
                        HasBounds = false, LevelMin = fallbackBand, LevelMax = fallbackBand,
                        LevelBands = new[] { fallbackBand },
                    },
                    Meshes = meshes,
                };
            }
            double fixtureMid = (bounds.Z0 + bounds.Z1) * .5;
            int band = module.Z < 0 ? grid.Band(fixtureMid) : StationModuleLevels.Band(grid, fixtureMid);
            return new StagedProceduralItem {
                Built = built,
                Record = new StationViewRecord {
                    Role = Role, ModuleId = module.Id, Part = "wall-" + module.Type, View = root,
                    Bounds = bounds, HasBounds = true, LevelMin = band, LevelMax = band,
                    LevelBands = new[] { band },
                },
                Meshes = meshes,
            };
        }

        StagedProceduralItem BuildWallGlassCore(
            StationDocument document, StationIndex index, Shader shader,
            Transform parent, Transform worldRoot, StationModuleRecord record, WorldState state,
            Action<string, string, string, string> reportUnresolved, bool recordNote,
            ModuleFacts fallbackModule = null) {
            var module = record?.Facts ?? fallbackModule;
            var materials = Palette(shader, state);
            EnsureArchitecturalGlazing(state, materials);
            BuildWallGlassGeometry(document, index, record, module, parent,
                state.CurtainSteel ?? Mat(materials, StationMaterials.Steel),
                state.CurtainCap ?? Mat(materials, StationMaterials.Dark),
                state.CurtainGasket ?? Mat(materials, StationMaterials.Dark),
                state.CurtainSpacer ?? Mat(materials, StationMaterials.Dark),
                state.CurtainGlassOuter ?? Mat(materials, StationMaterials.Glass),
                state.CurtainGlassInner ?? Mat(materials, StationMaterials.Glass),
                out var root, out var glassMeshes, out int run, out float h, out bool floorStanding, out int doorCount, out int joinedCount);

            var built = new BuiltModule { ModuleId = module.Id, Type = module.Type, View = root, Key = "generated:glass" };
            var grid = StationLevelGrid.FromDocument(document);
            if (!TryDocumentBounds(root.transform, worldRoot, out var bounds)) {
                double midZ = module.Z + 1 + h * .5;
                int fallbackBand = module.Z < 0 ? grid.Band(midZ) : StationModuleLevels.Band(grid, midZ);
                reportUnresolved("glass-bounds-missing", module.Type, module.Id,
                    "the generated curtain has no readable mesh bounds; membership uses the authored envelope.");
                return new StagedProceduralItem {
                    Built = built,
                    Record = new StationViewRecord {
                        Role = Role, ModuleId = module.Id, Part = "wall-glass", View = root,
                        HasBounds = false, LevelMin = fallbackBand, LevelMax = fallbackBand,
                        LevelBands = new[] { fallbackBand },
                    },
                    Meshes = glassMeshes,
                };
            }
            double glassMid = (bounds.Z0 + bounds.Z1) * .5;
            int band = module.Z < 0 ? grid.Band(glassMid) : StationModuleLevels.Band(grid, glassMid);
            if (recordNote) {
                glassNotes.Add(module.Id + " run=" + run + " height=" + h.ToString("0.##", CultureInfo.InvariantCulture) +
                    " mount=" + (floorStanding ? "floor-edge" : "wall") + " doors=" + doorCount +
                    " joined=" + joinedCount);
            }
            return new StagedProceduralItem {
                Built = built,
                Record = new StationViewRecord {
                    Role = Role, ModuleId = module.Id, Part = "wall-glass", View = root,
                    Bounds = bounds, HasBounds = true, LevelMin = band, LevelMax = band,
                    LevelBands = new[] { band },
                },
                Meshes = glassMeshes,
            };
        }

        /* ---------------------------------------------------------- curtain kit */

        /// <summary>`GLASS_FRAME.depth` — total 3D structural frame + IGU + cap depth.</summary>
        const float GlassDepth = .14f;
        /// <summary>`GLASS_FRAME.rail` — structural transom height.</summary>
        const float GlassRail = .096f;
        /// <summary>`GLASS_FRAME.post` — structural vertical mullion width.</summary>
        const float GlassPost = .096f;
        /// <summary>`GLASS_FRAME.weldMaxSpan` — maximum beam length before inserting a weld gap.</summary>
        const float GlassWeldMaxSpan = 1.35f;
        /// <summary>`GLASS_FRAME.weldGap` — recessed dark welding/expansion seam width.</summary>
        const float GlassWeldGap = .012f;
        /// <summary>`GlassModel.ts`'s `WALL_OFFSET` (`0.5 - depth / 2`).</summary>
        const float GlassWallOffset = .5f - GlassDepth * .5f;
        /// <summary>`GLASS_FRAME.depth / 2 − 0.5`: a floor-standing panel's tile edge.</summary>
        const float GlassEdgeIn = GlassDepth * .5f - .5f;

        // Cross-section constants matching `GlassModel.ts:SECTION` 1:1.
        const float SecBeamBack = -.070f, SecBeamFront = -.002f;
        const float SecCoreBack = -.002f, SecCoreFront = .044f;
        const float SecGasketInBack = -.004f, SecGasketInFront = .003f;
        const float SecInnerGlassBack = .003f, SecInnerGlassFront = .011f;
        const float SecOuterGlassBack = .029f, SecOuterGlassFront = .037f;
        const float SecGasketOutBack = .037f, SecGasketOutFront = .044f;
        const float SecPlateBack = .044f, SecPlateFront = .054f;
        const float SecCapBack = .054f, SecCapMullionFront = .070f, SecCapTransomFront = .068f;
        const float SecCoreWidth = .078f, SecPlateWidth = .084f;
        const float SecMullionCapWidth = .070f, SecTransomCapWidth = .068f;
        const float SecGasketLip = .014f, SecSpacerWidth = .016f, SecGlassBite = .012f, SecWeldBackingInset = .006f;

        /// <summary>Accumulated curtain members in the module's own local frame.</summary>
        sealed class GlassParts {
            public readonly List<Vector3> Vertices = new List<Vector3>();
            public readonly List<int> Triangles = new List<int>();
            public readonly List<Vector2> Uvs = new List<Vector2>();

            /// <summary>
            /// One 3D beam/member box with physical metric UVs oriented strictly along the
            /// extrusion axis (`V` along `up` for vertical mullions, `V` along `x` for horizontal
            /// transoms) so repeating brushed textures never stretch at any size.
            /// </summary>
            public void AddBeam(float x, float across, float up, float sx, float sy, float sz, bool verticalGrain) {
                if (sx <= 1e-5f || sy <= 1e-5f || sz <= 1e-5f) return;
                // Source (along, across, up) → Unity local (along, up, across).
                var centre = new Vector3(x, up, across);
                var ex = new Vector3(sx, 0f, 0f);
                var ey = new Vector3(0f, sz, 0f);
                var ez = new Vector3(0f, 0f, sy);
                if (verticalGrain) {
                    BoxFaces.AppendFaceUv(Vertices, Triangles, Uvs, centre, ex, ez, ey);
                    BoxFaces.AppendFaceUv(Vertices, Triangles, Uvs, centre, -ex, ez, ey);
                    BoxFaces.AppendFaceUv(Vertices, Triangles, Uvs, centre, ez, ex, ey);
                    BoxFaces.AppendFaceUv(Vertices, Triangles, Uvs, centre, -ez, ex, ey);
                    BoxFaces.AppendFaceUv(Vertices, Triangles, Uvs, centre, ey, ex, ez);
                    BoxFaces.AppendFaceUv(Vertices, Triangles, Uvs, centre, -ey, ex, ez);
                } else {
                    BoxFaces.AppendFaceUv(Vertices, Triangles, Uvs, centre, ez, ey, ex);
                    BoxFaces.AppendFaceUv(Vertices, Triangles, Uvs, centre, -ez, ey, ex);
                    BoxFaces.AppendFaceUv(Vertices, Triangles, Uvs, centre, ey, ez, ex);
                    BoxFaces.AppendFaceUv(Vertices, Triangles, Uvs, centre, -ey, ez, ex);
                    BoxFaces.AppendFaceUv(Vertices, Triangles, Uvs, centre, ex, ez, ey);
                    BoxFaces.AppendFaceUv(Vertices, Triangles, Uvs, centre, -ex, ez, ey);
                }
            }

            /// <summary>One outward-wound glass face with normalized [0..1]×[0..1] per-pane UVs.</summary>
            public void AddQuadUnitUv(Vector3 centre, Vector3 outwardNormal, Vector3 a, Vector3 b) {
                var p0 = centre - a * .5f - b * .5f;
                var p1 = centre + a * .5f - b * .5f;
                var p2 = centre + a * .5f + b * .5f;
                var p3 = centre - a * .5f + b * .5f;
                int start = Vertices.Count;
                Vertices.Add(p0);
                Vertices.Add(p1);
                Vertices.Add(p2);
                Vertices.Add(p3);
                Uvs.Add(new Vector2(0f, 0f));
                Uvs.Add(new Vector2(1f, 0f));
                Uvs.Add(new Vector2(1f, 1f));
                Uvs.Add(new Vector2(0f, 1f));
                bool flipped = Vector3.Dot(Vector3.Cross(p1 - p0, p2 - p0), outwardNormal) < 0f;
                if (flipped) {
                    Triangles.Add(start); Triangles.Add(start + 2); Triangles.Add(start + 1);
                    Triangles.Add(start); Triangles.Add(start + 3); Triangles.Add(start + 2);
                } else {
                    Triangles.Add(start); Triangles.Add(start + 1); Triangles.Add(start + 2);
                    Triangles.Add(start); Triangles.Add(start + 2); Triangles.Add(start + 3);
                }
            }

            /// <summary>The four narrow perimeter cut-glass edges of one glass sheet.</summary>
            public void AddPaneEdges(float x, float across, float up, float sx, float sy, float sz) {
                if (sx <= 1e-5f || sy <= 1e-5f || sz <= 1e-5f) return;
                var centre = new Vector3(x, up, across);
                var ex = new Vector3(sx, 0f, 0f);
                var ey = new Vector3(0f, sz, 0f);
                var ez = new Vector3(0f, 0f, sy);
                AddQuadUnitUv(centre + ex * .5f, ex, ez, ey);
                AddQuadUnitUv(centre - ex * .5f, -ex, ez, ey);
                AddQuadUnitUv(centre + ey * .5f, ey, ex, ez);
                AddQuadUnitUv(centre - ey * .5f, -ey, ex, ez);
            }

            public void Emit(Transform parent, List<Mesh> owned, string name, Material material) {
                if (Vertices.Count == 0 || !material) return;
                var mesh = new Mesh { name = name };
                mesh.SetVertices(Vertices);
                mesh.SetTriangles(Triangles, 0);
                mesh.SetUVs(0, Uvs);
                mesh.RecalculateNormals();
                mesh.RecalculateBounds();
                var part = new GameObject(name, typeof(MeshFilter), typeof(MeshRenderer));
                part.transform.SetParent(parent, false);
                part.GetComponent<MeshFilter>().sharedMesh = mesh;
                part.GetComponent<MeshRenderer>().sharedMaterial = material;
                owned.Add(mesh);
            }
        }

        /// <summary>Per-curtain composition notes, one per saved glass module.</summary>
        public List<string> GlassNotes => glassNotes;
        readonly List<string> glassNotes = new List<string>();

        /// <summary>`glassCells`: the run's own cells, marched the way the model draws it.</summary>
        static List<StationPoint> GlassCells(ModuleFacts module, int width) {
            int count = Mathf.Max(1, width);
            var cells = new List<StationPoint>(count);
            for (int i = 0; i < count; i++) {
                StationFootprints.RotateLocal(module.Rotation, i, 0, out var dx, out var dy);
                StationBlockAxis.AxisStep(module.X, module.Y, module.Z, module.Axis,
                    (int)Math.Round(dx), (int)Math.Round(dy), out int cx, out int cy);
                cells.Add(new StationPoint(cx, cy, module.Z));
            }
            return cells;
        }

        static int GlassRun(StationModuleRecord record) =>
            record.Width > 0 ? record.Width : StationFootprints.GlassSpec(record.Config).W;

        /// <summary>`curtainShareCrossTile`: two floor-standing curtains on opposite sides of one tile.</summary>
        static bool GlassCrossTile(StationModuleRecord a, StationModuleRecord b) {
            if (a == null || b == null) return false;
            if (a.Z != b.Z || a.Axis != b.Axis || StationFootprints.NormRot(a.Rotation) == StationFootprints.NormRot(b.Rotation)) return false;
            if (!StationFootprints.GlassStandsOnFloor(a.Config) || !StationFootprints.GlassStandsOnFloor(b.Config)) return false;
            var cellsA = GlassCells(a.Facts, GlassRun(a));
            var cellsB = GlassCells(b.Facts, GlassRun(b));
            foreach (var cell in cellsA)
                foreach (var other in cellsB)
                    if (cell.X == other.X && cell.Y == other.Y) return true;
            return false;
        }

        /// <summary>
        /// `curtainCornerJoin`: the ends of <paramref name="a"/> whose end-post centre falls
        /// inside <paramref name="b"/>'s own envelope, so the corner's post is drawn once.
        /// </summary>
        static List<string> GlassCornerJoin(StationModuleRecord a, StationModuleRecord b) {
            var ends = new List<string>();
            if (!GlassCrossTile(a, b)) return ends;
            if (!StationFootprints.TryClearance(b, out var other, out _) || other.IsEmpty) return ends;
            int width = GlassRun(a);
            double ox0 = a.HasRailOffset ? a.RailOffsetX : 0d;
            double oy0 = a.HasRailOffset ? a.RailOffsetY : 0d;
            foreach (var end in new[] { "start", "end" }) {
                float endX = end == "start" ? -(width * .5f - GlassPost * .5f) : width * .5f - GlassPost * .5f;
                StationBlockAxis.RotateLocal(a.EffectiveRotation, (width - 1) * .5 + endX, GlassDepth * .5 - .5, out var rx, out var ry);
                double x = a.X + .5 + ox0 + rx, y = a.Y + .5 + oy0 + ry;
                if (other.HasObb) {
                    double dx = x - other.ObbCx, dy = y - other.ObbCy;
                    double lx = dx * other.ObbUx + dy * other.ObbUy;
                    double ly = -dx * other.ObbUy + dy * other.ObbUx;
                    if (Math.Abs(lx) > other.ObbHw + 1e-6 || Math.Abs(ly) > other.ObbHd + 1e-6) continue;
                } else {
                    if (x < other.X0 || x >= other.X1 || y < other.Y0 || y >= other.Y1) continue;
                }
                ends.Add(end);
            }
            return ends;
        }

        /// <summary>
        /// `curtainDoorShare`: a 门 fitted into a floor-standing curtain — same storey, same
        /// plane, wholly inside the curtain's run.
        /// </summary>
        static bool GlassDoorShare(StationModuleRecord glass, StationModuleRecord door) {
            if (glass == null || door == null) return false;
            if (glass.Z != door.Z || glass.Axis != door.Axis) return false;
            if (StationFootprints.NormRot(glass.Rotation) != StationFootprints.NormRot(door.Rotation)) return false;
            if (!StationFootprints.GlassStandsOnFloor(glass.Config)) return false;
            if (StationFootprints.DoorHeightCells(door.Config) > StationFootprints.GlassSpec(glass.Config).H) return false;
            var wall = new HashSet<string>(StringComparer.Ordinal);
            foreach (var cell in GlassCells(glass.Facts, GlassRun(glass))) wall.Add(cell.X + "," + cell.Y);
            foreach (var cell in GlassCells(door.Facts, Mathf.Max(1, door.Width)))
                if (!wall.Contains(cell.X + "," + cell.Y)) return false;
            return true;
        }

        /// <summary>The parsed record behind a built module, by id and then by cell (fallback when no index is bound).</summary>
        static StationModuleRecord RecordOf(StationDocument document, ModuleFacts module) {
            if (document == null || module == null) return null;
            var modules = document.Modules;
            for (int i = 0; i < modules.Count; i++) {
                var record = modules[i];
                if (record?.Facts == null) continue;
                if (!string.IsNullOrEmpty(module.Id) && string.Equals(record.Facts.Id, module.Id, StringComparison.Ordinal))
                    return record;
            }
            for (int i = 0; i < modules.Count; i++) {
                var record = modules[i];
                if (record?.Facts == null) continue;
                if (record.Facts.X == module.X && record.Facts.Y == module.Y && record.Facts.Z == module.Z &&
                    string.Equals(record.Facts.Type, module.Type, StringComparison.Ordinal)) return record;
            }
            return null;
        }

        /// <summary>This world's palette, minted once and owned by the world.</summary>
        static StationMaterials Palette(Shader worldShader, WorldState state) {
            if (state.Palette != null) return state.Palette;
            var shader = worldShader != null ? worldShader : Shader.Find("Universal Render Pipeline/Lit");
            if (!shader) return null;
            state.Palette = new StationMaterials(shader);
            for (int slot = 0; slot < StationMaterials.Colours.Length; slot++) state.Materials.Add(state.Palette[slot]);
            return state.Palette;
        }

        /// <summary>A palette slot, or the shared fallback when this world has no shader.</summary>
        static Material Mat(StationMaterials materials, int slot) =>
            materials != null ? materials[slot] : VerticalModuleViews.DefaultMaterial(slot);
    }

    /// <summary>
    /// Live display families: `billboard` (97), `tv` (14), `clock` (12), `calligraphy` (8),
    /// `monitor` (5) and `linemap` (4). Each is a catalogue prefab whose screen is painted by
    /// the sign/texture pipeline; this renderer owns the mounted board so the sign renderer
    /// keeps only its own signs (`sign`).
    ///
    /// **Hung displays take the mount resolver.** `tv`, `clock` and a ceiling `monitor`
    /// are ceiling-hung in the source (`hangCeilingLocal`), so they go through
    /// <see cref="PlaceCeilingFixture"/> exactly like a light or a CCTV. The promoted
    /// prefabs bake the *fallback* ceiling into their geometry (a storey less a metre), so
    /// generic placement leaves them hanging above a real slab or inside the storey above;
    /// the display path used to ignore the mount context entirely. Wall variants
    /// (`monitor` with `mount: wall`, every billboard/calligraphy/linemap) keep the generic
    /// placement and the prefab's own baked board.
    /// </summary>
    public sealed class StationDisplayModuleRenderer : StationModuleGroupRenderer {
        protected override string Group => StationModuleClaims.Displays;
        public override string Role => StationModuleClaims.Displays;

        HashSet<string> lastLocalCommittedIds;

        protected override bool IsLocalPrefabSupported(string type) => true;

        protected override void ExpandLocalDirtyIds(
            StationLocalDeltaContext context, WorldState state,
            HashSet<string> removedIds, HashSet<string> dirtyIds) {
            HashSet<(int X, int Y, int Z)> tvCells = null;
            void RecordTvCell(StationModuleRecord rec) {
                if (rec == null || !string.Equals(rec.Type, "tv", StringComparison.Ordinal)) return;
                (tvCells ??= new HashSet<(int X, int Y, int Z)>()).Add((rec.X, rec.Y, rec.Z));
            }
            foreach (var id in removedIds) {
                if (context.PrevIndex != null && context.PrevIndex.TryGetModule(id, out var oldMod)) RecordTvCell(oldMod);
            }
            foreach (var id in dirtyIds) {
                if (context.PrevIndex != null && context.PrevIndex.TryGetModule(id, out var oldMod)) RecordTvCell(oldMod);
                if (context.NextIndex != null && context.NextIndex.TryGetModule(id, out var nextMod)) RecordTvCell(nextMod);
            }
            if (tvCells == null || tvCells.Count == 0) return;
            if (context.PrevIndex != null) {
                var prevTvs = context.PrevIndex.ModulesOfType("tv");
                for (int i = 0; i < prevTvs.Count; i++) {
                    var m = prevTvs[i];
                    if (m == null || removedIds.Contains(m.Id)) continue;
                    if (tvCells.Contains((m.X, m.Y, m.Z)) && context.NextIndex.TryGetModule(m.Id, out _)) {
                        dirtyIds.Add(m.Id);
                    }
                }
            }
            if (context.NextIndex != null) {
                var nextTvs = context.NextIndex.ModulesOfType("tv");
                for (int i = 0; i < nextTvs.Count; i++) {
                    var m = nextTvs[i];
                    if (m == null || removedIds.Contains(m.Id)) continue;
                    if (tvCells.Contains((m.X, m.Y, m.Z))) {
                        dirtyIds.Add(m.Id);
                    }
                }
            }
        }

        protected override void OnLocalModulesRetired(
            StationWorldView world, WorldState state, HashSet<string> retiredIds) {
            if (state == null || retiredIds == null || retiredIds.Count == 0) return;
            if (state.Displays != null) {
                StationDisplayTvArtwork.Unbind(state.Displays, retiredIds);
                StationLineMapArtwork.Unbind(state.Displays, retiredIds);
                StationClockArtwork.Unbind(state.Displays, retiredIds);
                foreach (var id in retiredIds) {
                    StationMonitorCctvArtwork.Unbind(state.Displays, id);
                    if (state.ById.TryGetValue(id, out var built) && built?.View != null) {
                        StationDisplayArtwork.RemoveSurfacesUnder(state.Displays, built.View);
                    }
                }
            }
            if (state.Calligraphy != null) {
                StationCalligraphyArtwork.Unbind(state.Calligraphy, retiredIds);
            }
        }

        protected override void OnLocalCommitFinished(
            StationWorldView world, WorldState state, HashSet<string> committedIds) {
            lastLocalCommittedIds = committedIds;
            if (state?.Calligraphy != null) state.Calligraphy.Cache?.Pump();
        }

        sealed class DisplayMetadataRefreshStage : IStationLocalRendererStage {
            readonly StationDisplayModuleRenderer owner;
            readonly WorldState state;
            readonly StationLocalDeltaContext context;
            readonly IStationLocalRendererStage inner;

            public DisplayMetadataRefreshStage(StationDisplayModuleRenderer owner, WorldState state,
                StationLocalDeltaContext context, IStationLocalRendererStage inner) {
                this.owner = owner;
                this.state = state;
                this.context = context;
                this.inner = inner;
            }

            public void Commit(StationWorldView world, StationLocalViewCommit commit) {
                owner.lastLocalCommittedIds = null;
                inner?.Commit(world, commit);
                var alreadyBound = owner.lastLocalCommittedIds;
                owner.lastLocalCommittedIds = null;

                bool needCalligraphy = context.NameChanged || context.CityChanged;
                bool needLinemap = context.CityChanged;
                bool needTv = context.NameChanged || context.CityChanged || context.VisualChangedLineIds.Count > 0;
                bool boundCalligraphy = false;

                if (needCalligraphy) {
                    var list = context.NextIndex.ModulesOfType("calligraphy");
                    for (int i = 0; i < list.Count; i++) {
                        var rec = list[i];
                        if (rec?.Facts == null) continue;
                        if (alreadyBound != null && alreadyBound.Contains(rec.Id)) continue;
                        if (!state.ById.TryGetValue(rec.Id, out var built) || built?.View == null) continue;
                        var scope = owner.CalligraphyArtworkForWorld(world, state);
                        StationCalligraphyArtwork.Bind(context.NextDocument, scope, built.View, rec.Facts, world.Font, world);
                        boundCalligraphy = true;
                    }
                }
                if (needLinemap) {
                    var list = context.NextIndex.ModulesOfType("linemap");
                    for (int i = 0; i < list.Count; i++) {
                        var rec = list[i];
                        if (rec?.Facts == null) continue;
                        if (alreadyBound != null && alreadyBound.Contains(rec.Id)) continue;
                        if (!state.ById.TryGetValue(rec.Id, out var built) || built?.View == null) continue;
                        var scope = owner.DisplayArtworkForWorld(world, state);
                        StationLineMapArtwork.Bind(scope, context.NextDocument, built.View, rec.Facts, world);
                        if (world.TryGetModule(rec.Id, out var viewRec) && viewRec != null) {
                            commit.UpdatedRecords.Add(viewRec);
                        }
                    }
                }
                if (needTv && state.Displays != null) {
                    StationDisplayTvArtwork.InvalidatePlates(state.Displays, alreadyBound);
                    StationDisplayTvArtwork.RefreshPlates(state.Displays, world, context.NextDocument, InitialMotionFrame(), true);
                }
                if (boundCalligraphy && state.Calligraphy != null) state.Calligraphy.Cache?.Pump();
            }

            public void Dispose() { inner?.Dispose(); }
        }

        public StationCalligraphyArtwork.Scope EnsureCalligraphyScope(StationWorldView world) {
            if (world == null) return null;
            var state = StateOf(world) ?? Current;
            if (state == null || state.World != world) return null;
            return CalligraphyArtworkForWorld(world, state);
        }

        StationCalligraphyArtwork.Scope CalligraphyArtworkForWorld(StationWorldView world, WorldState state) {
            if (state.Calligraphy != null && state.Calligraphy.gameObject != null) return state.Calligraphy;
            state.Calligraphy = StationCalligraphyArtwork.CreateScope(world.RoleRoot(Role), world, world.Font);
            return state.Calligraphy;
        }

        public override bool TryStageLocalDelta(
            StationLocalDeltaContext context,
            out IStationLocalRendererStage stage,
            out string fallbackReason) {
            if (!base.TryStageLocalDelta(context, out var innerStage, out fallbackReason)) {
                stage = null;
                return false;
            }
            if (!context.NameChanged && !context.CityChanged && context.VisualChangedLineIds.Count == 0) {
                stage = innerStage;
                return true;
            }
            var state = StateOf(context.World);
            if (state == null) {
                stage = innerStage;
                return true;
            }
            bool hasTarget =
                ((context.NameChanged || context.CityChanged) && context.NextIndex.ModulesOfType("calligraphy").Count > 0) ||
                (context.CityChanged && context.NextIndex.ModulesOfType("linemap").Count > 0) ||
                context.NextIndex.ModulesOfType("tv").Count > 0;
            stage = hasTarget ? new DisplayMetadataRefreshStage(this, state, context, innerStage) : innerStage;
            return true;
        }

        protected override bool UsesCeilingMountInLocal(ModuleFacts module) =>
            StationFootprints.IsCeilingHung(module);

        protected override void OnLocalModuleCommitted(
            StationWorldView world, ModuleFacts[] station, WorldState state, ModuleFacts module, GameObject root) {
            if (root == null || world == null || module == null) return;
            Active = this;
            switch (module.Type) {
                case "billboard": {
                    var scope = DisplayArtworkForWorld(world, state);
                    StationDisplayArtwork.BindBillboard(scope, world, root, module);
                    break;
                }
                case "clock": {
                    var scope = DisplayArtworkForWorld(world, state);
                    var motion = InitialMotionFrame();
                    StationClockArtwork.Bind(scope, root, module, motion.Clock, world, motion);
                    break;
                }
                case "tv": {
                    var scope = DisplayArtworkForWorld(world, state);
                    StationDisplayTvArtwork.Bind(scope, world, world.Document, InitialMotionFrame(), true,
                        root, module, station, Time.realtimeSinceStartupAsDouble);
                    StationDisplayTvArtwork.RegisterContributor();
                    break;
                }
                case "calligraphy": {
                    var scope = CalligraphyArtworkForWorld(world, state);
                    StationCalligraphyArtwork.Bind(world.Document, scope, root, module, world.Font, world);
                    break;
                }
                case "linemap": {
                    var scope = DisplayArtworkForWorld(world, state);
                    StationLineMapArtwork.Bind(scope, world.Document, root, module, world);
                    break;
                }
                case "monitor": {
                    var scope = DisplayArtworkForWorld(world, state);
                    StationMonitorCctvArtwork.Bind(scope, world, world.Document, world.Index, root, module);
                    break;
                }
            }
        }

        StationDisplayArtwork.Scope DisplayArtworkForWorld(StationWorldView world, WorldState state) {
            if (state.Displays != null && state.Displays.gameObject != null) return state.Displays;
            state.Displays = StationDisplayArtwork.CreateScope(world.RoleRoot(Role));
            state.Displays.Font = world.Font;
            return state.Displays;
        }

        /// <summary>
        /// One record per hung display: the support branch, the resolved underside, the
        /// prefab's own attachment point and the resulting measured renderer bounds. A
        /// verifier reads this instead of inferring a mount from a screenshot.
        /// </summary>
        public List<string> CeilingNotes { get; } = new List<string>();

        /// <summary>The newest built display renderer (the television content sink reads it).</summary>
        public static StationDisplayModuleRenderer Active { get; private set; }

        /// <summary>
        /// The inscriptions this world bound (18 §4): one ledger line per 站名 printed from the
        /// committed name, or the reason one could not be. Read by the verifier instead of
        /// inferring the text from a screenshot.
        ///
        /// It is the **live** scope's list, not a copy: a browser-painted plate reports the
        /// face it actually used (and whether that face was missing) after the build returns,
        /// and a verifier reading this must see those lines too.
        /// </summary>
        public IReadOnlyList<string> CalligraphyNotes =>
            Current?.Calligraphy != null && Current.Calligraphy.gameObject != null
                ? (IReadOnlyList<string>)Current.Calligraphy.Notes
                : Array.Empty<string>();

        protected override void BuildGroup(StationViewBuildContext context, ModuleFacts[] station, WorldState state) {
            StationCeilingMounts ceilingMounts = null;
            int storeyHeight = Math.Max(1, context.Document.StoreyHeight);
            Active = this;
            CeilingNotes.Clear();
            BillboardNotes.Clear();
            for (int i = 0; i < station.Length; i++) {
                var module = station[i];
                if (!Owns(module.Type)) continue;
                // A `tv`, a `clock` and a ceiling `monitor` hang from the structure in the source,
                // so the ceiling-mount resolver owns their placement; a wall billboard, a
                // calligraphy run and a line-map board or totem keep the ordinary placement.
                if (StationFootprints.IsCeilingHung(module)) {
                    if (ceilingMounts == null) {
                        ceilingMounts = context.Index != null
                            ? StationCeilingMounts.ForIndex(context.Index)
                            : StationCeilingMounts.For(context.Document);
                    }
                    int before = state.Modules.Count;
                    if (PlaceCeilingFixture(context, module, station, state, ceilingMounts, storeyHeight,
                            (facts, appliedMount, bounds, hasBounds) => CeilingNotes.Add(
                                DisplayNote(facts, appliedMount, bounds, hasBounds)))) {
                        // 20 §1: **one** binding per emitted root. The mount path built the piece,
                        // so its artwork is bound to exactly that root here instead of by a second
                        // scan that rebound a paired television and lost the second module's
                        // identity.
                        var emitted = before < state.Modules.Count ? state.Modules[before] : null;
                        if (emitted?.View != null) BindArtwork(context, station, state, module, emitted.View);
                        continue;
                    }
                }
                if (!TryResolve(context, module, station, out var entry, out var key, out var diagnostic)) {
                    // A deliberate no-view (pair-panel) has no diagnostic and is not a gap.
                    if (diagnostic != null) context.ReportUnresolved("module-group", module.Type, module.Id, diagnostic);
                    continue;
                }
                var built = Place(context, module, entry, key, state);
                BindArtwork(context, station, state, module, built.View);
            }
            if (state.Calligraphy != null) {
                // Flush the inscriptions' browser requests in one bounded batch now that every
                // plate is bound; a request no transport can carry paints natively here, inside
                // the build, so a headless smoke still commits an inscription.
                state.Calligraphy.Cache?.Pump();
                if (state.Calligraphy.Notes.Count == 0 && state.Calligraphy.Bound >= 0) {
                    state.Calligraphy.Notes.Add("calligraphy-unresolved:no-inscription-bound");
                }
            }
            if (state.Displays != null) BillboardNotes.AddRange(state.Displays.Notes);
            StationDisplayTvArtwork.RegisterContributor();
        }

        /// <summary>
        /// Bind one emitted display root to its own artwork: an inscription prints the committed
        /// name, a billboard its saved slug, a television its per-face board and content rotation,
        /// a clock the simulation's time, a line map the committed city's poster. One seam, so a
        /// root can never be bound twice (20 §1).
        /// </summary>
        void BindArtwork(StationViewBuildContext context, ModuleFacts[] station, WorldState state,
            ModuleFacts module, GameObject root) {
            if (root == null) return;
            switch (module.Type) {
                case "calligraphy":
                    StationCalligraphyArtwork.Bind(context.Document, CalligraphyArtwork(context, state), root,
                        module, context.Font, context.World);
                    break;
                case "billboard":
                    StationDisplayArtwork.BindBillboard(DisplayArtwork(context, state), context.World, root, module);
                    break;
                case "tv":
                    StationDisplayTvArtwork.Bind(DisplayArtwork(context, state), context.World, context.Document,
                        InitialMotionFrame(), true, root, module, station, Time.realtimeSinceStartupAsDouble);
                    break;
                case "clock": {
                    var motion = InitialMotionFrame();
                    StationClockArtwork.Bind(DisplayArtwork(context, state), root, module, motion.Clock,
                        context.World, motion);
                    break;
                }
                case "linemap":
                    StationLineMapArtwork.Bind(DisplayArtwork(context, state), context.Document, root, module,
                        context.World);
                    break;
                case "monitor":
                    StationMonitorCctvArtwork.Bind(DisplayArtwork(context, state), context.World, context.Document,
                        context.Index, root, module);
                    break;
            }
        }

        /// <summary>
        /// The motion frame a fresh build starts on: the running session's published snapshot, or
        /// cold boot's 06:30 when a world is built outside a session (an EditMode build, a preview).
        /// </summary>
        static StationMotionFrame InitialMotionFrame() {
            var host = UnityEngine.Object.FindAnyObjectByType<StationGameHost>();
            var published = (host?.Simulation as StationSimulationHost)?.PublishedFrame;
            if (published != null) return published.Motion;
            return new StationMotionFrame { Clock = ClockFrame() };
        }

        /// <summary>
        /// The clock a fresh build starts on: the running session's published frame, or cold boot's
        /// 06:30 when a world is built outside a session (an EditMode build, a preview).
        /// </summary>
        static StationClockFrame ClockFrame() {
            var host = UnityEngine.Object.FindAnyObjectByType<StationGameHost>();
            var published = (host?.Simulation as StationSimulationHost)?.PublishedFrame;
            if (published != null) return published.Motion.Clock;
            const double boot = 6 * 3600 + 30 * 60;
            return new StationClockFrame {
                Playing = false, DateKey = "2027-01-01", Weekday = 5, Clock = "06:30",
                ClockSeconds = "06:30:00", TimeOfDaySeconds = (int)boot,
                HourHandDegrees = 195, MinuteHandDegrees = 180,
            };
        }

        /// <summary>This world's inscription scope, created on first need.</summary>
        StationCalligraphyArtwork.Scope CalligraphyArtwork(StationViewBuildContext context, WorldState state) {
            if (state.Calligraphy != null && state.Calligraphy.gameObject != null) return state.Calligraphy;
            // The world and the scene font go in with the scope: a browser reply recaptures
            // the plate through the world, and a publish failure paints the native fallback
            // with the font the scene bound.
            state.Calligraphy = StationCalligraphyArtwork.CreateScope(context.RoleRoot(Role), context.World, context.Font);
            return state.Calligraphy;
        }

        /// <summary>
        /// The billboard posters this world bound (18 §2): one ledger line per billboard that
        /// printed its saved slug, or the reason it could not. Read by the verifier instead of
        /// inferring the artwork from a screenshot.
        /// </summary>
        public List<string> BillboardNotes { get; } = new List<string>();

        /// <summary>This world's billboard scope, created on first need.</summary>
        StationDisplayArtwork.Scope DisplayArtwork(StationViewBuildContext context, WorldState state) {
            if (state.Displays != null && state.Displays.gameObject != null) return state.Displays;
            state.Displays = StationDisplayArtwork.CreateScope(context.RoleRoot(Role));
            state.Displays.Font = context.Font;
            return state.Displays;
        }

        static string DisplayNote(ModuleFacts module, StationCeilingMounts.Mount mount, StationBox bounds, bool hasBounds) {
            var text = new StringBuilder();
            text.Append(module.Id).Append(" type=").Append(module.Type)
                .Append(" savedZ=").Append(module.Z)
                .Append(" ceilingAnchored=").Append(module.CeilingAnchored ? "true" : "false")
                .Append(" support=").Append(mount.SupportName)
                .Append(" underside=").Append(mount.Underside.ToString("0.###", CultureInfo.InvariantCulture));
            if (hasBounds) {
                text.Append(" bounds z=").Append(bounds.Z0.ToString("0.###", CultureInfo.InvariantCulture))
                    .Append("..").Append(bounds.Z1.ToString("0.###", CultureInfo.InvariantCulture))
                    .Append(" x=").Append(bounds.X0.ToString("0.###", CultureInfo.InvariantCulture))
                    .Append("..").Append(bounds.X1.ToString("0.###", CultureInfo.InvariantCulture))
                    .Append(" y=").Append(bounds.Y0.ToString("0.###", CultureInfo.InvariantCulture))
                    .Append("..").Append(bounds.Y1.ToString("0.###", CultureInfo.InvariantCulture));
            } else {
                text.Append(" bounds=unmeasured");
            }
            return text.ToString();
        }
    }
}

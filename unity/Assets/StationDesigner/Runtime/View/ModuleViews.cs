using System;
using System.Collections.Generic;
using Metro.Build;

namespace Metro.View {
    public enum ModuleViewKind {
        /// <summary>A promoted prefab is instanced at the module pivot.</summary>
        Prefab,
        /// <summary>The runtime assembles the piece from the saved dimensions.</summary>
        Generated,
        /// <summary>A prefab whose artwork is repainted from station content.</summary>
        Live,
        /// <summary>The module legitimately draws nothing of its own.</summary>
        None,
        /// <summary>No rule or catalogue entry covers this saved variant.</summary>
        Unresolved,
    }

    public readonly struct ModuleVisual {
        public readonly string Key;
        public readonly ModuleViewKind Kind;
        public readonly string Detail;

        public ModuleVisual(string key, ModuleViewKind kind, string detail) { Key = key ?? ""; Kind = kind; Detail = detail ?? ""; }
        public bool HasModel => Key.Length > 0 && Kind != ModuleViewKind.Unresolved && Kind != ModuleViewKind.None;
        public static readonly ModuleVisual None = new ModuleVisual("", ModuleViewKind.None, "");
    }

    /// <summary>
    /// Resolves a saved module — its type, its authored config and the neighbours it
    /// shares a cell with — to one stable visual key. The key is the palette id for
    /// palette pieces, or an explicit <c>generated:</c>-style key for a piece the
    /// runtime assembles. Pure logic: no engine calls, so the rules are testable.
    ///
    /// The rules trace the TypeScript normalizers one family at a time:
    /// <c>sim/benches.ts</c>, <c>sim/gates.ts</c>, <c>sim/tvs.ts</c>,
    /// <c>sim/billboards.ts</c>, <c>sim/shelves.ts</c>, <c>sim/counters.ts</c>,
    /// <c>render/models/pieces/*Model.ts</c>.
    /// </summary>
    public static class ModuleViews {
        public static string BenchVariant(ModuleConfig cfg) {
            string variant = cfg.Text("variant");
            return variant.Length > 0 ? variant : cfg.Bool("auto") ? "office-1" : "steel-1";
        }
        public const string TrackRun = "track-run";
        public const string PillarRun = "pillar-run";
        public const string PlatformEdge = "platform-edge";

        /// <summary>
        /// The visual key for one module, or an empty key with the reason it could not
        /// resolve. `station` is the module list in document order (the tv pair rule
        /// reads it); `views` answers which keys the catalogue actually carries.
        /// </summary>
        public static ModuleVisual Resolve(ModuleFacts module, IReadOnlyList<ModuleFacts> station, IModuleViewSet views, string city = null) {
            if (module == null) throw new ArgumentNullException(nameof(module));
            if (views == null) throw new ArgumentNullException(nameof(views));
            var type = module.Type ?? "";
            var cfg = module.Config ?? ModuleConfig.Empty;
            string CityPart(string part) =>
                !string.IsNullOrEmpty(city) && !string.Equals(city, "guangzhou", StringComparison.Ordinal)
                    ? "city:" + city + ":" + part : "";

            ModuleVisual Key(string candidate, string detail = null) {
                if (string.IsNullOrEmpty(candidate)) return new ModuleVisual("", ModuleViewKind.Unresolved, detail ?? "no-key");
                if (!views.Has(candidate)) return new ModuleVisual("", ModuleViewKind.Unresolved, detail ?? "missing-key:" + candidate);
                return new ModuleVisual(candidate, ModuleViewKind.Prefab, detail ?? "");
            }
            ModuleVisual First(params string[] candidates) {
                foreach (var candidate in candidates) {
                    if (!string.IsNullOrEmpty(candidate) && views.Has(candidate)) return new ModuleVisual(candidate, ModuleViewKind.Prefab, "");
                }
                return new ModuleVisual("", ModuleViewKind.Unresolved, "no-variant-key");
            }

            switch (type) {
                case "bench": {
                    // Existing booth fit-out records resolve to staff chairs without a save migration.
                    return First("bench-" + BenchVariant(cfg), "bench-steel-1");
                }
                case "bin": return Key("bin");
                case "gate": {
                    var modern = string.Equals(cfg.Text("variant"), "new", StringComparison.Ordinal);
                    var door = cfg.Text("door");
                    // A fence machine still draws the housing; its leaves are shut and the
                    // fence run closes the lane (`sim/gates.ts` `gateHasLane`).
                    var detail = door == "fence" || door == "none" ? "fence-door" : "";
                    return Key(modern ? "gate-new" : "gate", detail);
                }
                case "tvm": return Key(StationFootprints.TicketMachinePaletteId(cfg));
                case "vending": return Key(StationFootprints.VendingPaletteId(cfg));
                case "extinguisher": {
                    var variant = cfg.Text("variant");
                    return First(variant.Length > 0 && variant != "standard" ? "extinguisher-" + variant : "", "extinguisher");
                }
                case "electrical-cabinet": return Key(StationFootprints.ElectricalCabinetPaletteId(cfg.Text("variant")));
                case "cctv": {
                    var variant = cfg.Text("variant");
                    return First(variant.Length > 0 && variant != "bullet" ? "cctv-" + variant : "", "cctv");
                }
                case "tv": {
                    // Back-to-back pair on one cell: the first in document order hangs the
                    // shared housing, which draws both panes (`sim/tvs.ts` `tvPairSlot`).
                    if (TryPairSlot(module, station, out var hangs)) {
                        return hangs ? Key("tv-double", "pair-housing") : new ModuleVisual("", ModuleViewKind.None, "pair-panel");
                    }
                    return Key("tv");
                }
                case "clock": return Key(StationFootprints.ClockPaletteId(cfg) == "clock" ? "clock" : "clock-digital");
                case "monitor": return Key(string.Equals(cfg.Text("mount"), "wall", StringComparison.Ordinal) ? "monitor-wall" : "monitor-ceiling");
                case "linemap": return Key(string.Equals(cfg.Text("mount"), "stand", StringComparison.Ordinal) ? "linemap-stand" : "linemap-wall");
                case "sign": return Key(string.Equals(cfg.Text("mount"), "wall", StringComparison.Ordinal) ? "sign-wall" : "sign-ceiling");
                case "hanger": return Key(string.Equals(cfg.Text("mount"), "post", StringComparison.Ordinal) ? "hanger-post" : "hanger-roof");
                case "glass": {
                    var variant = cfg.Text("variant");
                    if (variant == "curtain-wall") return Key("curtain-wall");
                    return First(variant.Length > 0 ? "glass-" + variant : "", "glass-1x1");
                }
                case "door": {
                    var variant = cfg.Text("variant");
                    int height = StationFootprints.DoorHeightCells(cfg);
                    var suffix = height == 3 ? "-h3" : "";
                    var baseKey = variant.Length > 0 ? "door-" + variant : "door-steel-1";
                    return First(suffix.Length > 0 ? baseKey + suffix : baseKey, baseKey, "door-steel-1");
                }
                case "fence": {
                    var variant = cfg.Text("variant");
                    switch (variant) {
                        case "gate": return Key("fence-gate");
                        case "iron": return Key("fence-iron");
                        case "road-hoop": return Key("fence-road-hoop");
                        case "street-picket": return Key("fence-street-picket");
                        case "steel-blue": return Key("fence-steel-blue");
                        // The save stores the source's own variant names (`sim/types.ts`);
                        // the palette aliases below stay for older recipes.
                        case "bridge-railing":
                        case "noise-barrier-railing": return Key("noise-barrier-railing");
                        case "sound-barrier":
                        case "noise-barrier": return Key("noise-barrier");
                        case "sound-barrier-half":
                        case "noise-barrier-half": return Key("noise-barrier-half");
                        default: return Key("fence");
                    }
                }
                case "billboard": {
                    var variant = cfg.Text("variant");
                    return First(variant.Length > 0 ? "billboard-" + variant : "", "billboard-wide");
                }
                case "shelf": {
                    var variant = cfg.Text("variant");
                    return First(variant.Length > 0 ? "shelf-" + variant : "", "shelf-dark-tall");
                }
                case "checkout": {
                    var variant = cfg.Text("variant");
                    var style = variant == "cafe" || variant == "cafe-pastry" || variant == "generic"
                        ? "checkout-" + variant : "checkout";
                    var length = StationFootprints.CounterLength(module.Width);
                    return Key(length == 1 ? style : $"{style}-{length}m");
                }
                case "exit": {
                    var style = cfg.Text("style");
                    if (style == "virtual") {
                        var cityGuidepost = CityPart("guidepost");
                        return views.Has(cityGuidepost) ? Key(cityGuidepost) : Key("exit-virtual");
                    }
                    var bays = Math.Max(1, cfg.Int("bays", 2));
                    if (style == "doorway") return First("exit-doorway-" + Math.Min(bays, 4), "exit-doorway-1");
                    bool covered = !string.Equals(cfg.Text("covered"), "false", StringComparison.Ordinal);
                    if (covered) {
                        var canopyBays = bays == 1 || bays == 3 || bays == 4 ? bays : bays > 4 ? 4 : 2;
                        string canopy = CityPart(canopyBays == 2 ? "exit-canopy" : "exit-canopy-" + canopyBays);
                        if (cfg.Int("width", 0) > 0)
                            return First(canopy, bays >= 4 ? CityPart("exit-canopy-4") : "", CityPart("exit-canopy"),
                                "exit-covered-" + bays, bays >= 4 ? "exit-covered-3" : "exit", "exit");
                        return First(canopy, CityPart("exit-canopy"), "exit-covered-" + bays, "exit");
                    }
                    if (bays >= 4 && cfg.Int("width", 0) > 0)
                        return First("exit-uncovered-" + bays, "exit-uncovered-3", "exit-uncovered-1");
                    return First("exit-uncovered-" + bays, "exit-uncovered-1");
                }
                case "guidepost": {
                    var cityGuidepost = CityPart("guidepost");
                    return views.Has(cityGuidepost) ? Key(cityGuidepost) : Key("guidepost");
                }
                case "calligraphy": {
                    var style = cfg.Text("style");
                    var axis = string.Equals(cfg.Text("axis"), "v", StringComparison.Ordinal) ? "v" : "h";
                    return First(style.Length > 0 ? "calligraphy-" + style + "-" + axis : "", "calligraphy-kai-" + axis, "calligraphy-kai-h");
                }
                case "tactile": {
                    var variant = cfg.Text("variant");
                    return First(variant.Length > 0 ? "tactile-" + variant : "", "tactile-guide");
                }
                case "floor-mark": {
                    var variant = cfg.Text("variant");
                    return First(variant.Length > 0 ? "floor-mark-" + variant : "", "floor-mark-boarding");
                }
                case "light": return StationFootprints.IsWallLight("light", cfg)
                    ? new ModuleVisual("light-" + cfg.Text("variant"), ModuleViewKind.Generated, "")
                    : Key(cfg.Text("variant") == "rectangular" ? "light-rectangular" : "light-circular");
                case "exit-light": return new ModuleVisual("exit-light-" + StationFootprints.ExitLightVariant(cfg), ModuleViewKind.Generated, "");
                case "mirror": return new ModuleVisual("mirror", ModuleViewKind.Generated, "");
                case "tunnel-fixture": return new ModuleVisual("tunnel-" + cfg.Text("variant"), ModuleViewKind.Generated, "");
                // Saved pillars range over 3–11 m heights; the palette prefab is one 5 m section.
                case "pillar": return new ModuleVisual(PillarRun, ModuleViewKind.Generated, "");
                case "roof": {
                    var variant = cfg.Text("variant");
                    // The save keeps the source's own variant names (`sim/types.ts`), and the
                    // promoted catalogue row for the tapered truss is `roof-tapered`: the saved
                    // `tapered-truss` used to build the key `roof-tapered-truss`, miss, and fall
                    // back to the flat `roof` tile, which is a 1 m ceiling plate (plan 22 §1).
                    if (StationRoofRules.Section(variant) != null)
                        return new ModuleVisual(StationRoofRules.TileId(variant), ModuleViewKind.Generated, "");
                    if (variant == "tapered-truss") return Key("roof-tapered", "tapered-truss-alias");
                    return First(variant.Length > 0 ? "roof-" + variant : "", "roof");
                }
                case "court": {
                    var variant = cfg.Text("variant");
                    return First(variant.Length > 0 ? "court-" + variant : "", "court-pickleball");
                }
                case "building": {
                    var variant = cfg.Text("variant");
                    return First(variant.Length > 0 ? "building-" + variant : "", "building-short");
                }
                case "parked-vehicle": return Key("parked-" + cfg.Text("variant"));
                case "parking-lot": return new ModuleVisual("parking-lot", ModuleViewKind.Generated, "");
                case "parking-gate": return new ModuleVisual("parking-gate", ModuleViewKind.Generated, "");
                case "busstop": {
                    var variant = cfg.Text("variant");
                    var baseKey = variant == "long" || (variant.Length == 0 && module.Width >= 8) ? "busstop-long" : "busstop-short";
                    var cityKey = CityPart(baseKey);
                    return views.Has(cityKey) ? Key(cityKey) : Key(baseKey);
                }
                case "cubicle": return Key(string.Equals(cfg.Text("variant"), "toilet", StringComparison.Ordinal) ? "cubicle-toilet" : "cubicle");
                case "psd-end": return Key(string.Equals(cfg.Text("variant"), "cover", StringComparison.Ordinal) ? "psd-end-cover" : "psd-end");
                case "stair": {
                    // A 楼梯块 is its own promoted piece (`StairBlock.prefab`, a solid 1 m cube of
                    // four treads), not a flight with a style: the saved `cfg.style` of a block is
                    // empty, so falling through to the style table resolved it to `stair-straight`
                    // and instanced a full stair run in a one-metre cell (plan 22 §3).
                    if (cfg.Bool("block")) return Key("stair-block", "block");
                    var style = cfg.Text("style");
                    return First(style.Length > 0 ? "stair-" + style : "", "stair-straight");
                }
                case "sidewalk": return Key(StationSurfaceRules.SidewalkPaletteId(cfg.Text("variant")));
                case "tree": {
                    var variant = cfg.Text("variant");
                    return First(variant.Length > 0 && variant != "ash" ? "tree-" + variant : "", "tree");
                }
                case "lawn": return Key(StationSurfaceRules.LawnPaletteId(cfg.Text("variant")));
                case "ac-unit": {
                    if (cfg.Text("variant") == "compact")
                        return Key(cfg.Text("mount") == "wall" ? "ac-unit-compact-wall" : "ac-unit-compact");
                    return Key("ac-unit");
                }
                case "road":
                case "vent":
                case "xray-scanner":
                case "metal-detector":
                case "urinal":
                case "sink":
                case "street-lamp":
                case "rail-signal":
                case "booth":
                case "shop":
                case "retail": return Key(type);
                case "traffic-light": return Key(StationFootprints.TrafficLightPaletteId(cfg.Text("variant")));
                case "desk": return Key(cfg.Text("variant") == "screening" ? "desk-screening" : "desk");
                case "escalator": return new ModuleVisual("escalator", ModuleViewKind.Generated, "");
                case "walkway": return new ModuleVisual("walkway", ModuleViewKind.Generated, "");
                case "lift": return new ModuleVisual("lift", ModuleViewKind.Generated, "");
                case "platform-edge": return new ModuleVisual(PlatformEdge, ModuleViewKind.Generated, "");
                case "track": return new ModuleVisual(TrackRun, ModuleViewKind.Generated, "");
                default:
                    return new ModuleVisual("", ModuleViewKind.Unresolved, "unmapped-type:" + type);
            }
        }

        /// <summary>
        /// True when the module is one half of a legal back-to-back 电视 pair on its
        /// cell; `hangs` names the first half in document order, which draws the shared
        /// housing (`sim/tvs.ts`).
        /// </summary>
        public static bool TryPairSlot(ModuleFacts module, IReadOnlyList<ModuleFacts> station, out bool hangs) {
            hangs = true;
            if (station == null || module == null || module.Type != "tv") return false;
            ModuleFacts mate = null;
            int mine = -1, theirs = -1;
            for (int i = 0; i < station.Count; i++) {
                var other = station[i];
                if (other == null || ReferenceEquals(other, module) || other.Type != "tv") continue;
                if (other.X != module.X || other.Y != module.Y || other.Z != module.Z) continue;
                if (NormTurn(other.Rotation - module.Rotation) != 2) continue;
                mate = other; theirs = i;
                break;
            }
            if (mate == null) return false;
            for (int i = 0; i < station.Count; i++) if (ReferenceEquals(station[i], module)) { mine = i; break; }
            if (mine < 0) {
                // Facts built from a copy: fall back to the id ordering the document uses.
                mine = theirs;
                hangs = string.CompareOrdinal(module.Id, mate.Id) < 0;
                return true;
            }
            hangs = mine < theirs;
            return true;
        }

        static int NormTurn(int turn) => ((turn % 4) + 4) % 4;

        /// <summary>A stable signature for an unmatched variant, so diagnostics group by config.</summary>
        public static string Signature(ModuleFacts module) {
            if (module == null) return "null";
            var cfg = module.Config ?? ModuleConfig.Empty;
            var parts = new List<string> { module.Type ?? "" };
            foreach (var key in new[] { "variant", "mount", "door", "dir", "style", "axis", "psd", "covered", "bays", "auto", "poster" }) {
                if (!cfg.Has(key)) continue;
                parts.Add(key + "=" + cfg.Text(key));
            }
            return string.Join("|", parts);
        }
    }
}

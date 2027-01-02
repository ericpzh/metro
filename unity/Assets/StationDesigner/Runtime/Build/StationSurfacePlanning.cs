using System;
using System.Collections.Generic;
using System.Globalization;
using System.Runtime.CompilerServices;
using System.Text;
using Metro.Sim;

namespace Metro.Build {
    /// <summary>
    /// The 人行道 / 草坪 outdoor-surface rules (plan 27 §5): one tile per cell, the two finishes
    /// share the slot, and a tile needs solid floor under it with its own course free above.
    /// Ported from `sim/placement.ts`'s `equipmentReason` outdoor branch and
    /// `build/model/OutdoorSurfaces.ts`'s replacement rule.
    /// </summary>
    public static class StationSurfaceRules {
        static readonly HashSet<string> SidewalkVariants = new HashSet<string>(StringComparer.Ordinal) {
            "granite", "slate", "warm-stone", "red-brick", "rose-granite",
            "basketweave", "cobble", "checker", "stripe",
        };

        static readonly HashSet<string> LawnVariants = new HashSet<string>(StringComparer.Ordinal) {
            "striped", "clover", "meadow", "dry", "stepping-stone", "grass-paver",
        };

        /// <summary>The two surface families a tile brush lays (`isOutdoorSurface`).</summary>
        public static bool IsSurface(string type) =>
            string.Equals(type, "sidewalk", StringComparison.Ordinal) ||
            string.Equals(type, "lawn", StringComparison.Ordinal);

        /// <summary>True for the sidewalk bare id or any of its palette variant ids.</summary>
        public static bool IsSidewalkPalette(string id) {
            if (string.Equals(id, "sidewalk", StringComparison.Ordinal)) return true;
            if (string.IsNullOrEmpty(id) || !id.StartsWith("sidewalk-", StringComparison.Ordinal)) return false;
            return SidewalkVariants.Contains(id.Substring("sidewalk-".Length));
        }

        /// <summary>True for the lawn bare id or any of its palette variant ids.</summary>
        public static bool IsLawnPalette(string id) {
            if (string.Equals(id, "lawn", StringComparison.Ordinal)) return true;
            if (string.IsNullOrEmpty(id) || !id.StartsWith("lawn-", StringComparison.Ordinal)) return false;
            return LawnVariants.Contains(id.Substring("lawn-".Length));
        }

        /// <summary>True for any outdoor surface palette id (`sidewalk`, `sidewalk-*`, `lawn`, `lawn-*`).</summary>
        public static bool IsSurfacePalette(string id) =>
            IsLawnPalette(id) || IsSidewalkPalette(id);

        /// <summary>Base module type (`sidewalk` or `lawn`) for a surface palette id, or "".</summary>
        public static string SurfaceTypeOf(string paletteId) {
            if (IsLawnPalette(paletteId)) return "lawn";
            return IsSidewalkPalette(paletteId) ? "sidewalk" : "";
        }

        /// <summary>Canonical non-default sidewalk variant string, or "" for classic standard.</summary>
        public static string NormalizeSidewalkVariant(string variant) =>
            !string.IsNullOrEmpty(variant) && SidewalkVariants.Contains(variant) ? variant : "";

        /// <summary>Sidewalk variant for a palette id (`""` for classic `sidewalk`).</summary>
        public static string SidewalkVariantOf(string paletteId) {
            if (string.IsNullOrEmpty(paletteId) || !paletteId.StartsWith("sidewalk-", StringComparison.Ordinal)) return "";
            return NormalizeSidewalkVariant(paletteId.Substring("sidewalk-".Length));
        }

        /// <summary>Palette id for a sidewalk variant (`"sidewalk"` for classic/empty).</summary>
        public static string SidewalkPaletteId(string variant) {
            var normalized = NormalizeSidewalkVariant(variant);
            return normalized.Length > 0 ? "sidewalk-" + normalized : "sidewalk";
        }

        /// <summary>Canonical non-default lawn variant string, or "" for classic standard.</summary>
        public static string NormalizeLawnVariant(string variant) =>
            !string.IsNullOrEmpty(variant) && LawnVariants.Contains(variant) ? variant : "";

        /// <summary>Lawn variant for a palette id (`""` for classic `lawn`).</summary>
        public static string LawnVariantOf(string paletteId) {
            if (string.IsNullOrEmpty(paletteId) || !paletteId.StartsWith("lawn-", StringComparison.Ordinal)) return "";
            return NormalizeLawnVariant(paletteId.Substring("lawn-".Length));
        }

        /// <summary>Palette id for a lawn variant (`"lawn"` for classic/empty).</summary>
        public static string LawnPaletteId(string variant) {
            var normalized = NormalizeLawnVariant(variant);
            return normalized.Length > 0 ? "lawn-" + normalized : "lawn";
        }

        /// <summary>True when an outdoor surface tile (`sidewalk` or `lawn`) is laid flush/material-like (zero extra curb lift).</summary>
        public static bool IsFlat(StationModuleRecord m) =>
            m != null && IsSurface(m.Type) && m.Config.Bool("flat");

        /// <summary>True when an outdoor surface module fact (`sidewalk` or `lawn`) is laid flush/material-like (zero extra curb lift).</summary>
        public static bool IsFlat(ModuleFacts m) =>
            m != null && IsSurface(m.Type) && m.Config.Bool("flat");

        /// <summary>True when an existing surface record matches the target type + variant + flatness.</summary>
        public static bool SameSurface(StationModuleRecord existing, string surfaceType, string variant, bool flat = false) {
            if (existing == null || !string.Equals(existing.Type, surfaceType, StringComparison.Ordinal)) return false;
            if (string.Equals(surfaceType, "sidewalk", StringComparison.Ordinal)) {
                return string.Equals(NormalizeSidewalkVariant(existing.Config.Text("variant")),
                    NormalizeSidewalkVariant(variant), StringComparison.Ordinal) &&
                    IsFlat(existing) == flat;
            }
            if (string.Equals(surfaceType, "lawn", StringComparison.Ordinal)) {
                return string.Equals(NormalizeLawnVariant(existing.Config.Text("variant")),
                    NormalizeLawnVariant(variant), StringComparison.Ordinal) &&
                    IsFlat(existing) == flat;
            }
            return true;
        }

        /// <summary>Stable refusal codes the tile brush publishes.</summary>
        public static string Code(StationSurfaceRefusal refusal) => refusal switch {
            StationSurfaceRefusal.BelowGround => "outdoor-below-ground",
            StationSurfaceRefusal.Opening => "opening",
            StationSurfaceRefusal.Occupied => "occupied",
            StationSurfaceRefusal.Floor => "floor",
            StationSurfaceRefusal.Track => "track",
            _ => "",
        };

        /// <summary>Parse tile-local `cfg.patches` JSON (`[[x0,y0,...],...]`) without Newtonsoft.</summary>
        public static bool TryReadPatches(string rawJson, out double[][] patches) {
            patches = null;
            if (string.IsNullOrEmpty(rawJson)) return false;
            var text = rawJson.Trim();
            if (text.Length < 2 || text[0] != '[' || text[text.Length - 1] != ']') return false;
            if (text == "[]") { patches = Array.Empty<double[]>(); return true; }
            var list = new List<double[]>();
            int i = 1, end = text.Length - 1;
            while (i < end) {
                while (i < end && (text[i] == ' ' || text[i] == '\t' || text[i] == '\r' || text[i] == '\n' || text[i] == ',')) i++;
                if (i >= end) break;
                if (text[i] != '[') return false;
                int close = text.IndexOf(']', i + 1);
                if (close < 0 || close >= end) return false;
                var inner = text.Substring(i + 1, close - i - 1).Trim();
                if (inner.Length > 0) {
                    var parts = inner.Split(',');
                    var nums = new double[parts.Length];
                    for (int k = 0; k < parts.Length; k++) {
                        if (!double.TryParse(parts[k].Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out nums[k]))
                            return false;
                    }
                    if (nums.Length >= 6) list.Add(nums);
                }
                i = close + 1;
            }
            patches = list.ToArray();
            return true;
        }

        public static bool TryReadPatches(ModuleConfig config, out double[][] patches) {
            patches = null;
            return config != null && config.Has("patches") && TryReadPatches(config.Json("patches"), out patches);
        }

        public static bool TryReadPatches(StationEditDraft draft, out double[][] patches) {
            patches = null;
            return draft != null && draft.Config.TryGetValue("patches", out var raw) && TryReadPatches(raw, out patches);
        }

        /// <summary>Serialize tile-local convex polygon patches to compact JSON.</summary>
        public static string SerializePatches(IReadOnlyList<double[]> patches) {
            if (patches == null || patches.Count == 0) return "[]";
            var sb = new StringBuilder(patches.Count * 48);
            sb.Append('[');
            for (int p = 0; p < patches.Count; p++) {
                if (p > 0) sb.Append(',');
                var arr = patches[p];
                sb.Append('[');
                for (int k = 0; k < arr.Length; k++) {
                    if (k > 0) sb.Append(',');
                    double v = Math.Round(arr[k] * 1e6) / 1e6;
                    if (v == 0.0) v = 0.0;
                    sb.Append(v.ToString("G15", CultureInfo.InvariantCulture));
                }
                sb.Append(']');
            }
            sb.Append(']');
            return sb.ToString();
        }
    }

    /// <summary>Why one tile refuses — the port of the outdoor branch's return codes.</summary>
    public enum StationSurfaceRefusal {
        None = 0,
        /// <summary>A tile may not be laid below the street plane.</summary>
        BelowGround = 1,
        /// <summary>A reserved opening: a ramp corridor or an exit plate.</summary>
        Opening = 2,
        /// <summary>The course above the tile is solid, or the same finish is already there.</summary>
        Occupied = 3,
        /// <summary>No floor under the tile (no authored solid, street or exit floor).</summary>
        Floor = 4,
        /// <summary>A rail's dug bed owns the cell.</summary>
        Track = 5,
    }

    /// <summary>
    /// One tile gesture's verdict: the cells it paves (or unpaves), the cells it refuses and
    /// why, and the module writes it would make. A plan never writes.
    /// </summary>
    public sealed class StationSurfacePlan {
        public string Type = "";
        public string Variant = "";
        public bool Flat;
        public bool Erase;
        public readonly List<StationCellKey> Accepted = new List<StationCellKey>();
        public readonly List<StationCellKey> Refused = new List<StationCellKey>();
        /// <summary>Cells the drag covered that already read that way (neither added nor refused).</summary>
        public readonly List<StationCellKey> Skipped = new List<StationCellKey>();
        public readonly List<StationEditDraft> Adds = new List<StationEditDraft>();
        public readonly List<string> RemoveModuleIds = new List<string>();
        /// <summary>The first refusal's code, for a notice line.</summary>
        public string Reason = "";

        public bool HasWork => Adds.Count > 0 || RemoveModuleIds.Count > 0;

        public StationCellPatch ToPatch() {
            var patch = new StationCellPatch();
            foreach (var draft in Adds) patch.AddModule(draft);
            if (RemoveModuleIds.Count > 0) {
                var seen = new HashSet<string>(RemoveModuleIds.Count, StringComparer.Ordinal);
                foreach (var id in RemoveModuleIds) {
                    if (seen.Add(id)) patch.RemoveModuleIds.Add(id);
                }
            }
            return patch;
        }
    }

    /// <summary>
    /// The 人行道 / 草坪 planner behind the tile brushes: a port of `editOutdoorSurfaces` — one
    /// finish per tile, the other kind laid on a tile **replaces** it (only once the new tile is
    /// accepted), the same kind is an "already here" no-op, and an erase takes only its own kind.
    /// </summary>
    public static class StationSurfacePlanner {
        /// <summary>The shared 10,000-cell budget every rectangular drag respects (plan 27 §3).</summary>
        public const int MaxCells = StationCellPlanner.MaxDragCells;

        readonly struct SurfaceAxisKey : IEquatable<SurfaceAxisKey> {
            public readonly int X, Y, Z, Axis;
            public SurfaceAxisKey(int x, int y, int z, int axis) { X = x; Y = y; Z = z; Axis = axis; }
            public bool Equals(SurfaceAxisKey other) => X == other.X && Y == other.Y && Z == other.Z && Axis == other.Axis;
            public override bool Equals(object obj) => obj is SurfaceAxisKey other && Equals(other);
            public override int GetHashCode() {
                unchecked {
                    int h = X;
                    h = (h * 397) ^ Y;
                    h = (h * 397) ^ Z;
                    h = (h * 397) ^ Axis;
                    return h;
                }
            }
        }

        static readonly ConditionalWeakTable<StationIndex, Dictionary<SurfaceAxisKey, StationModuleRecord>> SurfaceMapCache =
            new ConditionalWeakTable<StationIndex, Dictionary<SurfaceAxisKey, StationModuleRecord>>();

        static readonly ConditionalWeakTable<StationIndex, Dictionary<StationCellKey, StationModuleRecord>> SurfaceCellMapCache =
            new ConditionalWeakTable<StationIndex, Dictionary<StationCellKey, StationModuleRecord>>();

        static Dictionary<SurfaceAxisKey, StationModuleRecord> SurfaceMapOf(StationIndex index) {
            if (index == null) return null;
            if (SurfaceMapCache.TryGetValue(index, out var cached)) return cached;
            var sidewalks = index.ModulesOfType("sidewalk");
            var lawns = index.ModulesOfType("lawn");
            var map = new Dictionary<SurfaceAxisKey, StationModuleRecord>(sidewalks.Count + lawns.Count);
            var byCell = new Dictionary<StationCellKey, StationModuleRecord>(sidewalks.Count + lawns.Count);
            for (int i = 0; i < sidewalks.Count; i++) {
                var m = sidewalks[i];
                if (m == null) continue;
                var key = new SurfaceAxisKey(m.X, m.Y, m.Z, m.EffectiveAxisDegrees);
                if (!map.ContainsKey(key)) map[key] = m;
                var ck = new StationCellKey(m.X, m.Y, m.Z);
                if (!byCell.ContainsKey(ck)) byCell[ck] = m;
            }
            for (int i = 0; i < lawns.Count; i++) {
                var m = lawns[i];
                if (m == null) continue;
                var key = new SurfaceAxisKey(m.X, m.Y, m.Z, m.EffectiveAxisDegrees);
                if (!map.ContainsKey(key)) map[key] = m;
                var ck = new StationCellKey(m.X, m.Y, m.Z);
                if (!byCell.ContainsKey(ck)) byCell[ck] = m;
            }
            SurfaceMapCache.Add(index, map);
            if (!SurfaceCellMapCache.TryGetValue(index, out _)) SurfaceCellMapCache.Add(index, byCell);
            return map;
        }

        /// <summary>Every surface tile's finish at one coordinate, or "" when the cell has none.</summary>
        public static string SurfaceAt(StationIndex index, int x, int y, int z) {
            var mod = ModuleAt(index, x, y, z);
            return mod != null ? mod.Type : "";
        }

        /// <summary>The surface module at one coordinate (for an erase pick), or null.</summary>
        public static StationModuleRecord ModuleAt(StationIndex index, int x, int y, int z) {
            if (index == null) return null;
            SurfaceMapOf(index);
            if (SurfaceCellMapCache.TryGetValue(index, out var byCell) &&
                byCell.TryGetValue(new StationCellKey(x, y, z), out var mod)) return mod;
            return null;
        }

        /// <summary>The surface module at one coordinate and build-grid axis, or null.</summary>
        public static StationModuleRecord ModuleAt(StationIndex index, int x, int y, int z, int axis) {
            var map = SurfaceMapOf(index);
            if (map == null) return null;
            int normAxis = StationBlockAxis.AxisDegrees(axis);
            return map.TryGetValue(new SurfaceAxisKey(x, y, z, normAxis), out var mod) ? mod : null;
        }

        /// <summary>
        /// Plan one tile rectangle (or a single cell) of the armed finish. The acceptance rules
        /// are the outdoor branch's: nothing below grade, no reserved opening, a free course
        /// above, real floor under it, no track bed — and never two finishes on one tile.
        /// </summary>
        public static StationSurfacePlan Plan(StationIndex index, StationCellEditWorld world,
            IReadOnlyList<StationCellKey> cells, string type, int rotation, bool remove, string idPrefix = null, bool flat = false, int axis = 0) {
            int normAxis = StationBlockAxis.AxisDegrees(axis);
            var surfaceType = StationSurfaceRules.SurfaceTypeOf(type);
            bool isSidewalk = string.Equals(surfaceType, "sidewalk", StringComparison.Ordinal);
            var variant = isSidewalk
                ? StationSurfaceRules.SidewalkVariantOf(type)
                : StationSurfaceRules.LawnVariantOf(type);
            var plan = new StationSurfacePlan { Type = surfaceType.Length > 0 ? surfaceType : (type ?? ""), Variant = variant, Flat = flat, Erase = remove };
            if (index == null || world == null) { plan.Reason = "no-document"; return plan; }
            if (surfaceType.Length == 0) { plan.Reason = "unsupported-surface"; return plan; }
            if (cells == null) return plan;
            if (cells.Count > MaxCells) {
                var unique = new HashSet<StationCellKey>();
                foreach (var cell in cells) if (unique.Add(cell)) plan.Refused.Add(cell);
                if (plan.Refused.Count > MaxCells) {
                    plan.Reason = "over-limit";
                    return plan;
                }
                plan.Refused.Clear();
            }
            // Reuse the per-index cached surface map: O(1) lookup per cell without scanning the station.
            var held = SurfaceMapOf(index);
            var seen = new HashSet<StationCellKey>();
            var replaces = new Dictionary<string, string>(StringComparer.Ordinal);
            var replacedIds = new HashSet<string>(StringComparer.Ordinal);
            int serial = index.Document.ModuleCount + 1;
            string prefix = idPrefix ?? plan.Type;
            foreach (var cell in cells) {
                if (!seen.Add(cell)) continue;
                held.TryGetValue(new SurfaceAxisKey(cell.X, cell.Y, cell.Z, normAxis), out var existing);
                if (remove) {
                    if (existing != null && string.Equals(existing.Type, plan.Type, StringComparison.Ordinal) &&
                        existing.EffectiveAxisDegrees == normAxis) {
                        plan.Accepted.Add(cell);
                        plan.RemoveModuleIds.Add(existing.Id);
                    } else {
                        plan.Skipped.Add(cell);
                    }
                    continue;
                }
                if (StationSurfaceRules.SameSurface(existing, plan.Type, plan.Variant, plan.Flat) &&
                    existing.EffectiveAxisDegrees == normAxis) {
                    plan.Skipped.Add(cell);
                    continue;
                }
                var refusal = Check(world, cell, normAxis);
                if (refusal != StationSurfaceRefusal.None) {
                    plan.Refused.Add(cell);
                    if (plan.Reason.Length == 0) plan.Reason = StationSurfaceRules.Code(refusal);
                    continue;
                }
                string id;
                do { id = prefix + "-" + serial++; } while (index.TryGetModule(id, out _));
                var draft = new StationEditDraft {
                    Id = id,
                    Type = plan.Type,
                    X = cell.X,
                    Y = cell.Y,
                    Z = cell.Z,
                    Rotation = StationFootprints.NormRot(rotation),
                };
                if (normAxis != 0) draft.ApplyOrientedAnchor(cell.X, cell.Y, normAxis);
                if (plan.Variant.Length > 0) draft.Set("variant", plan.Variant);
                if (plan.Flat) draft.Set(true, "flat");
                plan.Adds.Add(draft);
                plan.Accepted.Add(cell);
                // One finish per tile: another surface kind, sidewalk variant, or thickness is replaced once accepted.
                if (existing != null) {
                    replaces[id] = existing.Id;
                    replacedIds.Add(existing.Id);
                }
            }
            if (!remove && plan.Adds.Count > 0) {
                JoinOutdoorSurfacePlans(index, plan.Adds, cells, normAxis, replacedIds);
                bool anyDropped = false;
                for (int i = plan.Adds.Count - 1; i >= 0; i--) {
                    var draft = plan.Adds[i];
                    if (StationSurfaceRules.TryReadPatches(draft, out var patches) && patches.Length == 0) {
                        plan.Adds.RemoveAt(i);
                        plan.Accepted.RemoveAt(i);
                        anyDropped = true;
                    }
                }
                if (anyDropped) {
                    for (int i = 0; i < plan.Adds.Count; i++) {
                        if (replaces.TryGetValue(plan.Adds[i].Id, out var repId)) plan.RemoveModuleIds.Add(repId);
                    }
                } else {
                    foreach (var repId in replacedIds) plan.RemoveModuleIds.Add(repId);
                }
            }
            return plan;
        }

        static readonly double[] FullLocalSquare = { -0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5 };

        static void SurfaceCenter(int x, int y, bool hasOff, double ox, double oy, out double cx, out double cy) {
            cx = x + 0.5 + (hasOff ? ox : 0.0);
            cy = y + 0.5 + (hasOff ? oy : 0.0);
        }

        public static List<PlanPoint[]> SurfaceWorldPolygons(
            int x, int y, bool hasOff, double ox, double oy, double effectiveRot, double[][] patches) {
            SurfaceCenter(x, y, hasOff, ox, oy, out double cx, out double cy);
            double yaw = effectiveRot * Math.PI * 0.5;
            double cos = Math.Abs(yaw) > 1e-12 ? Math.Cos(yaw) : 1.0;
            double sin = Math.Abs(yaw) > 1e-12 ? Math.Sin(yaw) : 0.0;
            var outList = new List<PlanPoint[]>();
            if (patches != null) {
                for (int p = 0; p < patches.Length; p++) {
                    var path = patches[p];
                    if (path == null || path.Length < 6) continue;
                    int n = path.Length / 2;
                    var poly = new PlanPoint[n];
                    for (int i = 0; i < n; i++) {
                        double lx = path[i * 2], ly = path[i * 2 + 1];
                        poly[i] = new PlanPoint(cx + lx * cos - ly * sin, cy + lx * sin + ly * cos);
                    }
                    outList.Add(poly);
                }
            } else {
                var poly = new PlanPoint[4];
                for (int i = 0; i < 4; i++) {
                    double lx = FullLocalSquare[i * 2], ly = FullLocalSquare[i * 2 + 1];
                    poly[i] = new PlanPoint(cx + lx * cos - ly * sin, cy + lx * sin + ly * cos);
                }
                outList.Add(poly);
            }
            return outList;
        }

        static double[] WorldPolyToSurfaceLocal(StationEditDraft draft, PlanPoint[] poly) {
            SurfaceCenter(draft.X, draft.Y, draft.HasRailOffset, draft.RailOffsetX, draft.RailOffsetY, out double cx, out double cy);
            double yaw = draft.EffectiveRotation * Math.PI * 0.5;
            double cos = Math.Abs(yaw) > 1e-12 ? Math.Cos(yaw) : 1.0;
            double sin = Math.Abs(yaw) > 1e-12 ? Math.Sin(yaw) : 0.0;
            var flat = new double[poly.Length * 2];
            for (int i = 0; i < poly.Length; i++) {
                double dx = poly[i].X - cx, dy = poly[i].Y - cy;
                double lx = Math.Round((dx * cos + dy * sin) * 1e6) / 1e6;
                double ly = Math.Round((-dx * sin + dy * cos) * 1e6) / 1e6;
                flat[i * 2] = lx == 0.0 ? 0.0 : lx;
                flat[i * 2 + 1] = ly == 0.0 ? 0.0 : ly;
            }
            return flat;
        }

        static PlanPoint[] SurfaceWorldSquare(int x, int y, int axis) {
            StationBlockAxis.OrientedCellCenter(x, y, axis, out double cx, out double cy);
            if (axis == 0) {
                return new[] {
                    new PlanPoint(cx - 0.5, cy - 0.5),
                    new PlanPoint(cx + 0.5, cy - 0.5),
                    new PlanPoint(cx + 0.5, cy + 0.5),
                    new PlanPoint(cx - 0.5, cy + 0.5),
                };
            }
            double rad = axis * Math.PI / 180.0;
            double cos = Math.Cos(rad), sin = Math.Sin(rad);
            return new[] {
                new PlanPoint(cx - 0.5 * cos + 0.5 * sin, cy - 0.5 * sin - 0.5 * cos),
                new PlanPoint(cx + 0.5 * cos + 0.5 * sin, cy + 0.5 * sin - 0.5 * cos),
                new PlanPoint(cx + 0.5 * cos - 0.5 * sin, cy + 0.5 * sin + 0.5 * cos),
                new PlanPoint(cx - 0.5 * cos - 0.5 * sin, cy - 0.5 * sin + 0.5 * cos),
            };
        }

        static void VisitPolyBuckets(PlanPoint[] poly, int z, Action<StationCellKey> visit) {
            StationBlockPlans.PolygonBounds(poly, out double x0, out double y0, out double x1, out double y1);
            int ix0 = (int)Math.Floor(x0 + StationBlockPlans.Eps);
            int ix1 = (int)Math.Ceiling(x1 - StationBlockPlans.Eps);
            int iy0 = (int)Math.Floor(y0 + StationBlockPlans.Eps);
            int iy1 = (int)Math.Ceiling(y1 - StationBlockPlans.Eps);
            for (int x = ix0; x < ix1; x++)
                for (int y = iy0; y < iy1; y++)
                    visit(new StationCellKey(x, y, z));
        }

        /// <summary>
        /// Port of <c>joinOutdoorSurfacePlans</c> (<c>game/src/sim/outdoorSurfaces.ts</c>):
        /// clips newly placed sidewalk/lawn drafts against existing outdoor surface tiles at other
        /// angles (or already-clipped tiles) so angled seams join cleanly with zero overlap.
        /// </summary>
        static void JoinOutdoorSurfacePlans(
            StationIndex index,
            List<StationEditDraft> added,
            IReadOnlyList<StationCellKey> stroke,
            int axis,
            HashSet<string> replacedIds) {
            if (index == null || added.Count == 0 || stroke == null || stroke.Count == 0) return;
            var sidewalks = index.ModulesOfType("sidewalk");
            var lawns = index.ModulesOfType("lawn");
            if (sidewalks.Count == 0 && lawns.Count == 0) return;

            var zBounds = new Dictionary<int, (int X0, int X1, int Y0, int Y1)>();
            var wanted = new HashSet<StationCellKey>();
            for (int i = 0; i < stroke.Count; i++) {
                var c = stroke[i];
                wanted.Add(c);
                if (!zBounds.TryGetValue(c.Z, out var b)) {
                    zBounds[c.Z] = (c.X - 5, c.X + 5, c.Y - 5, c.Y + 5);
                } else {
                    if (c.X - 5 < b.X0) b.X0 = c.X - 5;
                    if (c.X + 5 > b.X1) b.X1 = c.X + 5;
                    if (c.Y - 5 < b.Y0) b.Y0 = c.Y - 5;
                    if (c.Y + 5 > b.Y1) b.Y1 = c.Y + 5;
                    zBounds[c.Z] = b;
                }
            }

            var nearby = new List<StationModuleRecord>();
            bool needJoin = false;
            void ScanList(IReadOnlyList<StationModuleRecord> list) {
                for (int i = 0; i < list.Count; i++) {
                    var m = list[i];
                    if (m == null || (replacedIds != null && replacedIds.Contains(m.Id))) continue;
                    if (!zBounds.TryGetValue(m.Z, out var b)) continue;
                    if (m.X < b.X0 || m.X > b.X1 || m.Y < b.Y0 || m.Y > b.Y1) continue;
                    nearby.Add(m);
                    if (m.EffectiveAxisDegrees != axis || m.Config.Has("patches")) needJoin = true;
                }
            }
            ScanList(sidewalks);
            ScanList(lawns);
            if (!needJoin || nearby.Count == 0) return;

            var fresh = new Dictionary<StationCellKey, StationEditDraft>(added.Count);
            for (int i = 0; i < added.Count; i++) {
                var d = added[i];
                fresh[new StationCellKey(d.X, d.Y, d.Z)] = d;
            }

            var occupied = new HashSet<StationCellKey>();
            var cuts = new Dictionary<StationCellKey, List<PlanPoint[]>>();
            for (int i = 0; i < nearby.Count; i++) {
                var m = nearby[i];
                var ck = new StationCellKey(m.X, m.Y, m.Z);
                if (m.EffectiveAxisDegrees == axis && wanted.Contains(ck)) occupied.Add(ck);
                StationSurfaceRules.TryReadPatches(m.Config, out var existingPatches);
                var polys = SurfaceWorldPolygons(m.X, m.Y, m.HasRailOffset, m.RailOffsetX, m.RailOffsetY, m.EffectiveRotation, existingPatches);
                for (int p = 0; p < polys.Count; p++) {
                    var poly = polys[p];
                    VisitPolyBuckets(poly, m.Z, k => {
                        if (!cuts.TryGetValue(k, out var bucket)) cuts[k] = bucket = new List<PlanPoint[]>();
                        bucket.Add(poly);
                    });
                }
            }
            if (cuts.Count == 0) return;

            var extras = new List<(PlanPoint[] Poly, int Z)>();
            var draftPatches = new Dictionary<StationEditDraft, List<double[]>>();
            for (int i = 0; i < stroke.Count; i++) {
                var cell = stroke[i];
                fresh.TryGetValue(cell, out var draft);
                if (draft == null && !occupied.Remove(cell)) continue;
                var source = draft != null
                    ? SurfaceWorldPolygons(draft.X, draft.Y, draft.HasRailOffset, draft.RailOffsetX, draft.RailOffsetY, draft.EffectiveRotation, null)[0]
                    : SurfaceWorldSquare(cell.X, cell.Y, axis);
                var near = new HashSet<PlanPoint[]>();
                VisitPolyBuckets(source, cell.Z, k => {
                    if (cuts.TryGetValue(k, out var bucket)) {
                        for (int b = 0; b < bucket.Count; b++) near.Add(bucket[b]);
                    }
                });
                var parts = new List<PlanPoint[]> { source };
                foreach (var cutter in near) {
                    var next = new List<PlanPoint[]>();
                    for (int p = 0; p < parts.Count; p++) {
                        var sub = StationBlockPlans.SubtractConvex(parts[p], cutter);
                        for (int s = 0; s < sub.Count; s++) next.Add(sub[s]);
                    }
                    parts = next;
                    if (parts.Count == 0) break;
                }
                if (draft == null) {
                    for (int p = 0; p < parts.Count; p++) extras.Add((parts[p], cell.Z));
                } else if (parts.Count != 1 || !ReferenceEquals(parts[0], source)) {
                    var localList = new List<double[]>(parts.Count);
                    for (int p = 0; p < parts.Count; p++) localList.Add(WorldPolyToSurfaceLocal(draft, parts[p]));
                    draftPatches[draft] = localList;
                    draft.SetJson("patches", StationSurfaceRules.SerializePatches(localList));
                }
            }

            for (int e = 0; e < extras.Count; e++) {
                var poly = extras[e].Poly;
                int z = extras[e].Z;
                double cx = 0, cy = 0;
                for (int k = 0; k < poly.Length; k++) { cx += poly[k].X; cy += poly[k].Y; }
                cx /= poly.Length; cy /= poly.Length;
                StationEditDraft owner = null;
                double best = double.PositiveInfinity;
                int fx = (int)Math.Floor(cx), fy = (int)Math.Floor(cy);
                for (int ix = fx - 5; ix <= fx + 5; ix++) {
                    for (int iy = fy - 5; iy <= fy + 5; iy++) {
                        if (!fresh.TryGetValue(new StationCellKey(ix, iy, z), out var c)) continue;
                        if (draftPatches.TryGetValue(c, out var dp) && dp.Count == 0) continue;
                        SurfaceCenter(c.X, c.Y, c.HasRailOffset, c.RailOffsetX, c.RailOffsetY, out double ox, out double oy);
                        double d = (ox - cx) * (ox - cx) + (oy - cy) * (oy - cy);
                        if (d < best) { best = d; owner = c; }
                    }
                }
                if (owner == null) {
                    for (int k = 0; k < added.Count; k++) {
                        var c = added[k];
                        if (c.Z != z) continue;
                        if (draftPatches.TryGetValue(c, out var dp) && dp.Count == 0) continue;
                        SurfaceCenter(c.X, c.Y, c.HasRailOffset, c.RailOffsetX, c.RailOffsetY, out double ox, out double oy);
                        double d = (ox - cx) * (ox - cx) + (oy - cy) * (oy - cy);
                        if (d < best) { best = d; owner = c; }
                    }
                }
                if (owner == null) continue;
                if (!draftPatches.TryGetValue(owner, out var ownerList)) {
                    ownerList = new List<double[]> { (double[])FullLocalSquare.Clone() };
                    draftPatches[owner] = ownerList;
                }
                ownerList.Add(WorldPolyToSurfaceLocal(owner, poly));
                owner.SetJson("patches", StationSurfaceRules.SerializePatches(ownerList));
            }
        }

        /// <summary>The outdoor branch of `equipmentReason`, in the source's own order.</summary>
        static StationSurfaceRefusal Check(StationCellEditWorld world, StationCellKey cell, int axis) {
            if (cell.Z < 0) return StationSurfaceRefusal.BelowGround;
            if (world.IsOpening(cell.X, cell.Y, cell.Z)) return StationSurfaceRefusal.Opening;
            var planIdx = world.Index?.PlanIndex;
            if (axis != 0 || (planIdx != null && planIdx.HasPlans)) {
                StationBlockAxis.OrientedCellCenter(cell.X, cell.Y, axis, out double cx, out double cy);
                var box = StationFootprints.OrientedBox(cx, cy, 0.5, 0.5, cell.Z + 1, cell.Z + 1.1, axis / 90.0);
                int x0 = (int)Math.Floor(box.X0) - 2, x1 = (int)Math.Ceiling(box.X1) + 2;
                int y0 = (int)Math.Floor(box.Y0) - 2, y1 = (int)Math.Ceiling(box.Y1) + 2;
                for (int sx = x0; sx <= x1; sx++) {
                    for (int sy = y0; sy <= y1; sy++) {
                        var above = world.Index.GetCell(sx, sy, cell.Z + 1);
                        if (above != null && above.IsSolid && box.Overlaps(StationFootprints.CellCollisionBox(above)))
                            return StationSurfaceRefusal.Occupied;
                    }
                }
                bool floorOk = (planIdx != null && planIdx.EntryAt(cx, cy, cell.Z, 1e-4) != null) ||
                               world.IsSolid(cell.X, cell.Y, cell.Z) ||
                               world.IsGround(cell.X, cell.Y, cell.Z) ||
                               world.IsExitFloor(cell.X, cell.Y, cell.Z) ||
                               StationFootprints.FlatRoofFloorLift(world.Index, cell.X, cell.Y, cell.Z) == 0.0;
                if (!floorOk) return StationSurfaceRefusal.Floor;
                if (world.IsTrackCell(cell.X, cell.Y, cell.Z)) return StationSurfaceRefusal.Track;
                return StationSurfaceRefusal.None;
            }
            if (world.IsSolid(cell.X, cell.Y, cell.Z + 1)) return StationSurfaceRefusal.Occupied;
            bool floor = world.IsSolid(cell.X, cell.Y, cell.Z) ||
                         world.IsGround(cell.X, cell.Y, cell.Z) ||
                         world.IsExitFloor(cell.X, cell.Y, cell.Z) ||
                         StationFootprints.FlatRoofFloorLift(world.Index, cell.X, cell.Y, cell.Z) == 0.0;
            if (!floor) return StationSurfaceRefusal.Floor;
            if (world.IsTrackCell(cell.X, cell.Y, cell.Z)) return StationSurfaceRefusal.Track;
            return StationSurfaceRefusal.None;
        }
    }
}

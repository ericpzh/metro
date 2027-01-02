using System;
using System.Collections.Generic;
using Metro.Sim;

namespace Metro.Build {
    /// <summary>
    /// The ceiling aim (`app/tools/moduleAim.ts` + `sim/placement.ts`): where a ceiling-hung
    /// piece anchors. A hung fitting hangs from the **underside** overhead — the lowest solid
    /// course whose own cell below is open air — so the pointer names the space it is in and the
    /// piece lands on that space's ceiling, not on the floor under it. A 站台 or 轨道桥 bed is a
    /// ceiling too: its deck is dug or hangs over void, so no cell marks it.
    ///
    /// A pointer that finds no ceiling falls back to the stand cell: the hit cell itself for a
    /// side hit, the cell below for a hit from underneath, and the placement cell otherwise.
    /// </summary>
    public static class StationCeilingAim {
        /// <summary>`isCeilingHung` for a palette piece: its type and (optional) own config.</summary>
        public static bool IsCeilingPiece(string type, ModuleConfig config = null) =>
            StationFootprints.IsCeilingHung(type ?? "", config ?? ModuleConfig.Empty);

        /// <summary>
        /// `moduleAim.ts` + `hungCeilingAim`: the anchor of a ceiling piece for one hit. A steel
        /// hanger beam or a hanger-compatible prop aimed at a cell spanned by an existing hanger
        /// keeps its stand anchor (`moduleAim.ts:34-38`); otherwise <paramref name="top"/> is the
        /// ceiling course overhead and the anchor is the air cell beneath it.
        /// </summary>
        public static StationPoint Aim(StationIndex index, StationPlacementRequest request, string type) {
            var hit = request.Hit;
            var stand = StandCell(hit);
            string kind = type ?? "";
            if (string.Equals(kind, "hanger", StringComparison.Ordinal) ||
                kind.StartsWith("hanger-", StringComparison.Ordinal)) {
                if (index != null && hit.PlaceZ < hit.Z)
                    return new StationPoint(hit.X, hit.Y,
                        StationWallAim.ExposedFloorZ(index, hit.X, hit.Y, hit.Z - 1) ?? hit.PlaceZ);
                if (index != null && StationWallAim.IsSide(hit))
                    return new StationPoint(hit.PlaceX, hit.PlaceY, StationWallAim.AnchorZ(index, hit.PlaceX, hit.PlaceY, hit.Z));
                return stand;
            }
            bool hangerProp = request.Carried != null
                ? StationModulePlacement.HangerAcceptsPiece(
                    request.Carried.Type,
                    request.Carried.Config.Text("variant"),
                    request.Carried.Config.Text("mount"))
                : IsHangerPropPalette(kind);
            if (hangerProp && index != null) {
                int sx = (int)Math.Round(stand.X);
                int sy = (int)Math.Round(stand.Y);
                int sz = (int)Math.Round(stand.Z);
                if (HangerCellAt(index, sx, sy, sz)) return stand;
            }
            bool side = hit.PlaceX != hit.X || hit.PlaceY != hit.Y;
            int x = side ? hit.PlaceX : hit.X;
            int y = side ? hit.PlaceY : hit.Y;
            // Only a slab's own underside aimed at is the ceiling itself; every other hit looks
            // above the block the pointer is on.
            int from = !side && hit.PlaceZ < hit.Z ? hit.Z : hit.Z + 1;
            if (index != null && TryTopBlockZ(index, x, y, from, out double top))
                return new StationPoint(x, y, Math.Ceiling(top) - 1);
            return stand;
        }

        public static bool IsHangerPropPalette(string type) {
            switch (type ?? "") {
                case "tv":
                case "tv-double":
                case "clock":
                case "clock-digital":
                case "clock-countdown":
                case "cctv":
                case "cctv-ptz":
                case "cctv-dome":
                case "sign":
                case "sign-ceiling":
                case "light":
                case "light-circular":
                case "light-rectangular":
                case "vent":
                case "monitor":
                case "monitor-ceiling":
                    return true;
                default:
                    return false;
            }
        }

        public static bool HangerCellAt(StationIndex index, int x, int y, int z) {
            if (index == null) return false;
            var hangers = index.ModulesOfType("hanger");
            for (int h = 0; h < hangers.Count; h++) {
                var hanger = hangers[h];
                if (hanger == null || hanger.Z != z) continue;
                int width = Math.Max(1, hanger.Width);
                for (int i = 0; i < width; i++) {
                    StationFootprints.RotateLocal(hanger.Rotation, i, 0, out var dx, out var dy);
                    StationBlockAxis.AxisStep(hanger.X, hanger.Y, hanger.Z, hanger.Axis, (int)Math.Round(dx), (int)Math.Round(dy), out int nx, out int ny);
                    if (nx == x && ny == y) {
                        return true;
                    }
                }
            }
            return false;
        }

        /// <summary>True when a track's bed or round-tunnel casing underside covers <c>(x, y)</c>.</summary>
        public static bool TrackUndersideCovers(StationModuleRecord track, int x, int y) {
            if (track == null || !string.Equals(track.Type, "track", StringComparison.Ordinal)) return false;
            if (StationTunnelRules.IsRound(track.Config))
                return StationTunnelRules.Contains(track, x, y, track.Z);
            return StationRailRules.Covers(track, x, y, track.Z);
        }

        /// <summary>Port of <c>sim/placement.ts:flatRoofUnderside</c>: underside elevation of a flat thin roof.</summary>
        public static bool TryFlatRoofUnderside(StationModuleRecord roof, out double underside) {
            underside = 0;
            if (roof == null || !string.Equals(roof.Type, "roof", StringComparison.Ordinal)) return false;
            if (!string.IsNullOrEmpty(roof.Config.Text("variant"))) return false;
            string snap = roof.Config.Text("plateSnap");
            if (string.Equals(snap, "lower", StringComparison.Ordinal)) {
                underside = roof.Z;
                return true;
            }
            if (string.Equals(snap, "upper", StringComparison.Ordinal)) {
                underside = roof.Z + 0.75;
                return true;
            }
            underside = roof.Z + 1 + StationRoofRules.Base;
            return true;
        }

        /// <summary>True when a flat thin roof covers plan cell <c>(x, y)</c>.</summary>
        public static bool FlatRoofCovers(StationModuleRecord roof, int x, int y) {
            if (roof == null) return false;
            StationBlockAxis.RotateLocal(-roof.EffectiveRotation,
                x - roof.X - roof.RailOffsetX, y - roof.Y - roof.RailOffsetY, out double i, out double j);
            int width = Math.Max(1, roof.Width);
            int depth = Math.Max(1, roof.Depth);
            if (roof.Axis != 0 || roof.HasRailOffset)
                return i >= -0.5 - 1e-6 && i < width - 0.5 + 1e-6 && j >= -0.5 - 1e-6 && j < depth - 0.5 + 1e-6;
            return i >= -1e-9 && i < width - 1e-9 && j >= -1e-9 && j < depth - 1e-9;
        }

        static bool HasFlatRoofUndersideAt(StationIndex index, int x, int y, double targetUnderside) {
            var roofs = index.ModulesOfType("roof");
            for (int i = 0; i < roofs.Count; i++) {
                var roof = roofs[i];
                if (!TryFlatRoofUnderside(roof, out double underside)) continue;
                if (Math.Abs(underside - targetUnderside) > 1e-9) continue;
                if (FlatRoofCovers(roof, x, y)) return true;
            }
            return false;
        }

        /// <summary>
        /// Port of <c>sim/placement.ts:directOverheadCeiling</c>: the underside elevation of a
        /// solid cell, virtual street, track underside, or flat thin roof directly over <c>(x, y, z)</c>.
        /// </summary>
        public static bool TryDirectOverheadCeiling(StationIndex index, int x, int y, int z, out double ceiling) =>
            TryDirectOverheadCeiling(index, x, y, z, 0, out ceiling);

        public static bool TryDirectOverheadCeiling(StationIndex index, int x, int y, int z, int axis, out double ceiling) {
            ceiling = 0;
            if (index == null) return false;
            if (StationFootprints.IsSolidAt(index, x, y, z)) return false;
            var planIdx = index.PlanIndex;
            if (planIdx != null && planIdx.HasPlans) {
                double wx = x + 0.5, wy = y + 0.5;
                if (axis != 0) StationBlockAxis.OrientedCellCenter(x, y, axis, out wx, out wy);
                if (planIdx.EntryAt(wx, wy, z, 1e-4) != null) return false;
            }
            if (HasFlatRoofUndersideAt(index, x, y, z + 0.75)) {
                ceiling = z + 0.75;
                return true;
            }
            int over = z + 1;
            if (planIdx != null && planIdx.HasPlans) {
                double wx = x + 0.5, wy = y + 0.5;
                if (axis != 0) StationBlockAxis.OrientedCellCenter(x, y, axis, out wx, out wy);
                if (planIdx.EntryAt(wx, wy, over, 1e-4) != null) {
                    ceiling = over;
                    return true;
                }
            }
            if (StationFootprints.IsSolidAt(index, x, y, over)) {
                ceiling = over;
                return true;
            }
            var tracks = index.ModulesOfType("track");
            for (int i = 0; i < tracks.Count; i++) {
                var track = tracks[i];
                if (track == null || track.Z - 1 != over) continue;
                if (TrackUndersideCovers(track, x, y)) {
                    ceiling = over;
                    return true;
                }
            }
            if (HasFlatRoofUndersideAt(index, x, y, over)) {
                ceiling = over;
                return true;
            }
            return false;
        }

        /// <summary>Port of <c>sim/placement.ts:topBlockOver</c>.</summary>
        public static bool TopBlockOver(StationIndex index, int x, int y, int z, int axis = 0) =>
            TryDirectOverheadCeiling(index, x, y, z, axis, out _);

        public enum CeilingMountKind {
            TopBlock = 0,
            HangerRoof = 1,
            HangerPost = 2,
            Ceiling = 3,
            AuthoredAnchor = 4,
            Fallback = 5,
        }

        /// <summary>
        /// Port of <c>sim/placement.ts:resolveCeilingMount</c>: the single canonical world Z
        /// of the ceiling underside a hung piece attaches to. An explicit <c>ceilingAnchored</c>
        /// flag keeps its position at <c>module.Z + 1</c> when the ceiling above it is removed
        /// instead of jumping upwards to a higher slab.
        /// </summary>
        public static double ResolveCeilingZ(StationIndex index, StationModuleRecord module,
            double fallbackCeiling, out CeilingMountKind kind) {
            if (module == null) { kind = CeilingMountKind.Fallback; return fallbackCeiling; }
            if (index != null) {
                if (TryDirectOverheadCeiling(index, module.X, module.Y, module.Z, module.Axis, out double direct)) {
                    kind = CeilingMountKind.TopBlock;
                    return direct;
                }
                bool isHanger = string.Equals(module.Type, "hanger", StringComparison.Ordinal);
                bool anyHanger = false;
                bool roofHanger = false;
                if (!isHanger && StationFootprints.IsCeilingHung(module)) {
                    var hangers = index.ModulesOfType("hanger");
                    for (int i = 0; i < hangers.Count; i++) {
                        var h = hangers[i];
                        if (!StationModulePlacement.HangerSupports(h, module)) continue;
                        anyHanger = true;
                        if (string.Equals(h.Config.Text("mount"), "roof", StringComparison.Ordinal)) {
                            roofHanger = true;
                            break;
                        }
                    }
                }
                if (anyHanger) {
                    kind = roofHanger ? CeilingMountKind.HangerRoof : CeilingMountKind.HangerPost;
                    return module.Z + 1 + (roofHanger ? 3.8 : 2.8);
                }
                if (module.CeilingAnchored) {
                    kind = CeilingMountKind.AuthoredAnchor;
                    return module.Z + 1;
                }
                if (StationFootprints.IsCeilingHung(module) &&
                    TryTopBlockZ(index, module.X, module.Y, module.Z + 1 + 1e-6, module.Axis, out double above)) {
                    kind = CeilingMountKind.Ceiling;
                    return above;
                }
            }
            if (module.CeilingAnchored) {
                kind = CeilingMountKind.AuthoredAnchor;
                return module.Z + 1;
            }
            kind = CeilingMountKind.Fallback;
            return fallbackCeiling;
        }

        /// <summary>
        /// Port of <c>sim/placement.ts:reconcileCeilingModule</c>: compute the canonical saved
        /// <c>z</c> and <c>ceilingAnchored</c> for a non-hanger ceiling-hung module against
        /// the current grid. Returns true when either field needs updating.
        /// </summary>
        public static bool TryReconcile(StationIndex index, StationModuleRecord module,
            out int nextZ, out bool nextCeilingAnchored) {
            nextZ = module?.Z ?? 0;
            nextCeilingAnchored = module?.CeilingAnchored ?? false;
            if (index == null || module == null ||
                string.Equals(module.Type, "hanger", StringComparison.Ordinal) ||
                !StationFootprints.IsCeilingHung(module)) {
                return false;
            }
            double ceiling = ResolveCeilingZ(index, module, module.Z + index.StoreyHeight, out var kind);
            switch (kind) {
                case CeilingMountKind.TopBlock:
                    nextZ = module.Z;
                    nextCeilingAnchored = true;
                    break;
                case CeilingMountKind.Ceiling:
                    nextZ = (int)Math.Ceiling(ceiling) - 1;
                    nextCeilingAnchored = true;
                    break;
                case CeilingMountKind.HangerRoof:
                case CeilingMountKind.HangerPost:
                    nextZ = module.Z;
                    nextCeilingAnchored = false;
                    break;
                default:
                    return false;
            }
            return nextZ != module.Z || nextCeilingAnchored != module.CeilingAnchored;
        }

        /// <summary>`ceilingMountStandCell`: the three fallbacks an aim with no ceiling above reads.</summary>
        public static StationPoint StandCell(StationPlacementHit hit) {
            int dz = hit.PlaceZ - hit.Z;
            if (dz == 1) return new StationPoint(hit.X, hit.Y, hit.Z);
            if (dz == -1) return new StationPoint(hit.X, hit.Y, hit.PlaceZ);
            if (hit.PlaceX == hit.X && hit.PlaceY == hit.Y) return new StationPoint(hit.X, hit.Y, hit.Z);
            return new StationPoint(hit.PlaceX, hit.PlaceY, hit.PlaceZ);
        }

        /// <summary>
        /// `topBlockZ`: the lowest solid course, track underside, or flat thin roof underside at or
        /// above <paramref name="from"/> whose own cell below is open air — the first **underside** overhead.
        /// </summary>
        public static bool TryTopBlockZ(StationIndex index, int x, int y, double from, out double top) {
            return TryTopBlockZ(index, x, y, from, 0, out top);
        }

        public static bool TryTopBlockZ(StationIndex index, int x, int y, double from, int axis, out double top) {
            top = double.PositiveInfinity;
            bool found = false;
            var bounds = index.Bounds;
            var planIdx = index.PlanIndex;
            double wx = x + 0.5, wy = y + 0.5;
            if (axis != 0) StationBlockAxis.OrientedCellCenter(x, y, axis, out wx, out wy);
            if (!bounds.IsEmpty) {
                int minZ = Math.Max((int)Math.Ceiling(from), bounds.MinZ);
                for (int z = minZ; z <= bounds.MaxZ; z++) {
                    bool solidHere = false;
                    if (planIdx != null && planIdx.HasPlans && planIdx.EntryAt(wx, wy, z, 1e-4) != null) {
                        solidHere = true;
                    } else if (x >= bounds.MinX && x <= bounds.MaxX && y >= bounds.MinY && y <= bounds.MaxY) {
                        var cell = index.GetCell(x, y, z);
                        solidHere = cell != null && cell.IsSolid && !cell.HasPlan;
                    }
                    if (!solidHere) continue;
                    bool solidBelow = (planIdx != null && planIdx.HasPlans && planIdx.EntryAt(wx, wy, z - 1, 1e-4) != null) ||
                        (index.GetCell(x, y, z - 1) is StationCellRecord below && below.IsSolid && !below.HasPlan);
                    if (solidBelow) continue;
                    top = z;
                    found = true;
                    break;
                }
            }
            var tracks = index.ModulesOfType("track");
            for (int i = 0; i < tracks.Count; i++) {
                var module = tracks[i];
                if (module == null) continue;
                int underside = module.Z - 1;
                if (underside < from - 1e-9 || (found && underside >= top)) continue;
                if (!TrackUndersideCovers(module, x, y)) continue;
                var below = index.GetCell(x, y, underside - 1);
                if (below != null && below.IsSolid) continue;
                top = underside;
                found = true;
            }
            var roofs = index.ModulesOfType("roof");
            for (int i = 0; i < roofs.Count; i++) {
                var roof = roofs[i];
                if (!TryFlatRoofUnderside(roof, out double underside)) continue;
                if (underside < from - 1e-9 || (found && underside >= top)) continue;
                if (!FlatRoofCovers(roof, x, y)) continue;
                int belowZ = (int)Math.Ceiling(underside) - 1;
                var below = index.GetCell(x, y, belowZ);
                if (below != null && below.IsSolid) continue;
                top = underside;
                found = true;
            }
            int ground = (int)Math.Round(StationFootprints.GroundZ);
            if (from <= ground + 1e-9 && (!found || top > ground) && !StationFootprints.IsGroundHole(index, x, y)) {
                var belowGround = index.GetCell(x, y, ground - 1);
                if (belowGround == null || !belowGround.IsSolid) {
                    top = ground;
                    found = true;
                }
            }
            return found;
        }

        /// <summary>Integer-ceiling overload of <see cref="TryTopBlockZ(StationIndex,int,int,double,out double)"/>.</summary>
        public static bool TryTopBlockZ(StationIndex index, int x, int y, int from, out int top) {
            if (TryTopBlockZ(index, x, y, (double)from, out double raw)) {
                top = (int)Math.Ceiling(raw);
                return true;
            }
            top = int.MaxValue;
            return false;
        }
    }
}

using System;
using Metro.Sim;

namespace Metro.Build {
    /// <summary>
    /// The wall aim (`app/tools/moduleAim.ts`'s wall branch): where a wall-mounted piece
    /// anchors. A wall piece is hung on the **face** of a column, so the pointer's hit names the
    /// course and the piece stands on the floor at the foot of that column  the exposed floor
    /// in front of it, or the column's own base when the column starts below the floor.
    ///
    /// A 玻璃板 that is **not** floor-standing is the one piece that follows the aimed course
    /// instead (`wallMountFollowsCourse`), because its size is a band of wall: it is a window
    /// placed where the player aims it, not cladding at whatever height the floor happens to be.
    /// </summary>
    public static class StationWallAim {
        /// <summary>`wallMountFollowsCourse`: non-floor-standing glass panels and wall mirrors follow the aimed course.</summary>
        public static bool FollowsCourse(string type, ModuleConfig config) {
            if (string.Equals(type, "mirror", StringComparison.Ordinal)) return true;
            if (!string.Equals(type, "glass", StringComparison.Ordinal)) return false;
            return !StationFootprints.GlassStandsOnFloor(config ?? ModuleConfig.Empty);
        }

        public static bool IsSide(StationPlacementHit hit) =>
            hit.X != hit.PlaceX || hit.Y != hit.PlaceY;

        public static int FaceRotation(StationPlacementHit hit, int fallback) {
            if (!IsSide(hit)) return fallback;
            int dx = hit.X - hit.PlaceX, dy = hit.Y - hit.PlaceY;
            for (int rot = 0; rot < 4; rot++) {
                StationFootprints.WallSide(rot, out var x, out var y);
                if (x == dx && y == dy) return rot;
            }
            return fallback;
        }

        public static void AlignDecor(StationEditDraft draft, StationPlacementHit hit) {
            if (!IsSide(hit)) return;
            var record = StationModulePlacement.ToRecord(draft);
            if (record.Type == "exit" || record.Type == "urinal" || record.Type == "tvm" || !StationFootprints.IsWallMounted(record) ||
                !StationFootprints.TryClearance(record, out var box, out _)) return;
            double height = box.Z1 - box.Z0;
            double inset = (record.Type == "sign" || record.Type == "tunnel-fixture") && height < 1 ? (1 - height) / 2 : 0;
            double z = record.ExactZ + hit.Z + inset - box.Z0;
            if (StationFootprints.IsWallLight(record.Type, record.Config) ||
                StationFootprints.IsWallExitLight(record.Type, record.Config) ||
                StationFootprints.IsWallAcUnit(record.Type, record.Config) ||
                (record.Type == "sign" && record.Config.Text("mount") == "bracket"))
                z = hit.Z - 1;
            if (record.Type == "calligraphy") z = Math.Floor(z + 0.5);
            draft.ExactZ = z;
            draft.Z = (int)Math.Truncate(z);
        }

        public static void SnapFixture(StationIndex index, StationEditDraft draft, StationPlacementRequest request) {
            draft.Config.Remove("wallFace");
            draft.JsonKeys.Remove("wallFace");
            if (draft.Type == "calligraphy") {
                draft.Config.Remove("pillarId");
                if (draft.Text("axis") == "v" && request.ModulePoint.HasValue &&
                    index.TryGetModule(request.TargetModuleId, out var pillar) && pillar.Type == "pillar" &&
                    pillar.Config.Text("size") == "thick") {
                    var point = request.ModulePoint.Value;
                    double rawDx = point.X - (pillar.X + 0.5 + pillar.RailOffsetX);
                    double rawDy = point.Y - (pillar.Y + 0.5 + pillar.RailOffsetY);
                    double dx = rawDx, dy = rawDy;
                    if (pillar.Axis != 0) StationBlockAxis.RotateLocal(-pillar.Axis / 90.0, rawDx, rawDy, out dx, out dy);
                    draft.Rotation = Math.Abs(dx) > Math.Abs(dy) ? (dx > 0 ? 3 : 1) : (dy > 0 ? 0 : 2);
                    draft.X = pillar.X;
                    draft.Y = pillar.Y;
                    draft.Z = (int)Math.Floor(point.Z) - 1;
                    draft.ExactZ = null;
                    draft.Axis = pillar.Axis;
                    draft.HasRailOffset = pillar.HasRailOffset;
                    draft.RailOffsetX = pillar.RailOffsetX;
                    draft.RailOffsetY = pillar.RailOffsetY;
                    draft.Set("pillarId", pillar.Id);
                    return;
                }
            }
            if (draft.Type == "sign" && draft.Text("mount") == "bracket") {
                draft.Config.Remove("pillarId");
                draft.Config.Remove("bracketOffset");
                draft.JsonKeys.Remove("bracketOffset");
                draft.Config.Remove("bracketFace");
                draft.JsonKeys.Remove("bracketFace");
                var faceHit = request.Hit;
                var cell = index.GetCell(faceHit.X, faceHit.Y, faceHit.Z);
                if (!request.ModulePoint.HasValue && cell?.IsSolid == true &&
                    (!StationCellRules.ShapeOf(cell.Tags).IsFull || cell.HasPlan)) {
                    if (!StationBracketFaces.Snap(cell, faceHit, out var face)) {
                        draft.ExactZ = null;
                        return;
                    }
                    draft.X = faceHit.X;
                    draft.Y = faceHit.Y;
                    draft.Z = faceHit.Z - 1;
                    draft.ExactZ = draft.Z;
                    draft.Rotation = StationFootprints.NormRot((int)Math.Round(face.Turn));
                    draft.SetJson("bracketFace", face.Json());
                    return;
                }
                StationModuleRecord bracketCover = null;
                if (request.ModulePoint.HasValue && index.TryGetModule(request.TargetModuleId, out var targetMod) &&
                    StationBracketFaces.IsPsdEndCover(targetMod)) {
                    bracketCover = targetMod;
                } else if (!request.ModulePoint.HasValue) {
                    bracketCover = StationBracketFaces.FindPsdEndCoverAt(index, faceHit.X, faceHit.Y, faceHit.Z);
                }
                if (bracketCover != null) {
                    if (!StationBracketFaces.SnapOnCover(bracketCover, faceHit, out var face)) {
                        draft.ExactZ = null;
                        return;
                    }
                    draft.X = bracketCover.X;
                    draft.Y = bracketCover.Y;
                    draft.Z = bracketCover.Z - 1;
                    draft.ExactZ = draft.Z;
                    draft.Rotation = StationFootprints.NormRot((int)Math.Round(face.Turn));
                    draft.SetJson("bracketFace", face.Json());
                    return;
                }
                if (!request.ModulePoint.HasValue || !index.TryGetModule(request.TargetModuleId, out var pillar) || pillar.Type != "pillar") return;
                var point = request.ModulePoint.Value;
                if (pillar.Axis != 0) {
                    StationFootprints.PillarOffset(pillar, out double pox, out double poy);
                    double cx = pillar.X + 0.5 + pillar.RailOffsetX + pox;
                    double cy = pillar.Y + 0.5 + pillar.RailOffsetY + poy;
                    StationBlockAxis.RotateLocal(-pillar.Axis / 90.0, point.X - cx, point.Y - cy, out double ldx, out double ldy);
                    int localRot = Math.Abs(ldx) > Math.Abs(ldy) ? (ldx > 0 ? 3 : 1) : (ldy > 0 ? 0 : 2);
                    double turn = localRot + pillar.Axis / 90.0;
                    StationBlockAxis.RotateLocal(turn, 0, -1, out double sx, out double sy);
                    double radius = StationFootprints.PillarWidth(pillar) * 0.5 - (pillar.Config.Text("size") == "thick" ? 0.012 : 0);
                    draft.X = pillar.X;
                    draft.Y = pillar.Y;
                    draft.ExactZ = Math.Floor(point.Z) - 1;
                    draft.Z = (int)Math.Truncate(draft.ExactZ.Value);
                    draft.Rotation = StationFootprints.NormRot((int)Math.Round(turn));
                    draft.Set("pillarId", pillar.Id);
                    var bFace = new StationBracketFaces.Pose((cx - pillar.X) - sx * radius, (cy - pillar.Y) - sy * radius, turn, 0);
                    draft.SetJson("bracketFace", bFace.Json());
                    return;
                }
                if (!IsSide(request.Hit)) return;
                StationFootprints.PillarOffset(pillar, out double pillarOffsetX, out double pillarOffsetY);
                draft.Rotation = FaceRotation(request.Hit, draft.Rotation);
                StationFootprints.WallSide(draft.Rotation, out int wsx, out int wsy);
                double pRadius = StationFootprints.PillarWidth(pillar) * 0.5 - (pillar.Config.Text("size") == "thick" ? 0.012 : 0);
                draft.X = pillar.X;
                draft.Y = pillar.Y;
                draft.ExactZ = Math.Floor(point.Z) - 1;
                draft.Z = (int)Math.Truncate(draft.ExactZ.Value);
                draft.Set("pillarId", pillar.Id);
                var format = System.Globalization.CultureInfo.InvariantCulture;
                draft.SetJson("bracketOffset", "{\"x\":" + (pillarOffsetX - wsx * (0.5 + pRadius)).ToString("R", format) +
                    ",\"y\":" + (pillarOffsetY - wsy * (0.5 + pRadius)).ToString("R", format) + "}");
                return;
            }
            if (draft.Type == "sign" && draft.Text("mount") == "wall") {
                draft.Config.Remove("boothId");
                draft.Config.Remove("boothOffset");
                draft.JsonKeys.Remove("boothOffset");
                if (request.ModulePoint.HasValue && index.TryGetModule(request.TargetModuleId, out var booth)) {
                    if (booth.Type == "sign" && !index.TryGetModule(booth.Config.Text("boothId"), out booth)) booth = null;
                    if (booth != null && booth.Type == "booth") {
                        var hit = request.ModulePoint.Value;
                        double[] distance = { Math.Abs(hit.Y - booth.Y), Math.Abs(hit.Y - booth.Y - booth.Height),
                            Math.Abs(hit.X - booth.X), Math.Abs(hit.X - booth.X - booth.Width) };
                        int side = 0;
                        for (int i = 1; i < distance.Length; i++) if (distance[i] < distance[side]) side = i;
                        double cx = booth.X + booth.Width * 0.5, cy = booth.Y + booth.Height * 0.5;
                        draft.X = side == 2 ? booth.X - 1 : side == 3 ? booth.X + booth.Width : (int)Math.Floor(cx - 0.5);
                        draft.Y = side == 0 ? booth.Y - 1 : side == 1 ? booth.Y + booth.Height : (int)Math.Floor(cy - 0.5);
                        draft.Rotation = side == 0 ? 2 : side == 1 ? 0 : side == 2 ? 1 : 3;
                        draft.Z = booth.Z;
                        draft.ExactZ = null;
                        draft.Set("boothId", booth.Id);
                        var invariant = System.Globalization.CultureInfo.InvariantCulture;
                        double ox = side < 2 ? cx - draft.X - 0.5 : 0;
                        double oy = side >= 2 ? cy - draft.Y - 0.5 : 0;
                        draft.SetJson("boothOffset", "{\"x\":" + ox.ToString("R", invariant) +
                            ",\"y\":" + oy.ToString("R", invariant) + "}");
                        return;
                    }
                }
            }
            if (draft.Type != "calligraphy" && !(draft.Type == "sign" && draft.Text("mount") == "bracket"))
                draft.Config.Remove("pillarId");
            var wallRecord = StationModulePlacement.ToRecord(draft);
            if (!StationFootprints.IsWallMounted(wallRecord)) return;
            if (request.ModulePoint.HasValue && !string.IsNullOrEmpty(request.TargetModuleId)) {
                if (index.TryGetModule(request.TargetModuleId, out var hostCover) &&
                    StationBracketFaces.IsPsdEndCover(hostCover)) {
                    if (!StationFootprints.TryWallFaceSpec(wallRecord, out var coverSpec)) return;
                    if (!StationBracketFaces.SnapWallFaceOnCover(index, hostCover, request.Hit, coverSpec, out var coverFace)) return;
                    draft.X = hostCover.X;
                    draft.Y = hostCover.Y;
                    draft.Rotation = StationFootprints.NormRot((int)Math.Round(coverFace.Turn));
                    draft.SetJson("wallFace", coverFace.Json());
                    return;
                }
                if (StationFootprints.AllowsNarrowWallFace(wallRecord) &&
                    index.TryGetModule(request.TargetModuleId, out var hostPillar) &&
                    hostPillar.Type == "pillar" && hostPillar.Config.Text("size") == "thick") {
                    var point = request.ModulePoint.Value;
                    StationFootprints.PillarOffset(hostPillar, out double ox, out double oy);
                    double cx = hostPillar.X + 0.5 + hostPillar.RailOffsetX + ox;
                    double cy = hostPillar.Y + 0.5 + hostPillar.RailOffsetY + oy;
                    double rawDx = point.X - cx;
                    double rawDy = point.Y - cy;
                    double dx = rawDx, dy = rawDy;
                    if (hostPillar.Axis != 0) StationBlockAxis.RotateLocal(-hostPillar.Axis / 90.0, rawDx, rawDy, out dx, out dy);
                    int rot = Math.Abs(dx) > Math.Abs(dy) ? (dx > 0 ? 3 : 1) : (dy > 0 ? 0 : 2);
                    double turn = rot + hostPillar.Axis / 90.0;
                    StationBlockAxis.RotateLocal(turn, 0, -1, out double sx, out double sy);
                    double radius = StationFootprints.PillarWidth(hostPillar) * 0.5 - 0.012;
                    int course = (int)Math.Floor(point.Z);
                    double z = course - 1;
                    if (draft.Type == "tunnel-fixture" && StationFootprints.TryClearance(wallRecord, out var fbox, out _)) {
                        double fh = fbox.Z1 - fbox.Z0;
                        double inset = fh < 1 ? (1 - fh) / 2 : 0;
                        z = wallRecord.ExactZ + course + inset - fbox.Z0;
                    }
                    draft.X = hostPillar.X;
                    draft.Y = hostPillar.Y;
                    draft.ExactZ = z;
                    draft.Z = (int)Math.Truncate(z);
                    draft.Rotation = StationFootprints.NormRot((int)Math.Round(turn));
                    draft.Set("pillarId", hostPillar.Id);
                    var pFace = new StationBracketFaces.Pose((cx - hostPillar.X) - sx * radius, (cy - hostPillar.Y) - sy * radius, turn, 0);
                    draft.SetJson("wallFace", pFace.Json());
                }
                return;
            }
            var wallHit = request.Hit;
            var backingCell = index.GetCell(wallHit.X, wallHit.Y, wallHit.Z);
            if (!StationFootprints.TryWallFaceSpec(wallRecord, out var wallSpec)) return;
            if (backingCell?.IsSolid != true || (StationCellRules.ShapeOf(backingCell.Tags).IsFull && !backingCell.HasPlan)) {
                var coverAt = StationBracketFaces.FindPsdEndCoverAt(index, wallHit.X, wallHit.Y, wallHit.Z);
                if (coverAt == null || !StationBracketFaces.SnapWallFaceOnCover(index, coverAt, wallHit, wallSpec, out var coverFace)) return;
                draft.X = coverAt.X;
                draft.Y = coverAt.Y;
                draft.Rotation = StationFootprints.NormRot((int)Math.Round(coverFace.Turn));
                draft.SetJson("wallFace", coverFace.Json());
                return;
            }
            if (!StationBracketFaces.SnapWallFace(index, backingCell, wallHit, wallSpec, out var wallFace)) return;
            draft.X = wallHit.X;
            draft.Y = wallHit.Y;
            draft.Rotation = StationFootprints.NormRot((int)Math.Round(wallFace.Turn));
            draft.SetJson("wallFace", wallFace.Json());
        }

        public static bool SupportsFixture(StationModuleRecord support, StationModuleRecord fixture) {
            if (support.Type == "pillar" && support.Config.Text("size") == "thick" &&
                fixture.Type == "calligraphy" && fixture.Config.Text("axis") == "v" &&
                fixture.Config.Text("pillarId") == support.Id && fixture.X == support.X && fixture.Y == support.Y) {
                double bottom = fixture.ExactZ + 0.4;
                double top = support.Z + support.Config.Number("height", 5);
                return bottom >= support.Z + 0.1 && bottom + fixture.PanelHeight <= top - 0.1;
            }
            if (support.Type == "pillar" && fixture.Type == "sign" && fixture.Config.Text("mount") == "bracket" &&
                fixture.Config.Text("pillarId") == support.Id && fixture.X == support.X && fixture.Y == support.Y) {
                return StationFootprints.TryClearance(support, out var pillarBox, out _) &&
                    StationFootprints.TryClearance(fixture, out var signBox, out _) &&
                    signBox.Z0 >= pillarBox.Z0 && signBox.Z1 <= pillarBox.Z1;
            }
            if (support.Type == "pillar" && support.Config.Text("size") == "thick" &&
                StationFootprints.AllowsNarrowWallFace(fixture) &&
                !(fixture.Type == "sign" && fixture.Config.Text("mount") == "bracket") &&
                fixture.Config.Text("pillarId") == support.Id && fixture.X == support.X && fixture.Y == support.Y &&
                StationBracketFaces.TryWallFace(fixture.Config, out _)) {
                return StationFootprints.TryClearance(support, out var pillarBox, out _) &&
                    StationFootprints.TryClearance(fixture, out var fixBox, out _) &&
                    fixBox.Z0 >= pillarBox.Z0 - 1e-8 && fixBox.Z1 <= pillarBox.Z1 + 1e-8;
            }
            if (support.Type != "booth" || fixture.Type != "sign" ||
                fixture.Config.Text("mount") != "wall" || fixture.Config.Text("boothId") != support.Id) return false;
            double cx = support.X + support.Width * 0.5, cy = support.Y + support.Height * 0.5;
            int rot = StationFootprints.NormRot(fixture.Rotation);
            int x = rot == 1 ? support.X - 1 : rot == 3 ? support.X + support.Width : (int)Math.Floor(cx - 0.5);
            int y = rot == 2 ? support.Y - 1 : rot == 0 ? support.Y + support.Height : (int)Math.Floor(cy - 0.5);
            double width = rot % 2 == 0 ? support.Width : support.Height;
            return fixture.X == x && fixture.Y == y && fixture.Z == support.Z &&
                StationFootprints.SignBoardWidth(fixture.Config) <= width - 0.36;
        }

        /// <summary>
        /// `wallMountStandCell`: the anchor of a wall piece for one hit. <paramref name="followCourse"/>
        /// pins a glass panel to the course it was aimed at; every other wall piece stands on the
        /// floor at the foot of the column.
        /// </summary>
        public static StationPoint StandCell(StationIndex index, StationPlacementHit hit, bool snapToSolidBlock,
            bool followCourse) {
            int cx = hit.X, cy = hit.Y, cz = hit.Z;
            var column = index != null ? index.GetCell(cx, cy, cz) : null;
            bool onWall = column != null && column.IsSolid &&
                          (snapToSolidBlock || StationCellRules.IsWallBlock(column.Tags));
            bool side = hit.PlaceX != cx || hit.PlaceY != cy;
            if (side) {
                bool coveredAbove = index != null && StationFootprints.IsSolidAt(index, cx, cy, cz + 1);
                bool columnBelow = followCourse && column != null && column.IsSolid &&
                                   StationFootprints.IsSolidAt(index, cx, cy, cz - 1);
                if (followCourse && (onWall || coveredAbove || columnBelow))
                    return new StationPoint(hit.PlaceX, hit.PlaceY, cz - 1);
                return new StationPoint(hit.PlaceX, hit.PlaceY, AnchorZ(index, hit.PlaceX, hit.PlaceY, cz));
            }
            if (!onWall) return new StationPoint(cx, cy, cz);
            return new StationPoint(cx, cy, ExposedFloorZ(index, cx, cy, cz) ?? WallBaseZ(index, cx, cy, cz) ?? cz);
        }

        /// <summary>`wallAnchorZ`: the highest support at or below the aimed course.</summary>
        public static int AnchorZ(StationIndex index, int x, int y, int below) {
            int? exposed = ExposedFloorZ(index, x, y, below);
            int? baseZ = WallBaseZ(index, x, y, below);
            int z = Math.Max(exposed ?? int.MinValue, baseZ ?? int.MinValue);
            return z == int.MinValue ? below : z;
        }

        /// <summary>
        /// `exposedFloorZ`: the highest solid **non-wall** course at or below `below` whose own
        /// cell above is open air, or the street at grade. A wall course is not a floor, so the
        /// column's own blocks never answer this.
        /// </summary>
        public static int? ExposedFloorZ(StationIndex index, int x, int y, int below) {
            if (index == null) return null;
            int? best = null;
            var bounds = index.Bounds;
            if (!bounds.IsEmpty && x >= bounds.MinX && x <= bounds.MaxX && y >= bounds.MinY && y <= bounds.MaxY) {
                int maxZ = Math.Min(below, bounds.MaxZ);
                for (int z = maxZ; z >= bounds.MinZ; z--) {
                    var cell = index.GetCell(x, y, z);
                    if (cell == null || !cell.IsSolid) continue;
                    if (StationCellRules.IsWallBlock(cell.Tags)) continue;
                    if (StationFootprints.IsSolidAt(index, x, y, z + 1)) continue;
                    best = z;
                    break;
                }
            }
            if (below >= (int)Math.Round(StationFootprints.GroundZ) &&
                !StationFootprints.IsGroundHole(index, x, y) &&
                (best == null || best < StationFootprints.GroundZ)) {
                best = (int)Math.Round(StationFootprints.GroundZ);
            }
            return best;
        }

        /// <summary>
        /// `wallBaseZ`: the bottom of the contiguous column the course belongs to. With no floor
        /// beside it, the piece still hangs on the wall's own foot  one course below the base
        /// when that base is a wall block (the floor the wall was raised from).
        /// </summary>
        public static int? WallBaseZ(StationIndex index, int x, int y, int z) {
            if (index == null) return null;
            var column = index.GetCell(x, y, z);
            if (column == null || !column.IsSolid) return null;
            int at = z;
            while (at > -256 && StationFootprints.IsSolidAt(index, x, y, at - 1)) at--;
            var baseCell = index.GetCell(x, y, at);
            bool wallBase = baseCell != null && StationCellRules.IsWallBlock(baseCell.Tags);
            bool hasAbove = StationFootprints.IsSolidAt(index, x, y, at + 1);
            return wallBase || hasAbove ? at - 1 : at;
        }
    }
}

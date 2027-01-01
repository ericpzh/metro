using System;
using System.Collections.Generic;
using Metro.Sim;

namespace Metro.Build {
    public static class StationPsdEndRules {
        /// <summary>`psdEndOffset`: only a corner carries a length trim.</summary>
        public static void Offset(StationModuleRecord m, out double x, out double y) {
            if (m == null) { x = 0; y = 0; return; }
            x = m.Config.Has("corner") ? m.OffsetX : 0;
            y = m.OffsetY;
        }

        /// <summary>How far an end panel reaches for its screen: 0.8 m, the corner tile.</summary>
        public const double SnapReach = 0.8;

        /// <summary>The screen's height (`cfg.psd`, else its line's, else full).</summary>
        static string ScreenHeight(StationIndex index, StationModuleRecord screen) {
            var own = screen.Config.Text("psd");
            if (!string.IsNullOrEmpty(own)) return own;
            if (index != null) {
                var lineId = screen.Config.Text("line");
                foreach (var line in index.Document.Lines) {
                    if (!string.Equals(line.Id, lineId, StringComparison.Ordinal)) continue;
                    if (!string.IsNullOrEmpty(line.Psd)) return line.Psd;
                }
            }
            return "full";
        }

        /// <summary>An end panel's own height (`cfg.psd`, defaulting to half).</summary>
        static string EndHeight(StationModuleRecord panel) {
            var own = panel?.Config.Text("psd");
            return string.IsNullOrEmpty(own) ? "half" : own;
        }

        /// <summary>
        /// Resolve the transit line id a `psd-end` panel belongs to: its direct `platform-edge`
        /// corner when present, else its remembered `cfg.line`, else any connected `psd-end`
        /// panel or `platform-edge` corner on the same storey and height.
        /// </summary>
        public static string ResolveLineId(StationIndex index, StationModuleRecord panel) {
            if (panel == null || !string.Equals(panel.Type, "psd-end", StringComparison.Ordinal)) return "";
            if (string.Equals(panel.Config.Text("variant"), "cover", StringComparison.Ordinal)) return "";

            string directCorner = panel.Config.Text("corner");
            if (index != null && !string.IsNullOrEmpty(directCorner) &&
                index.TryGetModule(directCorner, out var directEdge) && directEdge != null &&
                string.Equals(directEdge.Type, "platform-edge", StringComparison.Ordinal)) {
                string edgeLine = directEdge.Config.Text("line");
                if (!string.IsNullOrEmpty(edgeLine)) return edgeLine;
            }

            string ownLine = panel.Config.Text("line");
            if (!string.IsNullOrEmpty(ownLine)) return ownLine;

            if (index == null) return "";

            string height = EndHeight(panel);
            var sameStoreyEnds = new List<StationModuleRecord>();
            var allEnds = index.ModulesOfType("psd-end");
            for (int i = 0; i < allEnds.Count; i++) {
                var candidate = allEnds[i];
                if (candidate == null || candidate.Z != panel.Z) continue;
                if (string.Equals(candidate.Config.Text("variant"), "cover", StringComparison.Ordinal)) continue;
                if (!string.Equals(EndHeight(candidate), height, StringComparison.Ordinal)) continue;
                sameStoreyEnds.Add(candidate);
            }

            var visited = new HashSet<StationModuleRecord>();
            var visitedIds = new HashSet<string>(StringComparer.Ordinal);
            var queue = new Queue<StationModuleRecord>();
            void Enqueue(StationModuleRecord item) {
                if (item == null) return;
                if (!string.IsNullOrEmpty(item.Id) && !visitedIds.Add(item.Id)) return;
                if (!visited.Add(item)) return;
                queue.Enqueue(item);
            }
            Enqueue(panel);

            string fallbackLine = "";
            while (queue.Count > 0) {
                var current = queue.Dequeue();
                string cornerId = current.Config.Text("corner");
                if (!string.IsNullOrEmpty(cornerId) &&
                    index.TryGetModule(cornerId, out var cornerMod) && cornerMod != null) {
                    if (string.Equals(cornerMod.Type, "platform-edge", StringComparison.Ordinal)) {
                        string edgeLine = cornerMod.Config.Text("line");
                        if (!string.IsNullOrEmpty(edgeLine)) return edgeLine;
                    } else if (string.Equals(cornerMod.Type, "psd-end", StringComparison.Ordinal) &&
                               !string.Equals(cornerMod.Config.Text("variant"), "cover", StringComparison.Ordinal)) {
                        Enqueue(cornerMod);
                    }
                }
                string currentLine = current.Config.Text("line");
                if (!string.IsNullOrEmpty(currentLine) && fallbackLine.Length == 0) {
                    fallbackLine = currentLine;
                }
                for (int i = 0; i < sameStoreyEnds.Count; i++) {
                    var other = sameStoreyEnds[i];
                    if (other == current) continue;
                    if (!string.IsNullOrEmpty(other.Id) && visitedIds.Contains(other.Id)) continue;
                    if (visited.Contains(other)) continue;
                    bool cornerBackLink = !string.IsNullOrEmpty(current.Id) &&
                        string.Equals(other.Config.Text("corner"), current.Id, StringComparison.Ordinal);
                    if (cornerBackLink || IsEndJoin(current, other)) {
                        Enqueue(other);
                    }
                }
            }
            return fallbackLine;
        }

        /// <summary>
        /// `snapPsdEnd`: seat <paramref name="draft"/> on the nearest screen endpoint, or on the
        /// glass plane a neighbouring panel already holds. Returns true when the draft moved.
        /// </summary>
        public static bool TrySnap(StationIndex index, StationEditDraft draft, StationModuleRecord previous = null) {
            if (index == null || draft == null) return false;
            if (!string.Equals(draft.Type, "psd-end", StringComparison.Ordinal)) return false;
            if (string.Equals(draft.Text("variant"), "cover", StringComparison.Ordinal)) return false;
            draft.Config.Remove("corner");
            draft.Config.Remove("line");
            draft.Config.Remove("offset");
            draft.JsonKeys.Remove("offset");
            draft.OffsetX = draft.OffsetY = 0;
            string psd = draft.Text("psd").Length > 0 ? draft.Text("psd") : "half";
            double bestDistance = SnapReach;
            StationModuleRecord bestScreen = null;
            double bestOffsetX = 0, bestOffsetY = 0;
            int bestRotation = draft.Rotation;
            if (TryJoin(previous, draft, psd, out var priorX, out var priorY, out var priorRotation, out _)) {
                ApplyJoin(index, draft, previous, priorX, priorY, priorRotation);
                return true;
            }
            foreach (var screen in index.ModulesOfType("platform-edge")) {
                if (screen == null) continue;
                if (screen.Z != draft.Z) continue;
                if (!string.Equals(ScreenHeight(index, screen), psd, StringComparison.Ordinal)) continue;
                if (!TryCorner(screen, draft.X, draft.Y, draft.Rotation, out var ox, out var oy, out var distance, out var facing) ||
                    distance >= bestDistance) continue;
                // Re-express the same corner in the frame whose front faces the platform.
                if (facing != draft.Rotation) {
                    ox = -ox;
                    oy = 0.68 - oy;
                }
                bestRotation = facing;
                bestScreen = screen;
                bestOffsetX = ox;
                bestOffsetY = oy;
                bestDistance = distance;
            }
            if (bestScreen != null) {
                draft.Rotation = bestRotation;
                draft.OffsetX = bestOffsetX;
                draft.OffsetY = bestOffsetY;
                draft.Set("corner", bestScreen.Id);
                string screenLine = bestScreen.Config.Text("line");
                if (!string.IsNullOrEmpty(screenLine)) draft.Set("line", screenLine);
                return true;
            }
            StationModuleRecord bestPanel = null;
            string bestPanelLine = "";
            foreach (var other in index.ModulesOfType("psd-end")) {
                if (!TryJoin(other, draft, psd, out var ox, out var oy, out var rotation, out var distance)) continue;
                bool closer = distance < bestDistance - 1e-9;
                bool tied = bestPanel != null && Math.Abs(distance - bestDistance) <= 1e-9;
                if (!closer && !tied) continue;
                string otherLine = ResolveLineId(index, other);
                if (tied && (bestPanelLine.Length > 0 || otherLine.Length == 0)) continue;
                bestPanel = other;
                bestPanelLine = otherLine;
                bestOffsetX = ox;
                bestOffsetY = oy;
                bestRotation = rotation;
                bestDistance = distance;
            }
            if (bestPanel == null) return false;
            ApplyJoin(index, draft, bestPanel, bestOffsetX, bestOffsetY, bestRotation, bestPanelLine);
            return true;
        }

        static void ApplyJoin(StationIndex index, StationEditDraft draft, StationModuleRecord other,
            double x, double y, int rotation, string resolvedLine = null) {
            draft.Rotation = rotation;
            draft.OffsetX = x;
            draft.OffsetY = y;
            if (Math.Abs(x) > 1e-9 || StationFootprints.NormRot(rotation - other.Rotation) % 2 != 0)
                draft.Set("corner", other.Id);
            string lineId = resolvedLine ?? ResolveLineId(index, other);
            if (!string.IsNullOrEmpty(lineId))
                draft.Set("line", lineId);
        }

        static (double X, double Y) End(StationModuleRecord panel, bool high) {
            Offset(panel, out var ox, out var oy);
            double along = high ? Math.Min(0.5, 0.5 + ox) : Math.Max(-0.5, -0.5 + ox);
            StationBlockAxis.RailPoint(
                panel.X, panel.Y, panel.EffectiveRotation, panel.RailOffsetX, panel.RailOffsetY,
                along, oy - 0.34, out var rx, out var ry);
            return (rx, ry);
        }

        static bool TryJoin(StationModuleRecord other, StationEditDraft draft, string height,
            out double ox, out double oy, out int rotation, out double distance) {
            ox = oy = 0;
            rotation = draft.Rotation;
            distance = SnapReach;
            if (other == null || other.Z != draft.Z || other.Id == draft.Id ||
                other.Config.Text("variant") == "cover" || EndHeight(other) != height ||
                (other.X == draft.X && other.Y == draft.Y)) return false;

            for (int i = 0; i < 2; i++) {
                bool high = i == 1;
                var end = End(other, high);
                double dx = end.X - draft.X, dy = end.Y - draft.Y;
                StationFootprints.RotateLocal(-draft.Rotation, dx, dy, out var along, out var across);
                if (Math.Abs(along) > 0.5 + 1e-9 || Math.Abs(across) > 0.5 + 1e-9 ||
                    Math.Abs(along) < 1e-9) continue;

                // Connect the start of the new panel to the end of the preceding one (or
                // vice versa). This preserves the sticker-facing side around a right angle.
                int facing = StationFootprints.NormRot(draft.Rotation + ((along < 0) != high ? 2 : 0));
                if (StationFootprints.NormRot(facing - other.Rotation) == 2) continue;
                double reach = Math.Sqrt(dx * dx + dy * dy);
                if (reach >= distance) continue;
                StationFootprints.RotateLocal(-facing, dx, dy, out var x, out var y);
                ox = x + (high ? 0.5 : -0.5);
                oy = y + 0.34;
                rotation = facing;
                distance = reach;
            }
            return distance < SnapReach;
        }

        /// <summary>
        /// `snapPsdEndCover`: the white cover course attaches to one full-height support  a
        /// screen run under the click, an existing cover, or a full end door. It stacks one
        /// course above its support and copies the support's side and span, so the cover
        /// finishes the column the end door left.
        /// </summary>
        public static bool TrySnapCover(StationIndex index, StationEditDraft draft, string preferredId) {
            if (index == null || draft == null) return false;
            if (!string.Equals(draft.Text("variant"), "cover", StringComparison.Ordinal)) return false;
            StationModuleRecord preferred = null;
            if (!string.IsNullOrEmpty(preferredId) && preferredId != draft.Id)
                index.TryGetModule(preferredId, out preferred);
            // A direct pick is authoritative: stacked storeys can share a plan cell, so only the
            // module the pointer actually named may be the support.
            if (preferred != null && string.Equals(preferred.Type, "psd-end", StringComparison.Ordinal) &&
                string.Equals(preferred.Config.Text("variant"), "cover", StringComparison.Ordinal)) {
                StackOnCover(draft, preferred);
                return true;
            }
            if (preferred != null && string.Equals(preferred.Type, "psd-end", StringComparison.Ordinal) &&
                !string.Equals(preferred.Config.Text("variant"), "cover", StringComparison.Ordinal) &&
                string.Equals(preferred.Config.Text("psd"), "full", StringComparison.Ordinal)) {
                FromEnd(index, draft, preferred, preferred);
                return true;
            }
            if (preferred != null && string.Equals(preferred.Type, "platform-edge", StringComparison.Ordinal) &&
                string.Equals(ScreenHeight(index, preferred), "full", StringComparison.Ordinal) &&
                Covers(preferred, draft.X, draft.Y)) {
                StackOnScreen(draft, preferred);
                return true;
            }
            if (!string.IsNullOrEmpty(preferredId)) return false;
            StationModuleRecord cover = null;
            foreach (var module in index.ModulesOfType("psd-end")) {
                if (module == null) continue;
                if (!string.Equals(module.Config.Text("variant"), "cover", StringComparison.Ordinal)) continue;
                if (string.Equals(module.Id, draft.Id, StringComparison.Ordinal)) continue;
                if (module.X != draft.X || module.Y != draft.Y || module.Z != draft.Z) continue;
                if (cover == null || module.Z > cover.Z) cover = module;
            }
            if (cover != null) {
                StackOnCover(draft, cover);
                return true;
            }
            foreach (var screen in index.ModulesOfType("platform-edge")) {
                if (screen == null) continue;
                if (screen.Z != draft.Z) continue;
                if (!string.Equals(ScreenHeight(index, screen), "full", StringComparison.Ordinal)) continue;
                if (!Covers(screen, draft.X, draft.Y)) continue;
                StackOnScreen(draft, screen);
                return true;
            }
            return false;
        }

        static bool TryCorner(StationModuleRecord screen, int x, int y, double rot, double railOffX, double railOffY,
            out double ox, out double oy, out double distance, out double facing) {
            ox = oy = 0;
            facing = rot;
            distance = SnapReach;
            double screenRot = screen.EffectiveRotation;
            StationBlockAxis.RotateLocal(screenRot - rot, 1, 0, out var axisX, out _);
            if (Math.Abs(axisX) > 0.01) return false;
            double toward = screen.Config.Text("side") == "right" ? 1 : -1;
            StationBlockAxis.RotateLocal(screenRot, 0, -toward, out var intoX, out var intoY);
            double width = Math.Max(1, screen.Width);
            double mx = x + railOffX, my = y + railOffY;
            foreach (var end in new[] { -0.5, width - 0.5 }) {
                StationBlockAxis.RailPoint(screen.X, screen.Y, screenRot, screen.RailOffsetX, screen.RailOffsetY, end, toward * 0.34, out var ex, out var ey);
                double dx = ex - mx, dy = ey - my;
                double reach = Math.Sqrt(dx * dx + dy * dy);
                if (reach >= distance) continue;
                StationBlockAxis.RotateLocal(-rot, dx + intoX * 0.5, dy + intoY * 0.5, out ox, out oy);
                oy += 0.34;
                facing = rot;
                StationBlockAxis.RotateLocal(facing, 0, 1, out var nx, out var ny);
                StationBlockAxis.RotateLocal(screenRot, end < 0 ? 1 : -1, 0, out var fx, out var fy);
                if (nx * fx + ny * fy < 0) facing = ((facing + 2) % 4 + 4) % 4;
                distance = reach;
            }
            return distance < SnapReach;
        }

        static bool TryCorner(StationModuleRecord screen, int x, int y, int rotation,
            out double ox, out double oy, out double distance, out int facing) {
            bool ok = TryCorner(screen, x, y, StationFootprints.NormRot(rotation), 0, 0, out ox, out oy, out distance, out double f);
            facing = StationFootprints.NormRot((int)Math.Round(f));
            return ok;
        }

        public static bool IsCornerPair(StationIndex index, StationModuleRecord panel, StationModuleRecord screen) {
            if (panel == null || screen == null || panel.Type != "psd-end" || panel.Config.Text("variant") == "cover" ||
                screen.Type != "platform-edge" || panel.Z != screen.Z ||
                panel.Config.Text("corner") != screen.Id || panel.Config.Text("psd") != ScreenHeight(index, screen))
                return false;
            return TryCorner(screen, panel.X, panel.Y, panel.EffectiveRotation, panel.RailOffsetX, panel.RailOffsetY, out var ox, out var oy, out _, out _) &&
                Math.Abs(panel.OffsetX - ox) < 1e-5 && Math.Abs(panel.OffsetY - oy) < 1e-5;
        }

        public static bool IsEndJoin(StationModuleRecord a, StationModuleRecord b) {
            if (a.Type != "psd-end" || b.Type != "psd-end" || a.Z != b.Z ||
                a.Config.Text("variant") == "cover" || b.Config.Text("variant") == "cover" ||
                EndHeight(a) != EndHeight(b) || (a.X == b.X && a.Y == b.Y)) return false;

            if (StationFootprints.NormRot(a.Rotation - b.Rotation) % 2 != 0 &&
                a.Config.Text("corner") != b.Id && b.Config.Text("corner") != a.Id) return false;
            bool Meets((double X, double Y) p, (double X, double Y) q) {
                double x = p.X - q.X, y = p.Y - q.Y;
                return x * x + y * y < 1e-12;
            }
            var lowA = End(a, false); var highA = End(a, true);
            var lowB = End(b, false); var highB = End(b, true);
            return Meets(lowA, lowB) || Meets(lowA, highB) || Meets(highA, lowB) || Meets(highA, highB);
        }

        public static bool HasCoverSupport(StationIndex index, StationModuleRecord cover) =>
            index.TryGetModule(cover.Config.Text("support"), out var support) &&
            CoverSharesSupport(cover, support) &&
            (support.Type != "platform-edge" || ScreenHeight(index, support) == "full");

        public static bool CoverSharesSupport(StationModuleRecord cover, StationModuleRecord support) {
            if (cover == null || support == null || cover.Type != "psd-end" || cover.Config.Text("variant") != "cover" ||
                cover.Config.Text("support") != support.Id ||
                Math.Abs(cover.EffectiveRotation - support.EffectiveRotation) > 1e-5) return false;
            if (support.Type == "platform-edge")
                return cover.Z == support.Z + 1 + (int)Math.Round(StationFootprints.PsdFullHeight) && Covers(support, cover.X, cover.Y);
            if (support.Type != "psd-end" || cover.X != support.X || cover.Y != support.Y) return false;
            return support.Config.Text("variant") == "cover" ? cover.Z == support.Z + 1 :
                support.Config.Text("psd") == "full" && cover.Z == support.Z + 1 + (int)Math.Round(StationFootprints.PsdFullHeight);
        }

        public static List<StationPlacementPlan> ResolveCoverPlacement(StationIndex index, StationPlacementRequest request) {
            var plans = new List<StationPlacementPlan>();
            if (!index.TryGetModule(request.TargetModuleId, out var support) || support.Type != "platform-edge") {
                var plan = StationModulePlacement.Resolve(index, request);
                if (plan.Candidate != null && AlreadyCovered(index, plan.Candidate)) return plans;
                plans.Add(plan);
                return plans;
            }
            var cells = StationFootprints.Footprint(support);
            if (cells.Length == 0) return plans;

            int coverZ = support.Z + 1 + (int)Math.Round(StationFootprints.PsdFullHeight);
            double minX = double.PositiveInfinity, minY = double.PositiveInfinity;
            double maxX = double.NegativeInfinity, maxY = double.NegativeInfinity;
            for (int i = 0; i < cells.Length; i++) {
                double cx = cells[i].X, cy = cells[i].Y;
                if (cx < minX) minX = cx;
                if (cy < minY) minY = cy;
                if (cx > maxX) maxX = cx;
                if (cy > maxY) maxY = cy;
            }
            var runBounds = new StationBox(minX - 1, minY - 1, support.Z - 1, maxX + 2, maxY + 2, coverZ + 2);
            var prefiltered = StationModulePlacement.CollectCandidateCollidersForBounds(
                index, "psd-end", candidateCover: true, runBounds);

            HashSet<(int X, int Y, int Z)> covered = null;
            var psdEnds = index.ModulesOfType("psd-end");
            for (int i = 0; i < psdEnds.Count; i++) {
                var placed = psdEnds[i];
                if (placed == null) continue;
                if (placed.Config.Text("variant") == "cover" && placed.Config.Text("support") == support.Id) {
                    (covered ??= new HashSet<(int, int, int)>()).Add((placed.X, placed.Y, placed.Z));
                }
            }

            foreach (var cell in cells) {
                int x = (int)cell.X, y = (int)cell.Y;
                var tile = new StationPlacementRequest {
                    ToolType = request.ToolType, Rotation = request.Rotation, TargetModuleId = support.Id,
                    Hit = StationPlacementHit.FromCellFace(x, y, support.Z, 0, 0, 1, true,
                        new StationPoint(x + 0.5, y + 0.5, support.Z + 1))
                };
                var plan = StationModulePlacement.ResolveWithPrefilteredColliders(index, tile, prefiltered);
                if (plan.Candidate == null || covered == null ||
                    !covered.Contains((plan.Candidate.X, plan.Candidate.Y, plan.Candidate.Z))) {
                    plans.Add(plan);
                }
            }
            return plans;
        }

        static bool AlreadyCovered(StationIndex index, StationEditDraft draft) {
            string support = draft.Text("support");
            if (string.IsNullOrEmpty(support)) return false;
            foreach (var placed in index.ModulesOfType("psd-end"))
                if (placed.X == draft.X && placed.Y == draft.Y && placed.Z == draft.Z &&
                    placed.Config.Text("variant") == "cover" && placed.Config.Text("support") == support) return true;
            return false;
        }

        /// <summary>A cover stacks one course above the cover below it, carrying its own box.</summary>
        static void StackOnCover(StationEditDraft draft, StationModuleRecord support) {
            draft.X = support.X;
            draft.Y = support.Y;
            draft.Z = support.Z + 1;
            draft.Rotation = support.Rotation;
            draft.Set("psd", "full");
            draft.Set("support", support.Id);
            draft.Set("side", support.Config.Text("side").Length > 0 ? support.Config.Text("side") : "left");
            if (support.Config.Has("width")) draft.Set("width", Number(support.Config.Number("width", 1)));
            if (support.Config.Has("depth")) draft.Set("depth", Number(support.Config.Number("depth", 0.24)));
            if (support.Config.Has("offset") || support.OffsetX != 0 || support.OffsetY != 0) {
                draft.OffsetX = support.OffsetX;
                draft.OffsetY = support.OffsetY;
            }
        }

        /// <summary>
        /// `fromEnd`: a cover over a full-height **end door** follows that door's trimmed local
        /// span  the door's own offset and span, shortened where its parent screen's corner
        /// crosses it  and stands one storey above the door's top. End doors render on the left
        /// PSD face even when their parent screen is on its right side, so the cover is left.
        /// </summary>
        static void FromEnd(StationIndex index, StationEditDraft draft, StationModuleRecord end,
            StationModuleRecord support) {
            Offset(end, out var ox, out var oy);
            double spanLo = Math.Max(-0.5, -0.5 - ox);
            double spanHi = Math.Min(0.5, 0.5 - ox);
            double minX = spanLo + ox, maxX = spanHi + ox;
            double minY = Math.Max(-0.5, oy - 0.46), maxY = Math.Min(0.5, oy - 0.22);
            StationModuleRecord parent = null;
            var cornerId = end.Config.Text("corner");
            if (!string.IsNullOrEmpty(cornerId) && index != null) index.TryGetModule(cornerId, out parent);
            if (parent != null && string.Equals(parent.Type, "platform-edge", StringComparison.Ordinal)) {
                double relative = parent.EffectiveRotation - end.EffectiveRotation;
                StationBlockAxis.RotateLocal(relative, 1, 0, out var axisX, out _);
                if (Math.Abs(axisX) < 0.01) {
                    double wallY = string.Equals(parent.Config.Text("side"), "right", StringComparison.Ordinal) ? 0.34 : -0.34;
                    double bestX = ox > 0 ? double.NegativeInfinity : double.PositiveInfinity;
                    foreach (var px in new[] { -0.5, Math.Max(1, parent.Width) - 0.5 }) {
                        foreach (var py in new[] { wallY - 0.12, wallY + 0.12 }) {
                            StationBlockAxis.RailPoint(parent.X, parent.Y, parent.EffectiveRotation, parent.RailOffsetX, parent.RailOffsetY, px, py, out var wx, out var wy);
                            StationBlockAxis.RailLocal(end.X, end.Y, end.EffectiveRotation, end.RailOffsetX, end.RailOffsetY, wx, wy, out var lx, out _);
                            if (ox > 0) bestX = Math.Max(bestX, lx);
                            else bestX = Math.Min(bestX, lx);
                        }
                    }
                    if (ox > 0) minX = Math.Max(minX, bestX);
                    else if (ox < 0) maxX = Math.Min(maxX, bestX);
                }
            }
            draft.X = end.X;
            draft.Y = end.Y;
            draft.Z = end.Z + 1 + (int)Math.Round(StationFootprints.PsdFullHeight);
            draft.Rotation = end.Rotation;
            draft.ExactRotation = StationBlockAxis.IsInteger(end.ExactRotation) ? (double?)null : end.ExactRotation;
            draft.Axis = end.Axis;
            draft.HasRailOffset = end.HasRailOffset;
            draft.RailOffsetX = end.RailOffsetX;
            draft.RailOffsetY = end.RailOffsetY;
            draft.Set("psd", "full");
            draft.Set("support", support.Id);
            draft.Set("width", Number(maxX - minX));
            draft.Set("depth", Number(maxY - minY));
            draft.OffsetX = (minX + maxX) / 2;
            draft.OffsetY = (minY + maxY) / 2 + 0.34;
            draft.Set("side", "left");
        }

        /// <summary>A cover over a full-height screen stands on that screen's column.</summary>
        static void StackOnScreen(StationEditDraft draft, StationModuleRecord screen) {
            draft.Z = screen.Z + 1 + (int)Math.Round(StationFootprints.PsdFullHeight);
            draft.Rotation = screen.Rotation;
            draft.Set("psd", "full");
            draft.Set("support", screen.Id);
            draft.Set("side", screen.Config.Text("side").Length > 0 ? screen.Config.Text("side") : "left");
        }

        /// <summary>`edgeCells(...).some(...)`: is the plan cell one of the screen run's own?</summary>
        static bool Covers(StationModuleRecord screen, int x, int y) {
            bool sideLeft = !string.Equals(screen.Config.Text("side"), "right", StringComparison.Ordinal);
            var tiles = new List<AxisGridTile>(Math.Max(1, screen.Width));
            StationBlockAxis.EdgeCells(screen.X, screen.Y, screen.Z, Math.Max(1, screen.Width),
                screen.EffectiveRotation, screen.RailOffsetX, screen.RailOffsetY, sideLeft, tiles);
            for (int i = 0; i < tiles.Count; i++) {
                if (tiles[i].X == x && tiles[i].Y == y) return true;
            }
            return false;
        }

        static string Number(double value) => value.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture);
    }
}

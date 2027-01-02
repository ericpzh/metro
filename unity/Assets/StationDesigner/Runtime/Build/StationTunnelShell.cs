using System;
using System.Collections.Generic;
using Metro.Sim;

namespace Metro.Build {
    public static class StationTunnelRules {
        public const int Bottom = -1;
        public const int Top = 5;
        public const float Centre = 1.76f;
        public const float Radius = 2.42f;

        public static string Lining(string value) => value == "round" || value == "none" ? value : "blocks";
        public static bool IsRound(ModuleConfig config) => config.Bool("tunnel") && Lining(config.Text("tunnelLining")) == "round";
        public static int Shoulder(int depth) => Math.Max(1, (int)Math.Ceiling((5 - depth) / 2.0));

        public static StationTunnelCasing Casing(ModuleFacts track, IEnumerable<ModuleFacts> neighbors) {
            int depth = Math.Max(1, track.Depth);
            double rot = track.EffectiveRotation;
            float width = depth / 2f + Shoulder(depth);
            float negative = width, positive = width, bottom = Bottom, top = Top;
            foreach (var other in neighbors) {
                if (other == null || other.Type != "track" || other.Id == track.Id) continue;
                int dz = other.Z - track.Z;
                if (dz != 0 && (Math.Abs(dz) != StationFootprints.StoreyHeight || !IsRound(other.Config))) continue;
                double delta = Math.Abs(other.EffectiveRotation - rot);
                if (Math.Abs(delta - Math.Round(delta * 0.5) * 2.0) > 1e-8) continue;
                int sign = ((int)Math.Round(delta) % 4) == 0 ? 1 : -1;
                StationBlockAxis.RailPoint(other.X, other.Y, other.EffectiveRotation, other.RailOffsetX, other.RailOffsetY, 0, 0, out double ox, out double oy);
                StationBlockAxis.RailLocal(track.X, track.Y, rot, track.RailOffsetX, track.RailOffsetY, ox, oy, out var along, out var across);
                double end = along + sign * (other.Width - 1);
                if (Math.Min(along, end) > track.Width || Math.Max(along, end) < -1) continue;
                int otherDepth = Math.Max(1, other.Depth);
                double centre = across + sign * (otherDepth - 1) / 2.0 - (depth - 1) / 2.0;
                if (dz != 0) {
                    float otherWidth = otherDepth / 2f + Shoulder(otherDepth);
                    if (Math.Min(along, end) >= track.Width || Math.Max(along, end) <= -1 || Math.Abs(centre) >= width + otherWidth) continue;
                    // The shared face is 0.75 m below the upper rail datum, outside both circular liners.
                    if (dz > 0) top = (float)StationFootprints.StoreyHeight - .75f;
                    else bottom = -.75f;
                    continue;
                }
                double gap = Math.Abs(centre) - (depth + otherDepth) / 2.0;
                float half = (float)((depth + gap) / 2);
                if (gap < 0 || half < 2 || (otherDepth + gap) / 2 < 2) continue;
                if (centre < 0) negative = Math.Min(negative, half);
                else positive = Math.Min(positive, half);
            }
            return new StationTunnelCasing(negative, positive, bottom, top);
        }

        public static StationBox Envelope(ModuleFacts track, IEnumerable<ModuleFacts> neighbors) {
            var casing = Casing(track, neighbors);
            double centre = (Math.Max(1, track.Depth) - 1) / 2.0;
            double rot = track.EffectiveRotation;
            double x0 = double.PositiveInfinity, y0 = double.PositiveInfinity;
            double x1 = double.NegativeInfinity, y1 = double.NegativeInfinity;
            double[] isArr = { -0.5, track.Width - 0.5 };
            double[] jsArr = { centre - casing.Negative, centre + casing.Positive };
            for (int ii = 0; ii < 2; ii++) {
                for (int jj = 0; jj < 2; jj++) {
                    StationBlockAxis.RailPoint(track.X, track.Y, rot, track.RailOffsetX, track.RailOffsetY, isArr[ii], jsArr[jj], out double rx, out double ry);
                    double wx = rx + 0.5, wy = ry + 0.5;
                    if (wx < x0) x0 = wx; if (wx > x1) x1 = wx;
                    if (wy < y0) y0 = wy; if (wy > y1) y1 = wy;
                }
            }
            return new StationBox(x0, y0, track.Z + casing.Bottom, x1, y1, track.Z + casing.Top);
        }

        public static StationPoint[] Footprint(StationModuleRecord track) {
            if (!IsRound(track.Config)) return StationFootprints.TrackCells(track);
            int depth = Math.Max(1, track.Depth), shoulder = Shoulder(depth);
            int totalD = depth + 2 * shoulder;
            double rot = track.EffectiveRotation;
            StationBlockAxis.RailPoint(track.X, track.Y, rot, track.RailOffsetX, track.RailOffsetY, 0, -shoulder, out double ox, out double oy);
            int ix = (int)StationBlockAxis.JsRound(ox);
            int iy = (int)StationBlockAxis.JsRound(oy);
            var tiles = new List<AxisGridTile>(track.Width * totalD);
            StationBlockAxis.TrackCells(ix, iy, track.Z, track.Width, totalD, rot, ox - ix, oy - iy, default, tiles);
            var cells = new StationPoint[tiles.Count];
            for (int i = 0; i < tiles.Count; i++) cells[i] = new StationPoint(tiles[i].X, tiles[i].Y, tiles[i].Z);
            return cells;
        }

        public static bool Contains(StationModuleRecord track, int x, int y, int z) {
            if (!IsRound(track.Config) || z < track.Z + Bottom || z >= track.Z + Top) return false;
            int depth = Math.Max(1, track.Depth), shoulder = Shoulder(depth);
            int totalD = depth + 2 * shoulder;
            double rot = track.EffectiveRotation;
            StationBlockAxis.RailPoint(track.X, track.Y, rot, track.RailOffsetX, track.RailOffsetY, 0, -shoulder, out double ox, out double oy);
            return StationBlockAxis.TrackCellAt(0, 0, track.Z, track.Width, totalD, rot, ox, oy, default, x, y, track.Z);
        }

        public static StationBox Envelope(StationModuleRecord track) =>
            StationBox.FromCells(Footprint(track), track.Z + Bottom, track.Z + Top);

        public static string FixtureVariant(string paletteId) {
            switch (paletteId) {
                case "tunnel-wall-light": return "wall-light";
                case "tunnel-cable-rack": return "cable-rack";
                case "tunnel-junction-box": return "junction-box";
                case "tunnel-floor-conduit": return "floor-conduit";
                default: return null;
            }
        }

        public static (double W, double D, double H) FixtureSize(string variant) {
            switch (variant) {
                case "wall-light": return (.83, .13, .18);
                case "cable-rack": return (1, .14, .32);
                case "floor-conduit": return (1, .27, .13);
                default: return (.41, .16, .52);
            }
        }
    }

    public readonly struct StationTunnelCasing {
        public readonly float Negative, Positive, Bottom, Top;

        public StationTunnelCasing(float negative, float positive, float bottom, float top) {
            Negative = negative;
            Positive = positive;
            Bottom = bottom;
            Top = top;
        }
    }

    /// <summary>
    /// The bore's own structure (`build/model/TunnelShell.ts`): a 隧道 is not just a track
    /// record  boring it **clears the rock** above its bed and walls the cut with an owned
    /// shell (`tunnel-shell:&lt;track id&gt;`), so the tunnel reads as a hole through the ground
    /// rather than a train inside solid rock. Lifting the bore strips exactly that shell again;
    /// the tag is owned by this file and deliberately distinct from derived auto-walls.
    ///
    /// A cell a reserved opening already holds (a ramp's corridor, a head-house floor) is never
    /// sealed: the shell is added around the opening, not across it.
    /// </summary>
    public static class StationTunnelShell {
        public const string TagRoot = "tunnel-shell";

        /// <summary>The shell tag one track owns.</summary>
        public static string Tag(string trackId) => TagRoot + ":" + (trackId ?? "");

        /// <summary>
        /// `boreTunnel`: the cell writes that clear the bore and wall it. Returns an empty list
        /// when the bore changes nothing (the caller then commits only the track record).
        /// </summary>
        public static List<StationCellWrite> Bore(StationIndex index, StationModuleRecord track,
            StationCellEditWorld world) {
            var writes = new List<StationCellWrite>();
            if (index == null || track == null) return writes;
            if (StationTunnelRules.IsRound(track.Config)) {
                foreach (var cell in StationTunnelRules.Footprint(track)) {
                    for (int dz = StationTunnelRules.Bottom; dz < StationTunnelRules.Top; dz++) {
                        var key = new StationCellKey((int)cell.X, (int)cell.Y, track.Z + dz);
                        if (index.GetCell(key)?.IsSolid == true) writes.Add(StationCellWrite.Drop(key));
                    }
                }
                return writes;
            }
            int headroom = StationRailRules.Headroom(track.Config.Text("power"), true, false,
                track.Config.Text("catenary"));
            var dropped = new HashSet<StationCellKey>();
            var added = new HashSet<StationCellKey>();
            bool IsSolidNow(StationCellKey key) {
                if (added.Contains(key)) return true;
                if (dropped.Contains(key)) return false;
                var cell = index.GetCell(key);
                return cell != null && cell.IsSolid;
            }
            // 1. Clear the bore: only the run's own footprint is removed.
            foreach (var bed in StationFootprints.TrackCells(track)) {
                for (int dz = 1; dz <= headroom; dz++) {
                    var key = new StationCellKey((int)Math.Round(bed.X), (int)Math.Round(bed.Y), (int)Math.Round(bed.Z) + dz);
                    if (!IsSolidNow(key)) continue;
                    dropped.Add(key);
                    writes.Add(StationCellWrite.Drop(key));
                }
            }
            if (StationTunnelRules.Lining(track.Config.Text("tunnelLining")) == "none") return writes;
            bool CanWall(StationCellKey key) {
                if (!IsSolidNow(key)) {
                    foreach (var other in index.ModulesOfType("track")) {
                        if (StationTunnelRules.Contains(other, key.X, key.Y, key.Z)) return false;
                    }
                    return true;
                }
                return false;
            }
            string tag = Tag(track.Id);
            int width = Math.Max(1, track.Width);
            int depth = Math.Max(1, track.Depth);
            double rot = track.EffectiveRotation;
            for (int i = 0; i < width; i++) {
                // Side walls run down to the dug bed, so their bottoms meet the recessed slab.
                for (int sideIdx = 0; sideIdx < 2; sideIdx++) {
                    int j = sideIdx == 0 ? -1 : depth;
                    StationBlockAxis.RailPoint(track.X, track.Y, rot, track.RailOffsetX, track.RailOffsetY,
                        i, j + (j < 0 ? -0.23 : 0.23), out var rx, out var ry);
                    int wx = (int)StationBlockAxis.JsRound(rx);
                    int wy = (int)StationBlockAxis.JsRound(ry);
                    for (int dz = 0; dz <= headroom + 1; dz++) {
                        Want(writes, CanWall, added, world, wx, wy, track.Z + dz, tag);
                    }
                }
            }
            // The ceiling spans the bore (using integer bed cells so angled tunnels stay integer-addressed).
            if (StationTunnelRules.Lining(track.Config.Text("tunnelLining")) == "blocks") {
                foreach (var bed in StationFootprints.TrackCells(track)) {
                    Want(writes, CanWall, added, world, (int)Math.Round(bed.X), (int)Math.Round(bed.Y),
                        track.Z + headroom + 1, tag);
                }
            }
            return writes;
        }

        /// <summary>`stripTunnelShell`: drop every cell the given bore owns.</summary>
        public static List<StationCellWrite> Strip(StationIndex index, string trackId) {
            var writes = new List<StationCellWrite>();
            if (index == null || string.IsNullOrEmpty(trackId)) return writes;
            string tag = Tag(trackId);
            foreach (var cell in index.Document.Cells) {
                if (cell?.Tags == null || cell.Tags.Count == 0) continue;
                bool owned = false;
                foreach (var cellTag in cell.Tags) {
                    if (!string.Equals(cellTag, tag, StringComparison.Ordinal)) continue;
                    owned = true;
                    break;
                }
                if (owned) writes.Add(StationCellWrite.Drop(cell.Key));
            }
            return writes;
        }

        static void Want(List<StationCellWrite> writes, Func<StationCellKey, bool> canWall, HashSet<StationCellKey> added,
            StationCellEditWorld world, int x, int y, int z, string tag) {
            var key = new StationCellKey(x, y, z);
            if (!canWall(key)) return;
            if (world != null && world.IsOpening(x, y, z)) return;
            added.Add(key);
            writes.Add(StationCellWrite.Set(key, false, tag));
        }
    }
}

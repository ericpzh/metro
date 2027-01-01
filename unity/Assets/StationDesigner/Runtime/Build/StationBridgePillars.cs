using System;
using System.Collections.Generic;
using Metro.Sim;

namespace Metro.Build {
    /// <summary>
    /// A bridge's own supports (`build/model/BridgePillars.ts`): one **thick** centre pier per
    /// complete eight-metre bay, standing on the highest solid cell under the deck (or the street),
    /// and skipping a bay another pillar already carries. The pier is the bridge's, not the
    /// player's: its id names the bridge and its bay (`&lt;bridge&gt;:pillar:&lt;i&gt;`) and its cfg names
    /// the bridge it belongs to, so re-cutting the bridge can take its piers with it.
    ///
    /// This file derives the piers; the bridge **tool** that would place them is not ported yet.
    /// </summary>
    public static class StationBridgePillars {
        /// <summary>The deck's own depth, metres (`BRIDGE_DECK_DEPTH`).</summary>
        public const double DeckDepth = 1;
        /// <summary>The highest track whose deck rests at or below the top of the street slab.</summary>
        public const double GroundTrackMaxZ = DeckDepth + 1;
        /// <summary>One pier per eight-metre bay, four metres in from the end.</summary>
        public const int Bay = 8;

        public static string PillarId(string bridgeId, int index) => (bridgeId ?? "") + ":pillar:" + index;

        /// <summary>
        /// `bridgePillarCandidates`: the piers this bridge still needs, bottom up. A bay keeps its
        /// id, so a pier the player removed (`removedBridgePillars`) is never put back.
        /// </summary>
        public static List<StationEditDraft> Candidates(StationIndex index, StationModuleRecord bridge) {
            var pillars = new List<StationEditDraft>();
            if (index == null || bridge == null) return pillars;
            if (!string.Equals(bridge.Type, "track", StringComparison.Ordinal)) return pillars;
            if (!bridge.Config.Bool("bridge") || bridge.Z <= GroundTrackMaxZ) return pillars;
            var removed = new HashSet<string>(StringComparer.Ordinal);
            var text = bridge.Config.Text("removedBridgePillars");
            if (!string.IsNullOrEmpty(text)) {
                int at = 0;
                while (at < text.Length) {
                    int open = text.IndexOf('"', at);
                    if (open < 0) break;
                    int close = text.IndexOf('"', open + 1);
                    if (close < 0) break;
                    removed.Add(text.Substring(open + 1, close - open - 1));
                    at = close + 1;
                }
            }
            // A column another pillar already carries needs no pier.
            var supported = new HashSet<(int X, int Y)>();
            var existingPillars = index.ModulesOfType("pillar");
            for (int p = 0; p < existingPillars.Count; p++) {
                var module = existingPillars[p];
                if (module == null || !PillarSupportsBridge(module, bridge)) continue;
                supported.Add((module.X, module.Y));
            }
            double maxBase = bridge.Z - DeckDepth - 2;
            int zTop = Math.Min((int)Math.Floor(maxBase), index.Bounds.MaxZ);
            int zMin = index.Bounds.MinZ;
            int depth = Math.Max(1, bridge.Depth);
            for (int i = 4; i + 4 <= bridge.Width; i += Bay) {
                string id = PillarId(bridge.Id, i);
                if (removed.Contains(id)) continue;
                StationBlockAxis.TurnoutAt(bridge.Width, bridge.Diversion, i, out double shift, out _);
                StationBlockAxis.RailPoint(
                    bridge.X, bridge.Y, bridge.EffectiveRotation, bridge.RailOffsetX, bridge.RailOffsetY,
                    i, Math.Floor(depth / 2.0) + shift,
                    out double px, out double py);
                StationBlockAxis.RailAnchor(px, py, out int x, out int y, out bool hasOff, out double ox, out double oy);
                if (supported.Contains((x, y))) continue;
                double best = double.NegativeInfinity;
                if (!index.Bounds.IsEmpty) {
                    for (int z = zTop; z >= zMin; z--) {
                        var cell = index.GetCell(x, y, z);
                        if (cell != null && cell.IsSolid) {
                            best = z;
                            break;
                        }
                    }
                }
                double ground = Math.Round(StationFootprints.GroundZ);
                if (ground <= maxBase && ground > best && !StationFootprints.IsGroundHole(index, x, y)) best = ground;
                if (double.IsNegativeInfinity(best)) continue;
                int pillarAxis = !StationBlockAxis.IsInteger(bridge.ExactRotation)
                    ? StationBlockAxis.AxisDegrees(bridge.ExactRotation * 90.0)
                    : bridge.Axis;
                var pillar = new StationEditDraft {
                    Type = "pillar", X = x, Y = y, Z = (int)Math.Round(best), Rotation = 0,
                    Axis = pillarAxis,
                    HasRailOffset = hasOff, RailOffsetX = ox, RailOffsetY = oy,
                    Id = id,
                };
                pillar.Set("size", "thick");
                pillar.Set("height", Number(bridge.Z - best));
                pillar.Set("bridgeId", bridge.Id);
                pillars.Add(pillar);
            }
            return pillars;
        }

        /// <summary>`pillarSupportsBridge`: a pillar whose top meets the deck, under the track's own cell.</summary>
        public static bool PillarSupportsBridge(StationModuleRecord pillar, StationModuleRecord bridge) {
            if (pillar == null || bridge == null) return false;
            if (!string.Equals(pillar.Type, "pillar", StringComparison.Ordinal)) return false;
            if (!bridge.Config.Bool("bridge") || bridge.Z <= GroundTrackMaxZ) return false;
            double height = pillar.Config.Number("height", 0);
            if (Math.Abs(pillar.Z + height - bridge.Z) > 1e-6) return false;
            foreach (var cell in StationFootprints.TrackCells(bridge)) {
                if ((int)Math.Round(cell.X) == pillar.X && (int)Math.Round(cell.Y) == pillar.Y &&
                    (int)Math.Round(cell.Z) == bridge.Z) return true;
            }
            return false;
        }

        static string Number(double value) =>
            value.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture);
    }
}

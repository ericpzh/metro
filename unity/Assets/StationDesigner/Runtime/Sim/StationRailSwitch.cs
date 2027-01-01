using System;
using System.Collections.Generic;

namespace Metro.Sim {
    /// <summary>Lightweight projection of a track module for pure <c>Metro.Sim</c> switch/route math.</summary>
    public readonly struct RailTrackSpec {
        public readonly string Id;
        public readonly string LineId;
        public readonly int X;
        public readonly int Y;
        public readonly int Z;
        public readonly int Width;
        public readonly int Depth;
        public readonly double Rot;
        public readonly double RailOffsetX;
        public readonly double RailOffsetY;
        public readonly TrackDiversion Diversion;
        public readonly int JunctionSide;

        public RailTrackSpec(
            string id, string lineId, int x, int y, int z, int width, int depth, double rot,
            double railOffsetX, double railOffsetY, TrackDiversion diversion, int junctionSide) {
            Id = id ?? "";
            LineId = lineId ?? "";
            X = x;
            Y = y;
            Z = z;
            Width = width < 1 ? 1 : width;
            Depth = depth < 1 ? 1 : depth;
            Rot = rot;
            RailOffsetX = railOffsetX;
            RailOffsetY = railOffsetY;
            Diversion = diversion;
            JunctionSide = junctionSide;
        }
    }

    public sealed class RailBend {
        public readonly double Start;
        public readonly int Width;
        public readonly TrackDiversion Diversion;
        public readonly double[] Lengths;

        public RailBend(double start, int width, TrackDiversion diversion, double[] lengths) {
            Start = start;
            Width = width;
            Diversion = diversion;
            Lengths = lengths ?? Array.Empty<double>();
        }
    }

    public sealed class RailPath {
        public readonly IReadOnlyList<RailBend> Bends;
        public readonly double Back;
        public readonly double Fwd;

        public RailPath(IReadOnlyList<RailBend> bends, double back, double fwd) {
            Bends = bends ?? Array.Empty<RailBend>();
            Back = back;
            Fwd = fwd;
        }
    }

    public readonly struct RailPose {
        public readonly double X;
        public readonly double Y;
        public readonly double Yaw;
        public RailPose(double x, double y, double yaw) { X = x; Y = y; Yaw = yaw; }
    }

    /// <summary>
    /// Exact C# port of <c>game/src/sim/railSwitch.ts</c>: stock rail matching at turnout toes,
    /// crossover branch detection, curved rail distance tables, and rigid car bogie-chord articulation.
    /// </summary>
    public static class StationRailSwitch {
        public static List<RailTrackSpec> SwitchRails(RailTrackSpec branch, IReadOnlyList<RailTrackSpec> tracks) {
            var result = new List<RailTrackSpec>();
            if (!branch.Diversion.HasValue || tracks == null) return result;
            var d = branch.Diversion;
            double toeI = d.End == 1 ? -0.5 : branch.Width - 0.5;
            StationBlockAxis.RailPoint(branch.X, branch.Y, branch.Rot, branch.RailOffsetX, branch.RailOffsetY, toeI, 0, out double tx, out double ty);
            int acrossSign = Math.Sign(d.Across);
            for (int idx = 0; idx < tracks.Count; idx++) {
                var m = tracks[idx];
                if (m.JunctionSide == 0 || !string.Equals(m.LineId, branch.LineId, StringComparison.Ordinal) ||
                    m.Z != branch.Z || Math.Abs(m.Rot - branch.Rot) > 1e-9 || m.Width < branch.Width) continue;
                StationBlockAxis.RailLocal(m.X, m.Y, m.Rot, m.RailOffsetX, m.RailOffsetY, tx, ty, out double li, out double lj);
                double expectedI = d.End == 1 ? -0.5 : m.Width - 0.5;
                if (Math.Abs(li - expectedI) > 1e-5) continue;
                bool match = m.JunctionSide == acrossSign
                    ? Math.Abs(lj) < 1e-5
                    : Math.Abs(lj + d.Across) < 1e-5;
                if (match) result.Add(m);
            }
            return result;
        }

        public static List<RailTrackSpec> CrossoverBranches(RailTrackSpec track, IReadOnlyList<RailTrackSpec> tracks) {
            var empty = new List<RailTrackSpec>();
            if (tracks == null) return empty;
            RailTrackSpec rail;
            if (track.Diversion.HasValue) {
                var sr = SwitchRails(track, tracks);
                if (sr.Count == 0) return empty;
                rail = sr[0];
            } else {
                rail = track;
            }
            if (rail.JunctionSide == 0) return empty;
            var singleRail = new[] { rail };
            var branches = new List<RailTrackSpec>();
            for (int i = 0; i < tracks.Count; i++) {
                var m = tracks[i];
                if (m.Diversion.HasValue && SwitchRails(m, singleRail).Count == 1) branches.Add(m);
            }
            if (branches.Count != 2) return empty;
            if (Math.Abs(branches[0].Diversion.Across + branches[1].Diversion.Across) > 1e-9) return empty;
            if (SwitchRails(branches[0], tracks).Count != 2 || SwitchRails(branches[1], tracks).Count != 2) return empty;
            return branches;
        }

        /// <summary>Trace from a berth through any thrown scissors and fixed merges.</summary>
        public static RailPath BuildRailPath(RailTrackSpec track, IReadOnlyList<RailTrackSpec> allTracks) {
            if (allTracks == null) return null;
            var rails = new List<RailTrackSpec>();
            bool anyDiversion = false;
            for (int i = 0; i < allTracks.Count; i++) {
                var m = allTracks[i];
                if (string.Equals(m.LineId, track.LineId, StringComparison.Ordinal) &&
                    m.Z == track.Z && Math.Abs(m.Rot - track.Rot) < 1e-9) {
                    rails.Add(m);
                    if (m.Diversion.HasValue) anyDiversion = true;
                }
            }
            if (!anyDiversion) return null;

            var bends = new List<RailBend>();
            double Trace(int end) {
                double dist = track.Width * 0.5;
                StationBlockAxis.RailPoint(
                    track.X, track.Y, track.Rot, track.RailOffsetX, track.RailOffsetY,
                    end == 1 ? track.Width - 0.5 : -0.5, 0,
                    out double wx, out double wy);
                for (int step = 0; step < rails.Count; step++) {
                    bool hasStraight = false;
                    RailTrackSpec straight = default;
                    bool hasBranch = false;
                    RailTrackSpec branch = default;
                    for (int k = 0; k < rails.Count; k++) {
                        var m = rails[k];
                        if (string.Equals(m.Id, track.Id, StringComparison.Ordinal)) continue;
                        if (m.Diversion.HasValue && m.Diversion.End != end) continue;
                        StationBlockAxis.RailLocal(m.X, m.Y, m.Rot, m.RailOffsetX, m.RailOffsetY, wx, wy, out double li, out double lj);
                        double targetI = end == 1 ? -0.5 : m.Width - 0.5;
                        if (Math.Abs(li - targetI) >= 1e-5 || Math.Abs(lj) >= 1e-5) continue;
                        if (!m.Diversion.HasValue && !hasStraight) {
                            straight = m;
                            hasStraight = true;
                        } else if (m.Diversion.HasValue && !hasBranch) {
                            branch = m;
                            hasBranch = true;
                        }
                    }
                    bool useBranch = hasBranch && (!hasStraight || branch.Diversion.Crossed);
                    bool hasDestination = false;
                    RailTrackSpec destination = default;
                    if (useBranch) {
                        var targets = SwitchRails(branch, rails);
                        int wantSide = -Math.Sign(branch.Diversion.Across);
                        for (int k = 0; k < targets.Count; k++) {
                            if (targets[k].JunctionSide == wantSide) {
                                destination = targets[k];
                                hasDestination = true;
                                break;
                            }
                        }
                    }
                    bool hasNext = hasDestination || hasStraight;
                    if (!hasNext) break;
                    var next = hasDestination ? destination : straight;
                    if (useBranch && hasDestination) {
                        int count = branch.Width * 4;
                        var lengths = new double[count + 1];
                        lengths[0] = 0;
                        double last = 0;
                        for (int i = 1; i <= count; i++) {
                            double rx = end == 1 ? i * 0.25 - 0.5 : branch.Width - 0.5 - i * 0.25;
                            StationBlockAxis.TurnoutAt(branch.Width, branch.Diversion, rx, out double shift, out _);
                            double ds = shift - last;
                            lengths[i] = lengths[i - 1] + Math.Sqrt(0.0625 + ds * ds);
                            last = shift;
                        }
                        bends.Add(new RailBend(dist, branch.Width, branch.Diversion, lengths));
                        dist += lengths[lengths.Length - 1] - branch.Width;
                    }
                    dist += next.Width;
                    StationBlockAxis.RailPoint(
                        next.X, next.Y, next.Rot, next.RailOffsetX, next.RailOffsetY,
                        end == 1 ? next.Width - 0.5 : -0.5, 0,
                        out wx, out wy);
                }
                return dist;
            }

            double back = Trace(-1);
            double fwd = Trace(1);
            return bends.Count > 0 ? new RailPath(bends, back, fwd) : null;
        }

        public static RailPose EvalRailPose(RailPath path, double distance) {
            int end = distance < 0 ? -1 : 1;
            double x = distance, y = 0, slope = 0;
            if (path == null) return new RailPose(x, y, 0);
            for (int i = 0; i < path.Bends.Count; i++) {
                var b = path.Bends[i];
                double s = Math.Abs(distance) - b.Start;
                if (b.Diversion.End != end || s <= 0) continue;
                var l = b.Lengths;
                if (l == null || l.Length == 0) continue;
                double totalLen = l[l.Length - 1];
                if (s >= totalLen) {
                    x -= end * (totalLen - b.Width);
                    y += b.Diversion.Across;
                    continue;
                }
                int lo = 0, hi = l.Length - 1;
                while (hi - lo > 1) {
                    int mid = (lo + hi) >> 1;
                    if (l[mid] < s) lo = mid;
                    else hi = mid;
                }
                double span = l[hi] - l[lo];
                double t = (lo + (span > 1e-12 ? (s - l[lo]) / span : 0.0)) * 0.25;
                double rx = end == 1 ? t - 0.5 : b.Width - 0.5 - t;
                StationBlockAxis.TurnoutAt(b.Width, b.Diversion, rx, out double shift, out double sl);
                x += end * (t - s);
                y += shift;
                slope = sl;
            }
            return new RailPose(x, y, Math.Atan(slope));
        }

        /// <summary>A rigid car sits on the chord between its two bogies (`±0.34 * span`).</summary>
        public static RailPose EvalCarPose(RailPath path, double dist, double span) {
            var a = EvalRailPose(path, dist - span * 0.34);
            var b = EvalRailPose(path, dist + span * 0.34);
            return new RailPose((a.X + b.X) * 0.5, (a.Y + b.Y) * 0.5, Math.Atan2(b.Y - a.Y, b.X - a.X));
        }
    }
}

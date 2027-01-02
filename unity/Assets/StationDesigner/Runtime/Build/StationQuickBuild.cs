using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using Metro.Sim;

namespace Metro.Build {
    /// <summary>Quick Build prefab specification (port of <c>sim/quickBuild.ts:Prefab</c>).</summary>
    public sealed class StationQuickPrefab {
        public string Source = ""; // "", "platform", "bridge", "tunnel"
        public string Kind = "platform"; // "platform", "hall", "passage"
        public string Layout = "island"; // "island", "side", "spanish", "split", "stacked", "mixed"
        public int Width = 14;
        public int Length = 72;
        public int Height = 5;
        public double Angle;
        public double Bend;
        public string Finish = "marble"; // "marble", "sand", "slate"
        public bool Furnished = true;
        public bool Tracks = true;
        public string Start = "none"; // "none", "parallel", "mergeTop", "mergeBottom", "cross"
        public string End = "none";
        public int Run = 48;

        public StationQuickPrefab Clone() => new StationQuickPrefab {
            Source = Source, Kind = Kind, Layout = Layout,
            Width = Width, Length = Length, Height = Height,
            Angle = Angle, Bend = Bend, Finish = Finish,
            Furnished = Furnished, Tracks = Tracks,
            Start = Start, End = End, Run = Run,
        };
    }

    public sealed class StationQuickDraft {
        public int X;
        public int Y;
        public StationQuickPrefab Spec;
        public bool Roof;
        public string Snap = "";
    }

    public readonly struct StationQuickBand {
        public readonly double Y;
        public readonly int Z;
        public readonly int Width;
        public readonly bool Rail;
        public readonly int[] Edges;

        public StationQuickBand(double y, int z, int width, bool rail, int[] edges) {
            Y = y; Z = z; Width = width; Rail = rail; Edges = edges ?? Array.Empty<int>();
        }
    }

    public readonly struct StationQuickFurnishing {
        public readonly string Type; // "seat", "column", "machine", "gate", "board"
        public readonly double X;
        public readonly double Y;

        public StationQuickFurnishing(string type, double x, double y) {
            Type = type; X = x; Y = y;
        }
    }

    public readonly struct StationQuickPose {
        public readonly double X;
        public readonly double Y;
        public readonly double Yaw;

        public StationQuickPose(double x, double y, double yaw) {
            X = x; Y = y; Yaw = yaw;
        }
    }

    /// <summary>Pure Quick Build math helpers (port of <c>sim/quickBuild.ts</c>).</summary>
    public static class StationQuickBuild {
        public const double Deg = Math.PI / 180.0;

        public static readonly string[] Layouts = { "island", "side", "spanish", "split", "stacked", "mixed" };
        public static readonly string[] Finishes = { "marble", "sand", "slate" };
        public static readonly string[] EndStyles = { "none", "parallel", "mergeTop", "mergeBottom", "cross" };

        public static string FinishMaterial(string finish) => finish switch {
            "sand" => "floor.sandstone",
            "slate" => "floor.slate",
            _ => "floor.marble#adacac",
        };

        public static StationQuickPrefab Room(string kind, string layout = "island") => new StationQuickPrefab {
            Kind = kind ?? "platform",
            Layout = layout ?? "island",
            Width = kind == "hall" ? 24 : kind == "passage" ? 5 : 14,
            Length = kind == "hall" ? 44 : kind == "passage" ? 20 : 72,
            Height = 5,
            Angle = 0,
            Bend = 0,
            Tracks = true,
            Start = "none",
            End = "none",
            Run = 48,
            Finish = "marble",
            Furnished = true,
        };

        public static bool TracksOnly(StationQuickPrefab p) =>
            p != null && (p.Source == "bridge" || p.Source == "tunnel");

        public static int Heading(double angle) =>
            (((int)StationBlockAxis.JsRound(angle) % 360) + 360) % 360;

        public static List<StationQuickBand> Bands(StationQuickPrefab p, int railWidth = 3) {
            int w = p.Width;
            if (p.Kind != "platform")
                return new List<StationQuickBand> { new StationQuickBand(0, 0, w, false, Array.Empty<int>()) };
            if (!p.Tracks) {
                var deck = new StationQuickBand(0, 0, w, false, Array.Empty<int>());
                return p.Layout == "stacked"
                    ? new List<StationQuickBand> { deck, new StationQuickBand(0, -p.Height, w, false, Array.Empty<int>()) }
                    : new List<StationQuickBand> { deck };
            }
            int side = Math.Max(5, (int)StationBlockAxis.JsRound(w / 2.0));
            int[] pattern = p.Layout switch {
                "side" => new[] { w, 0, 0, w },
                "spanish" => new[] { side, 0, w, 0, side },
                "split" => new[] { 0, w, 0, 0, w, 0 },
                "stacked" => new[] { 0, w, 0 },
                "mixed" => new[] { 0, w, 0, side },
                _ => new[] { 0, w, 0 },
            };
            double total = 0;
            for (int i = 0; i < pattern.Length; i++) total += pattern[i] > 0 ? pattern[i] : railWidth;
            double left = -total / 2.0;
            var row = new List<StationQuickBand>(pattern.Length * (p.Layout == "stacked" ? 2 : 1));
            for (int i = 0; i < pattern.Length; i++) {
                int n = pattern[i];
                int width = n > 0 ? n : railWidth;
                double y = left + width / 2.0;
                left += width;
                var edges = new List<int>(2);
                if (n > 0) {
                    if (i - 1 >= 0 && pattern[i - 1] == 0) edges.Add(-1);
                    if (i + 1 < pattern.Length && pattern[i + 1] == 0) edges.Add(1);
                }
                row.Add(new StationQuickBand(y, 0, width, n == 0, edges.ToArray()));
            }
            if (p.Layout == "stacked") {
                int baseCount = row.Count;
                for (int i = 0; i < baseCount; i++) {
                    var b = row[i];
                    row.Add(new StationQuickBand(b.Y, -p.Height, b.Width, b.Rail, b.Edges));
                }
            }
            return row;
        }

        public static double HalfSpan(StationQuickPrefab p) {
            double max = 0;
            var list = Bands(p);
            for (int i = 0; i < list.Count; i++) {
                double v = Math.Abs(list[i].Y) + list[i].Width / 2.0;
                if (v > max) max = v;
            }
            return max;
        }

        public static List<StationQuickFurnishing> Furnishings(StationQuickPrefab p, int width) {
            var items = new List<StationQuickFurnishing>();
            if (!p.Furnished || p.Kind == "passage") return items;
            double half = p.Length / 2.0;
            bool hall = p.Kind == "hall";
            if (hall) {
                int gates = Math.Min(8, width - 2);
                for (int i = 0; i < gates; i++) items.Add(new StationQuickFurnishing("gate", 0, i - (gates - 1) / 2.0));
                for (int i = 0; i < 4; i++) items.Add(new StationQuickFurnishing("machine", -half + 2 + i, width / 2.0 - 1));
            }
            int count = Math.Max(2, (int)StationBlockAxis.JsRound(p.Length / 10.0));
            double pitch = (p.Length - 8.0) / (count - 1);
            for (int i = 0; i < count; i++) {
                double x = -half + 4 + i * pitch;
                double y = width >= 10 ? width * 0.18 : 0;
                double[] offsets = y != 0 ? new[] { -y, y } : new[] { 0.0 };
                for (int oi = 0; oi < offsets.Length; oi++) {
                    if (!hall || Math.Abs(x) > 1.6) items.Add(new StationQuickFurnishing("column", x, offsets[oi]));
                }
                if (width >= 10 && (i == 0 || i == count - 1)) items.Add(new StationQuickFurnishing("board", x, 0));
                if (i == count - 1) continue;
                if (!hall || Math.Abs(x + pitch / 2.0) > 2) items.Add(new StationQuickFurnishing("seat", x + pitch / 2.0, 0));
            }
            return items;
        }

        public static int BendLimit(StationQuickPrefab p) =>
            Math.Min(60, (int)Math.Floor(p.Length / ((HalfSpan(p) + 6.0) * Deg)));

        public static StationQuickPose Pose(StationQuickPrefab p, double s, double offset = 0) {
            double h = p.Angle * Deg;
            double k = p.Bend * Deg / p.Length;
            double arc = Math.Max(-p.Length / 2.0, Math.Min(p.Length / 2.0, s));
            double yaw = h + arc * k;
            double dx = k != 0 ? (Math.Sin(yaw) - Math.Sin(h)) / k : arc * Math.Cos(h);
            double dy = k != 0 ? (Math.Cos(h) - Math.Cos(yaw)) / k : arc * Math.Sin(h);
            return new StationQuickPose(
                dx + (s - arc) * Math.Cos(yaw) - offset * Math.Sin(yaw),
                dy + (s - arc) * Math.Sin(yaw) + offset * Math.Cos(yaw),
                yaw);
        }

        public static void RoomLocal(StationQuickPrefab p, double i, double j, out double along, out double across) {
            double k = p.Bend * Deg / p.Length;
            double c = Math.Cos(p.Angle * Deg), s = Math.Sin(p.Angle * Deg);
            double x = i * c + j * s, y = j * c - i * s;
            along = k != 0 ? Math.Atan2(k * x, 1 - k * y) / k : x;
            across = k != 0 ? (1 - Math.Sqrt(k * x * k * x + (1 - k * y) * (1 - k * y))) / k : y;
        }

        public static void RoomFloor(StationQuickPrefab p, Action<int, int, double, double> put) {
            int radius = (int)Math.Ceiling((p.Length + p.Width) / 2.0);
            for (int i = -radius; i < radius; i++) {
                for (int j = -radius; j < radius; j++) {
                    RoomLocal(p, i + 0.5, j + 0.5, out double along, out double across);
                    if (Math.Abs(along + 1e-7) < p.Length / 2.0 && Math.Abs(across + 1e-7) < p.Width / 2.0) {
                        put(i, j, along, across);
                    }
                }
            }
        }

        public static int MinimumRun(StationQuickPrefab p) {
            bool turns = (p.Start != "none" && p.Start != "parallel") || (p.End != "none" && p.End != "parallel");
            return turns ? Math.Max(24, (p.Layout == "side" ? 0 : p.Width) * 2 + 10) : 4;
        }

        public static int PreviewSpan(StationQuickPrefab p) {
            if (TracksOnly(p)) return Math.Max(p.Run, p.Width + 8);
            bool extended = p.Kind == "platform" && p.Tracks && (p.Start != "none" || p.End != "none");
            return Math.Max(p.Width, p.Length + (extended ? 2 * p.Run : 0));
        }
    }

    /// <summary>Paired coextensive track socket for Quick Build extensions (port of <c>build/quickSnap.ts</c>).</summary>
    public sealed class StationQuickTrackSocket {
        public string Id;
        public StationModuleRecord TrackA;
        public StationModuleRecord TrackB;
        public int End; // 1 or -1
        public double X;
        public double Y;
        public int Spread;
        public int Height;
        public readonly HashSet<StationCellKey> Caps = new HashSet<StationCellKey>();
        public bool Above;
        public bool Below;
        public readonly List<int> Adjacent = new List<int>();
    }

    public static class StationQuickSnap {
        static int BridgeStopperEnd(StationModuleRecord m) {
            if (m == null) return 0;
            string s = m.Config.Text("bridgeStopper");
            if (s == "end") return 1;
            if (s == "start") return -1;
            return 0;
        }

        public static List<StationQuickTrackSocket> TrackSockets(StationIndex index, int z, string lineId) {
            var sockets = new List<StationQuickTrackSocket>();
            if (index == null) return sockets;
            var line = StationRailPlanner.ResolveLine(index, lineId);
            if (line == null) return sockets;
            var allTracks = index.ModulesOfType("track");
            var tracks = new List<StationModuleRecord>();
            var available = new List<StationModuleRecord>();
            for (int i = 0; i < allTracks.Count; i++) {
                var t = allTracks[i];
                if (t == null || t.Z != z) continue;
                tracks.Add(t);
                if (string.Equals(t.Config.Text("line"), line.Id, StringComparison.Ordinal) && !t.Diversion.HasValue)
                    available.Add(t);
            }
            if (available.Count < 2) return sockets;
            var used = new HashSet<StationModuleRecord>();
            for (int bi = 0; bi < available.Count; bi++) {
                var baseTrack = available[bi];
                if (used.Contains(baseTrack)) continue;
                int d = Math.Max(1, baseTrack.Depth);
                var group = new List<(StationModuleRecord Track, int Row)>();
                for (int ti = 0; ti < available.Count; ti++) {
                    var track = available[ti];
                    if (used.Contains(track) || track.Width != baseTrack.Width ||
                        Math.Abs(track.EffectiveRotation - baseTrack.EffectiveRotation) > 1e-8 ||
                        Math.Max(1, track.Depth) != d ||
                        track.Config.Bool("tunnel") != baseTrack.Config.Bool("tunnel") ||
                        track.Config.Bool("bridge") != baseTrack.Config.Bool("bridge")) continue;
                    StationBlockAxis.RailPoint(track.X, track.Y, track.EffectiveRotation, track.RailOffsetX, track.RailOffsetY, 0, 0, out double tx, out double ty);
                    StationBlockAxis.RailLocal(baseTrack.X, baseTrack.Y, baseTrack.EffectiveRotation, baseTrack.RailOffsetX, baseTrack.RailOffsetY, tx, ty, out double along, out double across);
                    int rAcross = (int)StationBlockAxis.JsRound(across);
                    if (Math.Abs(along) > 1e-6 || Math.Abs(across - rAcross) > 1e-6) continue;
                    used.Add(track);
                    group.Add((track, rAcross));
                }
                group.Sort((u, v) => u.Row.CompareTo(v.Row));
                for (int i = 0; i + 1 < group.Count; i++) {
                    var a = group[i].Track;
                    var b = group[i + 1].Track;
                    int spread = group[i + 1].Row - group[i].Row;
                    if (spread < d || spread - d > 64) continue;
                    i++;
                    foreach (int end in new[] { 1, -1 }) {
                        int col = end > 0 ? a.Width : -1;
                        StationBlockAxis.RailPoint(a.X, a.Y, a.EffectiveRotation, a.RailOffsetX, a.RailOffsetY,
                            col - end * 0.5, (spread + d - 1) / 2.0, out double sx, out double sy);
                        var caps = new HashSet<StationCellKey>();
                        bool busy = false;
                        int height = 5;
                        foreach (var src in new[] { a, b }) {
                            if (BridgeStopperEnd(src) == end) busy = true;
                            StationBlockAxis.RailPoint(src.X, src.Y, src.EffectiveRotation, src.RailOffsetX, src.RailOffsetY, col, 0, out double u, out double v);
                            StationBlockAxis.AngledCells(u, v, src.EffectiveRotation, 0, 0, 1, d, (tx, ty) => {
                                for (int oi = 0; oi < tracks.Count; oi++) {
                                    var other = tracks[oi];
                                    if (other != src && StationRailRules.Covers(other, tx, ty, z)) { busy = true; break; }
                                }
                                bool legacy = src.Id.StartsWith("quick-", StringComparison.Ordinal) &&
                                    !src.Config.Bool("tunnel") && !src.Config.Bool("bridge") &&
                                    (index.GetCell(tx, ty, z - 1)?.HasTag("wall") == true);
                                if (legacy) {
                                    bool hasCeil = false;
                                    for (int ci = 0; ci < 7; ci++) {
                                        var cc = index.GetCell(tx, ty, z + 5 + ci);
                                        if (cc != null && cc.HasTag("suspended-ceiling") &&
                                            cc.Finish.TryGetValue("bottom", out var bf) && bf == "ceil.baffle") {
                                            hasCeil = true; break;
                                        }
                                    }
                                    legacy = hasCeil;
                                }
                                for (int k = z - 1; k < z + 11; k++) {
                                    var c = index.GetCell(tx, ty, k);
                                    if (c == null || !c.HasTag("wall")) break;
                                    bool hasPortal = c.HasTag("quick-portal:" + src.Id);
                                    bool legacyEnamel = false;
                                    if (!hasPortal && legacy && c.Tags.Count == 1) {
                                        foreach (var fv in c.Finish.Values)
                                            if (fv == "wall.enamel#e1e4e5") { legacyEnamel = true; break; }
                                    }
                                    if (!hasPortal && !legacyEnamel) break;
                                    caps.Add(c.Key);
                                    height = Math.Max(height, k + 1 - z);
                                }
                            });
                        }
                        if (busy) continue;
                        StationModuleRecord stacked = null;
                        for (int oi = 0; oi < allTracks.Count; oi++) {
                            var m = allTracks[oi];
                            if (m == null || m.Z == z) continue;
                            if (!string.Equals(m.Config.Text("line"), line.Id, StringComparison.Ordinal)) continue;
                            if (m.Width == a.Width && Math.Abs(m.EffectiveRotation - a.EffectiveRotation) <= 1e-8 &&
                                m.X == a.X && m.Y == a.Y && Math.Abs(m.Z - z) <= 11) {
                                stacked = m; break;
                            }
                        }
                        bool above = stacked != null && stacked.Z > z;
                        bool below = stacked != null && stacked.Z < z;
                        if (above) height = Math.Max(3, stacked.Z - z - 2);
                        var adj = new List<int>();
                        for (int gi = 0; gi < group.Count; gi++) {
                            var gt = group[gi].Track;
                            if (gt == a || gt == b) continue;
                            int t = group[gi].Row - group[i - 1].Row;
                            if (t == -d || t == spread + d) adj.Add(Math.Sign(t));
                        }
                        var sock = new StationQuickTrackSocket {
                            Id = "[\"" + a.Id + "\",\"" + b.Id + "\"," + end + "]",
                            TrackA = a, TrackB = b, End = end,
                            X = sx, Y = sy, Spread = spread, Height = height,
                            Above = above, Below = below,
                        };
                        foreach (var c in caps) sock.Caps.Add(c);
                        sock.Adjacent.AddRange(adj);
                        sockets.Add(sock);
                    }
                }
            }
            return sockets;
        }

        public static (int X, int Y, StationQuickPrefab Spec) SnappedRun(StationQuickTrackSocket socket, StationQuickPrefab spec) {
            var a = socket.TrackA;
            int d = Math.Max(1, a.Depth);
            var p = spec.Clone();
            p.Width = socket.Spread - d;
            p.Height = socket.Height;
            p.Angle = StationQuickBuild.Heading(a.EffectiveRotation * 90.0);
            int run = Math.Max(p.Run, StationQuickBuild.MinimumRun(p));
            StationBlockAxis.RailPoint(a.X, a.Y, a.EffectiveRotation, a.RailOffsetX, a.RailOffsetY,
                (socket.End > 0 ? a.Width - 0.5 : -0.5) + socket.End * run / 2.0, (socket.Spread + d - 1) / 2.0,
                out double x, out double y);
            return ((int)StationBlockAxis.JsRound(x), (int)StationBlockAxis.JsRound(y), p);
        }

        public static StationQuickTrackSocket NearestSocket(StationIndex index, int z, string lineId,
            StationQuickPrefab spec, double x, double y, bool opening = false) {
            if (!StationQuickBuild.TracksOnly(spec)) return null;
            StationQuickTrackSocket best = null;
            double distance = double.PositiveInfinity;
            var list = TrackSockets(index, z, lineId);
            for (int si = 0; si < list.Count; si++) {
                var socket = list[si];
                var centre = SnappedRun(socket, spec);
                double dx = x - socket.X, dy = y - socket.Y;
                var a = socket.TrackA;
                StationBlockAxis.RotateLocal(-a.EffectiveRotation, dx, dy, out double along, out double across);
                double half = socket.Spread / 2.0;
                double portal = Math.Sqrt(along * along + Math.Pow(Math.Min(Math.Abs(across), Math.Abs(Math.Abs(across) - half)), 2));
                double score = Math.Min(portal, Math.Sqrt((x - centre.X) * (x - centre.X) + (y - centre.Y) * (y - centre.Y)));
                int run = Math.Max(spec.Run, StationQuickBuild.MinimumRun(spec));
                double offset = (spec.Width + Math.Max(1, a.Depth)) / 2.0;
                foreach (int end in new[] { -1, 1 }) {
                    StationBlockAxis.RotateLocal(spec.Angle / 90.0, end * run / 2.0, 0, out double u, out double v);
                    if (along * socket.End < 0) continue;
                    StationBlockAxis.RotateLocal(-a.EffectiveRotation, dx + u, dy + v, out double i, out double j);
                    score = Math.Min(score, 3 + Math.Sqrt(i * i + j * j));
                    foreach (int side in new[] { -1, 1 }) {
                        StationBlockAxis.RotateLocal(spec.Angle / 90.0 - a.EffectiveRotation, 0, side * offset, out double r, out double t);
                        double dj = Math.Abs(j + t) - half;
                        score = Math.Min(score, 3 + Math.Sqrt((i + r) * (i + r) + dj * dj));
                    }
                }
                if (score >= (opening ? a.Width / 2.0 + 15 : 7) || score >= distance) continue;
                best = socket;
                distance = score;
            }
            return best;
        }
    }

    public sealed class StationQuickPlacement {
        public bool Blocked;
        public int X;
        public int Y;
        public StationQuickPrefab Spec;
        public StationQuickTrackSocket Snap;
        public readonly List<StationCellWrite> Cells = new List<StationCellWrite>();
        public readonly List<StationEditDraft> Modules = new List<StationEditDraft>();
        public readonly List<StationCellKey> RemovedCaps = new List<StationCellKey>();

        /// <summary>Convert a non-blocked quick placement into one atomic <see cref="StationCellPatch"/>.</summary>
        public StationCellPatch ToPatch() {
            var patch = new StationCellPatch();
            if (Blocked) return patch;
            for (int i = 0; i < RemovedCaps.Count; i++) patch.Add(StationCellWrite.Drop(RemovedCaps[i]));
            for (int i = 0; i < Cells.Count; i++) {
                var c = Cells[i];
                var shifted = new StationCellWrite {
                    Key = new StationCellKey(c.Key.X + X, c.Key.Y + Y, c.Key.Z),
                    Mode = c.Mode,
                    Void = c.Void,
                    Zone = c.Zone,
                    Room = c.Room,
                    Axis = c.Axis,
                    Plan = c.Plan != null ? (double[])c.Plan.Clone() : null,
                    PlanUv = c.PlanUv != null ? (double[])c.PlanUv.Clone() : null,
                    Patches = c.Patches,
                    HasPatches = c.HasPatches,
                };
                shifted.Tags.AddRange(c.Tags);
                foreach (var kv in c.Finish) shifted.Finish[kv.Key] = kv.Value;
                patch.Add(shifted);
            }
            for (int i = 0; i < Modules.Count; i++) {
                var copy = Modules[i].Clone();
                copy.X += X;
                copy.Y += Y;
                patch.AddModule(copy);
            }
            return patch;
        }
    }

    /// <summary>
    /// Engine-only port of <c>build/quickTemplate.ts</c> + <c>build/quickPlatform.ts</c>
    /// (Quick Build UI remains hidden; this engine provides full placement/geometry/test parity).
    /// </summary>
    public static class StationQuickTemplate {
        static readonly string[] Posters = {
            "landscape-31-jpg", "landscape-1-webp", "landscape-3-jfif", "landscape-32-jpg", "landscape-6-webp",
        };

        static int RowOf(StationQuickBand b) => (int)Math.Ceiling(b.Y - b.Width / 2.0);

        static StationEditDraft MakeTrackDraft(string id, string lineId, string dir, string power,
            double rot, double x, double y, int z, int w, int d,
            string boardSide = null, string alightSide = null) {
            StationBlockAxis.RailAnchor(x, y, out int ax, out int ay, out bool hasOff, out double rx, out double ry);
            int qRot = StationBlockAxis.NormRot((int)Math.Floor(rot));
            var draft = new StationEditDraft {
                Id = id,
                Type = "track",
                X = ax, Y = ay, Z = z,
                Width = w, Depth = d,
                Rotation = qRot,
                ExactRotation = StationBlockAxis.IsInteger(rot) ? (double?)null : rot,
                HasRailOffset = hasOff, RailOffsetX = rx, RailOffsetY = ry,
            };
            draft.Set("line", lineId);
            draft.Set("dir", dir);
            draft.Set("power", string.IsNullOrEmpty(power) ? "third-rail" : power);
            if (!string.IsNullOrEmpty(boardSide)) draft.Set("boardSide", boardSide);
            if (!string.IsNullOrEmpty(alightSide)) draft.Set("alightSide", alightSide);
            return draft;
        }

        static StationEditDraft MakeExtensionDraft(StationEditDraft src, int end, int length, string id,
            bool bridge, string railing, string lining) {
            int w = Math.Max(1, length);
            double rot = src.EffectiveRotation;
            StationBlockAxis.RailPoint(src.X, src.Y, rot, src.RailOffsetX, src.RailOffsetY,
                end > 0 ? Math.Max(1, src.Width) : -w, 0, out double px, out double py);
            var draft = MakeTrackDraft(id, src.Text("line"), src.Text("dir"), src.Text("power"),
                rot, px, py, src.Z, w, Math.Max(1, src.Depth));
            if (bridge) {
                draft.Set(true, "bridge");
                draft.Set("bridgeRailing", railing);
                draft.Set("catenaryStyle", "gantry");
            } else {
                draft.Set(true, "tunnel");
                if (lining != "blocks") draft.Set("tunnelLining", lining);
            }
            return draft;
        }

        static StationIndex BuildTempIndex(StationDocument baseDoc, List<StationCellWrite> cells, List<StationEditDraft> modules) {
            var cellList = new List<StationCellRecord>(cells.Count);
            for (int i = 0; i < cells.Count; i++) {
                var c = cells[i];
                cellList.Add(new StationCellRecord(c.Key.X, c.Key.Y, c.Key.Z, "full", c.Void ? "void" : "solid",
                    c.Zone, c.Tags.ToArray(), c.Finish, null, null, 0, c.Axis, c.Plan, c.PlanUv, c.Patches));
            }
            var modList = new List<StationModuleRecord>(modules.Count);
            for (int i = 0; i < modules.Count; i++) modList.Add(StationModulePlacement.ToRecord(modules[i]));
            var doc = new StationDocument(
                baseDoc.Name, baseDoc.NameEn, baseDoc.City, baseDoc.Seed, baseDoc.LevelBase, baseDoc.StoreyHeight,
                baseDoc.Day,
                StationRecordPages<StationCellRecord>.FromArray(cellList.ToArray(), out _),
                StationRecordPages<StationModuleRecord>.FromArray(modList.ToArray(), out _),
                baseDoc.Lines, 0, 0, StationSource.None, "", "", null,
                floors: baseDoc.Floors, skyStyle: baseDoc.SkyStyle, savedBuildAxis: baseDoc.SavedBuildAxis);
            return new StationIndex(doc);
        }

        public static StationQuickPlacement QuickPlacement(StationIndex index, StationQuickDraft draft, int top, string lineId) {
            var result = new StationQuickPlacement { Blocked = true, X = draft.X, Y = draft.Y, Spec = draft.Spec };
            if (index == null || draft?.Spec == null) return result;
            var snap = !string.IsNullOrEmpty(draft.Snap) && StationQuickBuild.TracksOnly(draft.Spec)
                ? StationQuickSnap.TrackSockets(index, top, lineId).Find(s => s.Id == draft.Snap)
                : null;
            int placeX = draft.X, placeY = draft.Y;
            var spec = draft.Spec.Clone();
            if (snap != null) {
                var snapped = StationQuickSnap.SnappedRun(snap, spec);
                placeX = snapped.X; placeY = snapped.Y; spec = snapped.Spec;
            }
            var line = StationRailPlanner.ResolveLine(index, lineId);
            int bedW = 0, bedD = 3;
            if (line != null) StationRailRules.PieceForLine(line, out bedW, out bedD);
            bool platform = spec.Kind == "platform";
            bool only = StationQuickBuild.TracksOnly(spec);
            int run = Math.Max(spec.Run, StationQuickBuild.MinimumRun(spec));
            var p = spec.Clone();
            if (only) {
                p.Layout = "island"; p.Length = run; p.Run = run; p.Start = "none";
                p.End = spec.End == "none" ? "parallel" : spec.End; p.Tracks = true;
            } else if (platform) {
                p.Length = bedW; p.Bend = 0; p.Run = run;
            }
            double rot = p.Angle / 90.0;
            int origin = -(int)Math.Floor(p.Length / 2.0);
            var cells = new List<StationCellWrite>();
            var modules = new List<StationEditDraft>();
            var details = new List<StationEditDraft>();
            var used = new HashSet<string>(StringComparer.Ordinal);
            foreach (var m in index.Document.Modules) used.Add(m.Id);
            int serial = 0;
            string NextId() {
                string id;
                do { id = "quick-" + (++serial); }
                while (used.Contains(id) || used.Contains("edge-" + id + "-left") || used.Contains("edge-" + id + "-right"));
                used.Add(id);
                return id;
            }

            void AddFloorCell(int cx, int cy, int cz, double along) {
                var w = StationCellWrite.Set(new StationCellKey(cx, cy, cz), false);
                w.Finish["top"] = StationQuickBuild.FinishMaterial(p.Finish);
                if (platform && p.Layout == "stacked" && cz == top) w.Finish["bottom"] = "ceil.baffle";
                w.Zone = platform ? "platform" : (p.Kind == "hall" && along < 0 ? "unpaid" : "paid");
                cells.Add(w);
            }

            var section = (only || (platform && line == null))
                ? new List<StationQuickBand>()
                : StationQuickBuild.Bands(p, bedD);
            int railCount = 0;
            for (int i = 0; i < section.Count; i++) {
                var b = section[i];
                int row = RowOf(b);
                int z = top + b.Z;
                if (b.Rail) {
                    if (!p.Tracks) continue;
                    StationBlockAxis.RotateLocal(rot, origin, row, out double rx, out double ry);
                    bool up = (railCount++ % 2) == 0;
                    string boardSide = null, alightSide = null;
                    if (i - 1 >= 0 && section[i - 1].Edges.Length > 0 && i + 1 < section.Count && section[i + 1].Edges.Length > 0) {
                        boardSide = up ? "left" : "right";
                        alightSide = up ? "right" : "left";
                    }
                    modules.Add(MakeTrackDraft(NextId(), line.Id, up ? "up" : "down", line.Power,
                        rot, rx, ry, z, p.Length, bedD, boardSide, alightSide));
                    continue;
                }
                int first = cells.Count;
                if (platform) {
                    StationBlockAxis.RotateLocal(rot, origin, row, out double sx, out double sy);
                    StationBlockAxis.AngledCells(sx, sy, rot, 0, 0, p.Length, b.Width, (u, v) => AddFloorCell(u, v, z, 0));
                    if (Math.Abs(p.Angle % 90.0) > 1e-9) {
                        ApplyFitDeck(cells, first, p.Angle, p.Length, b.Width,
                            (u, v) => {
                                StationBlockAxis.RotateLocal(-rot, u - 0.5, v - 0.5, out double li, out double lj);
                                return (li - origin + 0.5, lj - row + 0.5);
                            },
                            (li, lj) => {
                                StationBlockAxis.RotateLocal(rot, origin + li - 0.5, row + lj - 0.5, out double wx, out double wy);
                                return (wx + 0.5, wy + 0.5);
                            }, false);
                    }
                    if (p.Furnished && p.Tracks) {
                        for (int col = origin; col < origin + p.Length; col++) {
                            for (int ei = 0; ei < b.Edges.Length; ei++) {
                                int side = b.Edges[ei];
                                StationBlockAxis.RotateLocal(rot, col, row + (side < 0 ? 1 : b.Width - 2), out double tx, out double ty);
                                StationBlockAxis.RailAnchor(tx, ty, out int ax, out int ay, out bool hasOff, out double rox, out double roy);
                                var tac = new StationEditDraft {
                                    Id = NextId(), Type = "tactile", X = ax, Y = ay, Z = z,
                                    Rotation = StationBlockAxis.NormRot((int)Math.Floor(rot)),
                                    ExactRotation = StationBlockAxis.IsInteger(rot) ? (double?)null : rot,
                                    HasRailOffset = hasOff, RailOffsetX = rox, RailOffsetY = roy,
                                };
                                tac.Set("variant", "guide");
                                tac.Set("colour", "yellow");
                                details.Add(tac);
                            }
                        }
                    }
                } else {
                    StationQuickBuild.RoomFloor(p, (x, y, along, _) => AddFloorCell(x, y, z, along));
                    if (Math.Abs(p.Bend) > 1e-9 || Math.Abs(p.Angle % 90.0) > 1e-9) {
                        ApplyFitDeck(cells, first, p.Angle, p.Length, p.Width,
                            (x, y) => {
                                StationQuickBuild.RoomLocal(p, x, y, out double li, out double lj);
                                return (li + p.Length / 2.0, lj + p.Width / 2.0);
                            },
                            (li, lj) => {
                                var at = StationQuickBuild.Pose(p, li - p.Length / 2.0, lj - p.Width / 2.0);
                                return (at.X, at.Y);
                            }, Math.Abs(p.Bend) > 1e-9);
                    }
                }

                var furns = StationQuickBuild.Furnishings(p, b.Width);
                for (int fi = 0; fi < furns.Count; fi++) {
                    var item = furns[fi];
                    var at = StationQuickBuild.Pose(p, item.X, item.Y);
                    double u, v;
                    if (platform) {
                        StationBlockAxis.RotateLocal(rot, Math.Floor(item.X), Math.Floor(row + b.Width / 2.0 + item.Y), out u, out v);
                    } else {
                        u = Math.Floor(at.X); v = Math.Floor(at.Y);
                    }
                    int mx = (int)StationBlockAxis.JsRound(u), my = (int)StationBlockAxis.JsRound(v);
                    int degrees = (int)StationBlockAxis.JsRound(at.Yaw * 180.0 / Math.PI);
                    int facing = ((int)Math.Floor(degrees / 90.0) % 4 + 4) % 4;
                    int turn = ((item.Type == "gate" ? facing + 3 : facing) % 4 + 4) % 4;
                    string palette = item.Type switch {
                        "seat" => "bench-steel-2",
                        "machine" => "tvm",
                        "gate" => "gate",
                        "column" => "pillar-thick",
                        _ => "linemap-stand",
                    };
                    var req = new StationPlacementRequest {
                        Id = NextId(), ToolType = palette, Rotation = turn,
                        PillarLength = Math.Max(2, p.Height - 1),
                        Hit = new StationPlacementHit(mx, my, z, mx, my, z, true, new StationPoint(mx + 0.5, my + 0.5, z + 1), z + 1),
                    };
                    if (StationModuleFamilies.TryCreate(index, req, null, out var mDraft, out _)) {
                        if (Math.Abs(p.Angle % 90.0) > 1e-9 || Math.Abs(p.Bend) > 1e-9) {
                            mDraft.Axis = StationBlockAxis.AxisDegrees(degrees);
                            mDraft.HasRailOffset = true;
                            mDraft.RailOffsetX = platform ? u - mx : at.X - mx - 0.5;
                            mDraft.RailOffsetY = platform ? v - my : at.Y - my - 0.5;
                        }
                        if (mDraft.Type == "pillar") { mDraft.Set("size", "thick"); mDraft.Set(p.Height - 1, "height"); }
                        details.Add(mDraft);
                    }
                }
            }

            // Derive platform edges over authored deck cells.
            var deckKeys = new HashSet<StationCellKey>();
            for (int i = 0; i < cells.Count; i++) deckKeys.Add(cells[i].Key);
            var tempIdx = BuildTempIndex(index.Document, cells, modules);
            int baseTrackCount = modules.Count;
            for (int ti = 0; ti < baseTrackCount; ti++) {
                var tr = modules[ti];
                if (tr.Type != "track") continue;
                var rp = new StationRailPlan {
                    LineId = tr.Text("line"), Direction = tr.Text("dir"), Rotation = tr.Rotation,
                    X = tr.X, Y = tr.Y, Z = tr.Z, Width = tr.Width, Depth = tr.Depth, Track = tr,
                };
                var edges = StationRailPlanner.DerivePlatformEdges(tempIdx, rp);
                for (int ei = 0; ei < edges.Count; ei++) {
                    var ec = StationFootprints.EdgeCells(StationModulePlacement.ToRecord(edges[ei]));
                    if (ec.Length > 0 && deckKeys.Contains(new StationCellKey((int)Math.Round(ec[0].X), (int)Math.Round(ec[0].Y), edges[ei].Z)))
                        modules.Add(edges[ei]);
                }
            }

            // Shell builder shared by platform enclosure and crossover chambers.
            var takenCells = new HashSet<StationCellKey>(deckKeys);
            double shellOx = 0, shellOy = 0;
            StationEditDraft[] snapPair = null;
            if (snap != null) {
                var aDraft = StationModulePlacement.DraftOf(snap.TrackA);
                var bDraft = StationModulePlacement.DraftOf(snap.TrackB);
                aDraft.X -= placeX; aDraft.Y -= placeY;
                bDraft.X -= placeX; bDraft.Y -= placeY;
                snapPair = new[] { aDraft, bDraft };
                StationBlockAxis.RailPoint(aDraft.X, aDraft.Y, aDraft.EffectiveRotation, aDraft.RailOffsetX, aDraft.RailOffsetY, 0, 0, out shellOx, out shellOy);
            }

            void AddShell(int s, int t, int z0, int w, int d, int h, string kind, string owner = null, string portal = null) {
                if (w <= 0 || d <= 0 || h <= 0) return;
                StationBlockAxis.RotateLocal(rot, s, t, out double rx, out double ry);
                var strip = new List<StationCellWrite>();
                StationBlockAxis.AngledCells(rx + shellOx, ry + shellOy, rot, 0, 0, w, d, (cx, cy) => {
                    strip.Add(StationCellWrite.Set(new StationCellKey(cx, cy, z0), false));
                });
                bool endWall = w == 1 && d > 1;
                if (Math.Abs(p.Angle % 90.0) > 1e-9) {
                    ApplyFitDeck(strip, 0, p.Angle, endWall ? d : w, endWall ? w : d,
                        (cx, cy) => {
                            StationBlockAxis.RotateLocal(-rot, cx - shellOx - 0.5, cy - shellOy - 0.5, out double li, out double lj);
                            return endWall ? (lj - t + 0.5, s - li + 0.5) : (li - s + 0.5, lj - t + 0.5);
                        },
                        (li, lj) => {
                            double wx, wy;
                            if (endWall) StationBlockAxis.RotateLocal(rot, s + 0.5 - lj, t + li - 0.5, out wx, out wy);
                            else StationBlockAxis.RotateLocal(rot, s + li - 0.5, t + lj - 0.5, out wx, out wy);
                            return (wx + shellOx + 0.5, wy + shellOy + 0.5);
                        }, false);
                }
                var tags = new List<string>();
                if (kind == "roof") tags.Add("suspended-ceiling");
                else if (kind == "wall") tags.Add("wall");
                if (!string.IsNullOrEmpty(owner)) { tags.Add("tunnel-shell"); tags.Add("tunnel-shell:" + owner); }
                if (!string.IsNullOrEmpty(portal)) tags.Add("quick-portal:" + portal);
                string wallMat = !string.IsNullOrEmpty(owner) ? "wall.plaster" : "wall.enamel#e1e4e5";
                for (int k = 0; k < h; k++) {
                    for (int si = 0; si < strip.Count; si++) {
                        var tile = strip[si];
                        var key = new StationCellKey(tile.Key.X, tile.Key.Y, z0 + k);
                        if (!takenCells.Add(key)) continue;
                        var copy = tile.Axis != 0 || tile.Plan != null || tile.HasPatches
                            ? StationCellWrite.SetOriented(key, tile.Axis, tile.Plan != null ? (double[])tile.Plan.Clone() : null,
                                tile.PlanUv != null ? (double[])tile.PlanUv.Clone() : null, tile.Patches, tile.HasPatches)
                            : StationCellWrite.Set(key, false);
                        copy.Tags.AddRange(tags);
                        if (kind == "wall") { copy.Finish["n"] = wallMat; copy.Finish["s"] = wallMat; copy.Finish["e"] = wallMat; copy.Finish["w"] = wallMat; }
                        else if (kind == "roof") copy.Finish["bottom"] = !string.IsNullOrEmpty(owner) ? "ceil.metal" : "ceil.baffle";
                        else copy.Finish["top"] = "floor.concrete";
                        cells.Add(copy);
                    }
                }
            }

            void ExtendPair(StationEditDraft pairA, StationEditDraft pairB, int end, int s, int row, int spread,
                bool lower = false, bool portal = true, bool aboveLowerDeck = false) {
                string style = end == -1 && !only ? p.Start : p.End;
                if (style == "none") return;
                int z = pairA.Z;
                bool junction = style != "parallel";
                int d = Math.Max(1, pairA.Depth);
                bool split = p.Layout == "split";
                bool chamber = z < 0 && (junction || spread < 5 || split || (portal && only));
                bool isBridge = z > 0;
                string lining = z < 0 && !chamber ? "round" : chamber ? "blocks" : "none";
                int firstMod = modules.Count;
                var pairArr = new[] { pairA, pairB };
                for (int lane = 0; lane < 2; lane++) {
                    int across = lane == 0 ? spread : -spread;
                    bool main = !junction || style == "cross" || (style == "mergeTop" ? lane == 1 : lane == 0);
                    if (main) {
                        var straight = MakeExtensionDraft(pairArr[lane], end, p.Run, NextId(), isBridge, junction ? "none" : "railing", lining);
                        if (junction) straight.JunctionSide = across > 0 ? 1 : -1;
                        modules.Add(straight);
                    }
                    if (!main || style == "cross") {
                        var curve = MakeExtensionDraft(pairArr[lane], end, (int)StationBlockAxis.JsRound(p.Run * 0.86), NextId(), isBridge, junction ? "none" : "railing", lining);
                        curve.Diversion = new TrackDiversion(end, across, portal ? 1 : 0, hasLead: portal);
                        modules.Add(curve);
                    }
                }
                if (chamber && firstMod < modules.Count) {
                    string owner = modules[firstMod].Id;
                    bool left = !split || row + spread < 0;
                    bool right = !split || row + spread >= 0;
                    int firstRow = row - (left ? 1 : 0);
                    int width = spread + d + (left ? 1 : 0) + (right ? 1 : 0);
                    int inset = portal ? 1 : 0;
                    int from = s + (end == 1 ? inset : 0);
                    int length = p.Run - inset;
                    if (left) AddShell(from, row - 1, z - 1, length, 1, p.Height + 1, "wall", owner);
                    if (right) AddShell(from, row + spread + d, z - 1, length, 1, p.Height + 1, "wall", owner);
                    if (!lower) AddShell(from, firstRow, z + p.Height, length, width, 1, "roof", owner);
                    else if (z + p.Height >= 0) AddShell(from, firstRow, z + p.Height - 2, length, width, 1, "roof", owner);
                    AddShell(aboveLowerDeck ? from : s, firstRow, z - 2, aboveLowerDeck ? length : p.Run, width, 1, "base", owner);
                }
            }

            if (snap != null && snapPair != null) {
                ExtendPair(snapPair[0], snapPair[1], snap.End, snap.End == 1 ? snapPair[0].Width : -p.Run, 0, snap.Spread,
                    false, snap.Caps.Count > 0, snap.Below);
            } else if (only && line != null) {
                int row = -(int)Math.Floor((p.Width + 2 * bedD) / 2.0);
                int spread = p.Width + bedD;
                StationBlockAxis.RotateLocal(rot, origin - 1, row, out double lx0, out double ly0);
                StationBlockAxis.RotateLocal(rot, origin - 1, row + spread, out double lx1, out double ly1);
                var lead0 = MakeTrackDraft("lead0", line.Id, "up", line.Power, rot, lx0, ly0, top, 1, bedD);
                var lead1 = MakeTrackDraft("lead1", line.Id, "down", line.Power, rot, lx1, ly1, top, 1, bedD);
                ExtendPair(lead0, lead1, 1, origin, row, spread, false, false, false);
            } else if (p.Tracks) {
                var baseTracks = new List<StationEditDraft>();
                for (int i = 0; i < modules.Count; i++) if (modules[i].Type == "track") baseTracks.Add(modules[i]);
                var railRows = new List<int>();
                for (int i = 0; i < section.Count; i++) if (section[i].Rail) railRows.Add(RowOf(section[i]));
                for (int i = 0; i + 1 < baseTracks.Count && i + 1 < railRows.Count; i += 2) {
                    foreach (int end in new[] { -1, 1 }) {
                        ExtendPair(baseTracks[i], baseTracks[i + 1], end,
                            end == -1 ? origin - p.Run : origin + p.Length, railRows[i], railRows[i + 1] - railRows[i],
                            baseTracks[i].Z < top, true, false);
                    }
                }
            }

            // Append valid non-tactile furniture and tactile strips.
            var snapIdx = BuildTempIndex(index.Document, cells, modules);
            for (int di = 0; di < details.Count; di++) {
                var m = details[di];
                if (m.Type == "tactile") continue;
                var cols = new List<string>();
                var unv = new List<string>();
                if (string.IsNullOrEmpty(StationModulePlacement.ValidateExtension(snapIdx, null, m, cols, unv))) {
                    modules.Add(m);
                    snapIdx = BuildTempIndex(index.Document, cells, modules);
                }
            }
            for (int di = 0; di < details.Count; di++) {
                if (details[di].Type == "tactile") modules.Add(details[di]);
            }

            // Platform enclosure (walls, ceiling, billboards, lights, screen ends).
            if (platform && !only && line != null) {
                var dzSet = new HashSet<int>();
                for (int i = 0; i < section.Count; i++) dzSet.Add(section[i].Z);
                foreach (int dz in dzSet) {
                    var rows = section.FindAll(b => b.Z == dz);
                    int lo = RowOf(rows[0]);
                    int hi = RowOf(rows[rows.Count - 1]) + rows[rows.Count - 1].Width;
                    int z = top + dz;
                    AddShell(origin - 1, lo - 1, z - 1, p.Length + 2, 1, p.Height + 1, "wall");
                    AddShell(origin - 1, hi, z - 1, p.Length + 2, 1, p.Height + 1, "wall");
                    var beds = modules.FindAll(m => m.Type == "track" && !m.Bool("tunnel") && !m.Bool("bridge") && m.Z == z);
                    foreach (int dir in new[] { -1, 1 }) {
                        int s = dir < 0 ? origin - 1 : origin + p.Length;
                        bool open = p.Tracks && (dir < 0 ? p.Start : p.End) != "none";
                        int lane = 0;
                        for (int ri = 0; ri < rows.Count; ri++) {
                            var row = rows[ri];
                            if (open && row.Rail) continue;
                            string portalId = row.Rail && lane < beds.Count ? beds[lane++].Id : null;
                            AddShell(s, RowOf(row), z - 1, 1, row.Width, p.Height + 1, "wall", null, portalId);
                        }
                    }
                    if (dz == 0) AddShell(origin - 1, lo - 1, z + p.Height, p.Length + 2, hi - lo + 2, 1, "roof");
                }
            }

            // Sync bridge piers in template space.
            var fullIdx = BuildTempIndex(index.Document, cells, modules);
            var existingTrackCount = modules.Count;
            for (int mi = 0; mi < existingTrackCount; mi++) {
                var tm = modules[mi];
                if (tm.Type != "track" || !tm.Bool("bridge")) continue;
                var rec = StationModulePlacement.ToRecord(tm);
                var piers = StationBridgePillars.Candidates(fullIdx, rec);
                for (int pi = 0; pi < piers.Count; pi++) modules.Add(piers[pi]);
            }

            // Check occupancy against committed station.
            var removedCaps = snap != null ? new HashSet<StationCellKey>(snap.Caps) : new HashSet<StationCellKey>();
            bool blocked = false;
            int bottom = platform && !only && p.Layout == "stacked" ? top - p.Height : top;
            if (bottom < StationFloors.MinZ || top > StationFloors.MaxZ) blocked = true;
            var editWorld = StationCellEditWorld.Build(index);
            if (!blocked) {
                for (int ci = 0; ci < cells.Count && !blocked; ci++) {
                    var c = cells[ci];
                    int u = c.Key.X + placeX, v = c.Key.Y + placeY, k = c.Key.Z;
                    if (k < StationFloors.MinZ || k > StationFloors.MaxZ || Math.Abs(u) > 4095 || Math.Abs(v) > 4095) {
                        blocked = true; break;
                    }
                    int hgt = !string.IsNullOrEmpty(c.Zone) ? p.Height : 1;
                    for (int h = k; h < k + hgt; h++) {
                        var existing = index.GetCell(u, v, h);
                        if (existing != null && !removedCaps.Contains(existing.Key) &&
                            !(p.Kind == "passage" && h == k && existing.IsSolid && existing.Tags.Count == 0)) {
                            blocked = true; break;
                        }
                    }
                    if (!blocked && index.Document.ModuleCount > 0 && !StationCellPlanner.BlockReason(editWorld, u, v, k).Ok)
                        blocked = true;
                }
            }
            if (!blocked && p.Kind == "passage" && index.Document.CellCount > 0) {
                // Passage multi-angle join: drop cells that coincide with existing solids, clip seam via JoinBlockPlans.
                var existingAtZ = new HashSet<StationCellKey>();
                var allDrafts = new List<StationCellPlanDraft>(cells.Count);
                var filtered = new List<StationCellWrite>(cells.Count);
                var strokeKeys = new List<StationCellKey>(cells.Count);
                for (int i = 0; i < cells.Count; i++) {
                    var c = cells[i];
                    var worldKey = new StationCellKey(c.Key.X + placeX, c.Key.Y + placeY, c.Key.Z);
                    strokeKeys.Add(worldKey);
                    if (index.GetCell(worldKey) != null) { existingAtZ.Add(worldKey); continue; }
                    filtered.Add(c);
                    allDrafts.Add(new StationCellPlanDraft {
                        X = worldKey.X, Y = worldKey.Y, Z = worldKey.Z,
                        Axis = c.Axis,
                        Plan = c.Plan,
                        PlanUv = c.PlanUv,
                        Patches = c.Patches,
                    });
                }
                if (existingAtZ.Count > 0) {
                    var tileLookup = new Dictionary<StationCellKey, StationCellPlanDraft>(cells.Count);
                    for (int i = 0; i < cells.Count; i++) {
                        var c = cells[i];
                        var wk = new StationCellKey(c.Key.X + placeX, c.Key.Y + placeY, c.Key.Z);
                        tileLookup[wk] = new StationCellPlanDraft { X = wk.X, Y = wk.Y, Z = wk.Z, Axis = c.Axis, Plan = c.Plan, PlanUv = c.PlanUv };
                    }
                    StationCellPlans.JoinBlockPlans(index.Document.Cells, allDrafts, strokeKeys, StationBlockAxis.AxisDegrees(p.Angle), tileLookup, index: index);
                    cells.Clear();
                    for (int i = 0; i < filtered.Count; i++) {
                        var d = allDrafts[i];
                        if (d.HasPatches && (d.Patches == null || d.Patches.Length == 0)) continue;
                        var w = filtered[i];
                        w.Axis = d.Axis;
                        w.Plan = d.Plan;
                        w.PlanUv = d.PlanUv;
                        w.Patches = d.Patches;
                        w.HasPatches = d.HasPatches;
                        cells.Add(w);
                    }
                }
            }

            result.Blocked = blocked || (cells.Count == 0 && modules.Count == 0);
            result.X = placeX;
            result.Y = placeY;
            result.Spec = p;
            result.Snap = snap;
            result.Cells.AddRange(cells);
            result.Modules.AddRange(modules);
            foreach (var cap in removedCaps) result.RemovedCaps.Add(cap);
            return result;
        }

        static void ApplyFitDeck(List<StationCellWrite> list, int startIndex, double angleDeg,
            double length, double width,
            Func<double, double, (double U, double V)> toLocal,
            Func<double, double, (double X, double Y)> toWorld,
            bool curved) {
            int count = list.Count - startIndex;
            if (count <= 0) return;
            var drafts = new List<StationCellPlanDraft>(count);
            for (int i = startIndex; i < list.Count; i++) {
                var k = list[i].Key;
                drafts.Add(new StationCellPlanDraft { X = k.X, Y = k.Y, Z = k.Z });
            }
            StationCellPlans.FitDeck(drafts, StationBlockAxis.AxisDegrees(angleDeg), length, (int)Math.Round(width),
                (x, y) => { var r = toLocal(x, y); return new PlanPoint(r.U, r.V); },
                (u, v) => { var r = toWorld(u, v); return new PlanPoint(r.X, r.Y); },
                curved);
            for (int i = 0; i < count; i++) {
                var d = drafts[i];
                var w = list[startIndex + i];
                w.Axis = d.Axis;
                w.Plan = d.Plan;
                w.PlanUv = d.PlanUv;
                w.Patches = d.Patches;
                w.HasPatches = d.HasPatches;
            }
        }
    }
}

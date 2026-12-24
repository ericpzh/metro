using System;
using System.Collections.Generic;
using Metro.Build;
using Metro.View;
using UnityEngine;

namespace Metro.App {
    // Same half-open surface envelopes and centimetre mesh parts as StationFrontage.ts.
    // This plan is discarded after building the presentation mesh.
    internal sealed class StationFrontage {
        const int Margin = 14;
        const double GroundCorridorMergeGap = 4.0;
        readonly Dictionary<int,(int lo,int hi)> rows = new(), cols = new();
        readonly List<StationModuleRecord> roads = new();
        readonly List<StationModuleRecord> surfaceTracks = new();
        readonly List<int> parts = new();
        internal readonly struct Prop {
            public readonly string Name;
            public readonly Vector3 Point;
            public readonly float Angle, Scale, Depth;
            public readonly int Start, End;
            public Prop(string name,Vector3 point,float angle,float scale,int start,int end,float depth=0) {
                Name=name; Point=point; Angle=angle; Scale=scale; Start=start; End=end; Depth=depth;
            }
        }
        internal readonly struct TrackExtension {
            public readonly bool Vertical, High, Ballast;
            public readonly int Lo, Hi, Cap, Length, Z, D, MastSign;
            public readonly double Span;
            public readonly string Power, CatenaryStyle, Railing;
            public TrackExtension(bool vertical, bool high, int lo, int hi, int cap, int length, int z, int d,
                double span, bool ballast, string power, string catenaryStyle, string railing, int mastSign) {
                Vertical=vertical; High=high; Lo=lo; Hi=hi; Cap=cap; Length=length; Z=z; D=d;
                Span=span; Ballast=ballast; Power=power; CatenaryStyle=catenaryStyle; Railing=railing; MastSign=mastSign;
            }
        }
        internal delegate void TrackBoxEmitter(double uCenter, double distStart, double distLen, double widthU,
            double zBottom, double heightZ, int rgb, int paint = 0);

        public readonly List<Prop> Props = new();
        public readonly List<TrackExtension> Tracks = new();
        static readonly string[] Trees = {"Tree","TreeOak","TreeCamphor"};
        static readonly double[] Heights = {4.5,5.2,4.2};
        int left = int.MaxValue, right = int.MinValue, bottom = int.MaxValue, top = int.MinValue;

        internal static (double lo, double hi) TrackCorridorBounds(double lo, double hi, double span) {
            double center = (lo + hi) * 0.5;
            double half = Math.Max(hi - lo, span) * 0.5;
            return (center - half, center + half);
        }

        internal static List<(double lo, double hi)> MergeSpans(List<(double lo, double hi)> spans, double gap = 0) {
            var outList = new List<(double lo, double hi)>();
            if (spans == null || spans.Count == 0) return outList;
            spans.Sort((a, b) => a.lo.CompareTo(b.lo));
            outList.Add(spans[0]);
            for (int i = 1; i < spans.Count; i++) {
                var cur = spans[i];
                var prev = outList[outList.Count - 1];
                if (cur.lo <= prev.hi + gap) outList[outList.Count - 1] = (prev.lo, Math.Max(prev.hi, cur.hi));
                else outList.Add(cur);
            }
            return outList;
        }

        internal static List<(double s0, double s1)> SplitInterval(double start, double end, List<(double c0, double c1)> cutouts, double minLen = 0.05) {
            var segs = new List<(double s0, double s1)> { (start, end) };
            if (cutouts == null || cutouts.Count == 0) return segs;
            foreach (var (c0, c1) in cutouts) {
                if (c1 <= start || c0 >= end) continue;
                var next = new List<(double s0, double s1)>();
                foreach (var (s0, s1) in segs) {
                    if (c1 <= s0 || c0 >= s1) { next.Add((s0, s1)); continue; }
                    if (c0 > s0 + minLen) next.Add((s0, c0));
                    if (c1 < s1 - minLen) next.Add((c1, s1));
                }
                segs = next;
            }
            return segs;
        }

        internal static void EmitTrackExtensionParts(
            TrackBoxEmitter emit,
            double uc,
            TrackExtension t,
            int mastSign,
            double distStart,
            double distEnd,
            ModelDetailTier tier,
            List<(double r0, double r1)> roadCrossings = null,
            Func<double, bool> skipPierAt = null) {
            double len = distEnd - distStart;
            if (len <= 0.05) return;
            bool low = tier == ModelDetailTier.Low;
            bool balanced = tier == ModelDetailTier.Balanced;
            bool elevated = t.Z > StationBridgePillars.GroundTrackMaxZ;
            bool flushGround = t.Z <= 1;
            double baseZ = t.Z - 1;
            int d = t.D;
            double span = t.Span;

            bool InCrossing(double dist) {
                if (roadCrossings == null) return false;
                for (int i = 0; i < roadCrossings.Count; i++) {
                    if (dist >= roadCrossings[i].r0 && dist <= roadCrossings[i].r1) return true;
                }
                return false;
            }

            double bedTop, railFootZ, railTop;
            if (flushGround) {
                bedTop = t.Ballast ? 0.13 : 0.09;
                railFootZ = bedTop + 0.05;
                railTop = railFootZ + 0.10;
                var trackSegs = SplitInterval(distStart, distEnd, roadCrossings);
                foreach (var (s0, s1) in trackSegs) {
                    double segLen = s1 - s0;
                    if (t.Ballast) {
                        emit(uc, s0, segLen, d, 0.03, 0.05, 0x6b6d6a, 8);
                        emit(uc, s0, segLen, Math.Max(1.6, d - 0.36), 0.08, 0.05, 0x7b7c78, 8);
                    } else {
                        emit(uc, s0, segLen, d, 0.03, 0.04, 0x90928d, 6);
                        emit(uc, s0, segLen, Math.Max(0.8, d - 0.52), 0.07, 0.02, 0x9b9d98, 6);
                    }
                }
                if (roadCrossings != null) {
                    foreach (var (r0, r1) in roadCrossings) {
                        double c0 = Math.Max(distStart, r0), c1 = Math.Min(distEnd, r1);
                        if (c1 > c0 + 0.05) emit(uc, c0, c1 - c0, d, 0.04, 0.08, 0x7d8084, 6);
                    }
                }
            } else {
                double deckBottom = baseZ - 1;
                bedTop = baseZ - 0.46;
                double deckH = bedTop - deckBottom;
                railFootZ = bedTop + 0.07;
                railTop = baseZ - 0.264;
                emit(uc, distStart, len, span, deckBottom, deckH, 0xa8aaa6, 6);
                if (t.Ballast) {
                    emit(uc, distStart, len, Math.Max(1.6, d - 0.16), bedTop, 0.08, 0x767774, 8);
                } else if (!low) {
                    emit(uc, distStart, len, Math.Max(0.8, d - 0.52), bedTop, 0.04, 0x9b9d98, 6);
                }
                if (elevated && deckBottom > 0.05) {
                    void EmitPiers(double from, double to, double pitch) {
                        double first = Math.Ceiling((from + 0.5) / pitch) * pitch;
                        for (double p = first; p <= to - 0.5; p += pitch) {
                            if ((skipPierAt != null && skipPierAt(p)) || InCrossing(p)) continue;
                            emit(uc, p - 0.5, 1.0, 1.0, 0, deckBottom, 0x9fa19c, 6);
                        }
                    }
                    if (low) {
                        EmitPiers(distStart, distEnd, 24);
                    } else {
                        double split = Math.Min(distEnd, 144);
                        if (split > distStart) EmitPiers(distStart, split, 8);
                        if (distEnd > split) EmitPiers(Math.Max(distStart, split), distEnd, 16);
                    }
                }
                if (t.Railing != "none") {
                    double supportOffset = StationRailGeometry.TrackSideFixtureOffset(d, 0f);
                    double shoulderDepth = Math.Max(0.18, (span - d) * 0.5);
                    bool soundBarrier = t.Railing == "sound-barrier" || t.Railing == "sound-barrier-half";
                    double shoulderTop = baseZ + (soundBarrier ? 0.5 : 0.55);
                    double topZ = baseZ + StationFootprints.BridgeBarrierTop(t.Railing);
                    for (int si = 0; si < 2; si++) {
                        int s = si == 0 ? -1 : 1;
                        double sy = uc + s * supportOffset;
                        double shY = uc + s * (d * 0.5 + shoulderDepth * 0.5);
                        if (!low) emit(shY, distStart, len, shoulderDepth, bedTop, shoulderTop - bedTop, 0xa8aaa6, 6);
                        if (soundBarrier) {
                            double mid = shoulderTop + (topZ - shoulderTop) * 2.0 / 3.0;
                            if (low) {
                                emit(sy, distStart, len, 0.14, bedTop, mid - bedTop, 0xd0d3cf, 0);
                                emit(sy, distStart, len, 0.09, mid, topZ - mid, 0x7b97a8, 0);
                            } else {
                                emit(sy, distStart, len, 0.09, shoulderTop, mid - shoulderTop - 0.04, 0xd6d8d4, 0);
                                emit(sy, distStart, len, 0.12, mid - 0.04, 0.08, 0x6f7780, 0);
                                emit(sy, distStart, len, 0.07, mid + 0.04, topZ - mid - 0.12, 0x7b97a8, 0);
                                emit(sy, distStart, len, 0.12, topZ - 0.08, 0.08, 0x6f7780, 0);
                            }
                        } else if (low) {
                            emit(sy, distStart, len, 0.12, bedTop, topZ - bedTop, 0x82888e, 0);
                        } else {
                            emit(sy, distStart, len, 0.08, topZ - 0.07, 0.07, 0x707880, 0);
                            emit(sy, distStart, len, 0.06, (shoulderTop + topZ) * 0.5, 0.05, 0x707880, 0);
                        }
                        if (!low) {
                            double postPitch = balanced ? 8 : 4;
                            double postLimit = Math.Min(distEnd, 104);
                            if (postLimit > distStart) {
                                double first = Math.Ceiling((distStart + 0.5) / postPitch) * postPitch;
                                for (double p = first; p <= postLimit - 0.5; p += postPitch) {
                                    emit(sy, p - 0.05, 0.10, soundBarrier ? 0.13 : 0.08, shoulderTop, topZ - shoulderTop, 0x565e66, 0);
                                }
                            }
                        }
                    }
                }
            }

            // Twin steel running rails at standard gauge (+/-0.7525 m).
            for (int si = 0; si < 2; si++) {
                int s = si == 0 ? -1 : 1;
                double ry = uc + s * StationRailGeometry.RailCentreOffset;
                if (low) {
                    emit(ry, distStart, len, 0.10, railFootZ, Math.Max(0.08, railTop - railFootZ), 0x9fa6ad, 0);
                } else {
                    double webH = Math.Max(0.04, (railTop - railFootZ) * 0.5);
                    emit(ry, distStart, len, 0.13, railFootZ, webH, 0x534c46, 0);
                    emit(ry, distStart, len, 0.07, railFootZ + webH, Math.Max(0.04, railTop - railFootZ - webH), 0xb8bec4, 0);
                }
            }

            // Sleepers.
            if (!low) {
                double sleeperSpan = Math.Min(2.36, Math.Max(1.86, d - 0.36));
                double sleeperZ = railFootZ - 0.05;
                void EmitSleepers(double from, double to, double pitch) {
                    double first = Math.Ceiling((from + 0.25) / pitch) * pitch;
                    for (double p = first; p <= to - 0.25; p += pitch) {
                        if (flushGround && InCrossing(p)) continue;
                        emit(uc, p - 0.11, 0.22, sleeperSpan, sleeperZ, 0.05, 0xb0aea6, 0);
                    }
                }
                if (balanced) {
                    double nearEnd = Math.Min(distEnd, 88);
                    if (nearEnd > distStart) EmitSleepers(distStart, nearEnd, 1.4);
                    double midEnd = Math.Min(distEnd, 180);
                    if (midEnd > Math.Max(distStart, nearEnd)) EmitSleepers(Math.Max(distStart, nearEnd), midEnd, 3.6);
                } else {
                    double nearEnd = Math.Min(distEnd, 88);
                    if (nearEnd > distStart) EmitSleepers(distStart, nearEnd, 0.8);
                    double midEnd = Math.Min(distEnd, 190);
                    if (midEnd > Math.Max(distStart, nearEnd)) EmitSleepers(Math.Max(distStart, nearEnd), midEnd, 2.4);
                }
            }

            // Power supply: third rail or overhead catenary.
            if (t.Power == "third-rail") {
                double ty = uc + mastSign * 1.05;
                var segs = flushGround ? SplitInterval(distStart, distEnd, roadCrossings) : new List<(double s0, double s1)> { (distStart, distEnd) };
                foreach (var (s0, s1) in segs) {
                    if (!low) emit(ty, s0, s1 - s0, 0.10, railFootZ, 0.12, 0x464a4f, 0);
                    emit(ty + mastSign * 0.08, s0, s1 - s0, 0.28, railTop + 0.05, 0.06, 0xd8b83d, 0);
                }
            } else if (t.CatenaryStyle != "none") {
                double wireZ = Math.Max(railTop + 2.5, baseZ + StationRailGeometry.TrainContactWireZ());
                double gantryTop = wireZ + 0.72;
                double messengerZ = wireZ + 0.38;
                emit(uc, distStart, len, 0.04, wireZ, 0.04, 0x8c7058, 0);
                if (!low) emit(uc, distStart, len, 0.03, messengerZ, 0.03, 0x767c82, 0);
                double postU = uc + mastSign * StationRailGeometry.TrackSideFixtureOffset(d, 0f);
                double armLo = Math.Min(postU, uc - mastSign * 0.35);
                double armHi = Math.Max(postU, uc - mastSign * 0.35);
                double mastBottom = flushGround ? 0.03 : bedTop;
                void EmitMasts(double from, double to, double pitch, bool regArm) {
                    double first = Math.Ceiling((from + 0.5) / pitch) * pitch;
                    for (double p = first; p <= to - 0.5; p += pitch) {
                        if (flushGround && InCrossing(p)) continue;
                        emit(postU, p - 0.06, 0.12, 0.12, mastBottom, gantryTop + 0.08 - mastBottom, 0x4b5158, 0);
                        emit((armLo + armHi) * 0.5, p - 0.04, 0.08, armHi - armLo, gantryTop - 0.04, 0.08, 0x4b5158, 0);
                        if (regArm) {
                            emit((postU + uc) * 0.5, p - 0.03, 0.06, Math.Abs(postU - uc), wireZ + 0.14, 0.05, 0x626970, 0);
                        }
                    }
                }
                if (low) {
                    double lim = Math.Min(distEnd, 144);
                    if (lim > distStart) EmitMasts(distStart, lim, 24, false);
                } else {
                    double split = Math.Min(distEnd, 144);
                    if (split > distStart) EmitMasts(distStart, split, 8, !balanced || split <= 96);
                    double farLim = Math.Min(distEnd, 288);
                    if (farLim > Math.Max(distStart, split)) EmitMasts(Math.Max(distStart, split), farLim, 16, false);
                }
            }
        }

        static int NormRot(int rot) => ((rot % 4) + 4) % 4;
        static string ResolveCatenaryStyle(StationModuleRecord m) {
            if (m.Config.Bool("tunnel")) return "canopy";
            string style = m.Config.Text("catenaryStyle");
            if (m.Config.Bool("bridge")) {
                return style == "canopy" || style == "none" ? style : "gantry";
            }
            return style == "gantry" ? "gantry" : "canopy";
        }
        static int TrackHeadroomFor(StationModuleRecord m) =>
            StationRailGeometry.TrackHeadroom(
                m.Config.Text("power") == "catenary",
                m.Config.Bool("tunnel"),
                m.Config.Bool("bridge"),
                ResolveCatenaryStyle(m));

        static (bool vertical, int x0, int x1, int y0, int y1) TrackBounds(StationModuleRecord m) {
            int rot = NormRot(m.Rotation);
            int d = Math.Max(1, m.Depth);
            int w = Math.Max(1, m.Width);
            if (rot == 0) return (false, m.X, m.X + w, m.Y, m.Y + d);
            if (rot == 1) return (true, m.X - d + 1, m.X + 1, m.Y, m.Y + w);
            if (rot == 2) return (false, m.X - w + 1, m.X + 1, m.Y - d + 1, m.Y + 1);
            return (true, m.X, m.X + d, m.Y - w + 1, m.Y + 1);
        }

        static (double z0, double z1) ModuleVerticalRange(StationModuleRecord m) {
            if (m.Type == "track") return (Math.Max(0, m.Z - 1), m.Z + TrackHeadroomFor(m));
            if (m.Type == "road") return (m.Z, m.Z + 4);
            if (m.Type == "sidewalk" || m.Type == "lawn" || m.Type == "tactile") return (m.Z, m.Z);
            if (m.Type == "pillar") return (m.Z, m.Z + m.Config.Number("height", 5));
            if (m.Type == "roof") return (m.Z + 1, m.Z + (m.Config.Text("variant") == "canopy" ? 5 : 10));
            if (m.Type == "tree" || m.Type == "exit" || m.Type == "lift") return (m.Z, m.Z + 5);
            if (m.Type == "platform-edge") return (m.Z, m.Z + 3);
            if (m.From is StationPoint a && m.To is StationPoint b) return (Math.Min(a.Z, b.Z), Math.Max(a.Z, b.Z) + 3);
            return (m.Z, m.Z + 2);
        }

        readonly struct Obstacle {
            public readonly StationModuleRecord Module;
            public readonly int X0, X1, Y0, Y1;
            public readonly double Z0, Z1;
            public readonly bool IsTrack;
            public Obstacle(StationModuleRecord module, int x0, int x1, int y0, int y1, double z0, double z1, bool isTrack) {
                Module=module; X0=x0; X1=x1; Y0=y0; Y1=y1; Z0=z0; Z1=z1; IsTrack=isTrack;
            }
        }
        readonly List<Obstacle> obstacles = new();

        static void Span(Dictionary<int,(int lo,int hi)> map, int key, int lo, int hi) {
            if (map.TryGetValue(key,out var old)) map[key] = (Math.Min(old.lo,lo),Math.Max(old.hi,hi));
            else map[key] = (lo,hi);
        }
        void Reserve(double x, double y, double w=1, double d=1) {
            int a=(int)Math.Floor(x), b=(int)Math.Ceiling(x+w), c=(int)Math.Floor(y), e=(int)Math.Ceiling(y+d);
            left=Math.Min(left,a); right=Math.Max(right,b);
            bottom=Math.Min(bottom,c); top=Math.Max(top,e);
            for (int j=c;j<e;j++) Span(rows,j,a,b);
            for (int i=a;i<b;i++) Span(cols,i,c,e);
        }

        public int[] Build(StationDocument document, ref Vector4 bounds) {
            foreach (var cell in document.Cells) if (cell.Z>=0) Reserve(cell.X,cell.Y);
            foreach (var m in document.Modules) {
                if (Math.Max(m.ExactZ,Math.Max(m.From?.Z ?? m.ExactZ,m.To?.Z ?? m.ExactZ))<0) continue;
                if (m.Type=="road") {
                    Reserve(m.X,m.Y,m.Width,m.Depth);
                    if (m.ExactZ==0) roads.Add(m);
                } else if (m.From is StationPoint a && m.To is StationPoint b) {
                    Reserve(Math.Min(a.X,b.X)-1,Math.Min(a.Y,b.Y)-1,Math.Abs(b.X-a.X)+3,Math.Abs(b.Y-a.Y)+3);
                } else {
                    if (m.Type=="track" && !m.Config.Bool("tunnel")) surfaceTracks.Add(m);
                    if (m.Type=="exit") {
                        foreach (var p in StationFootprints.ExitFootprint(m)) Reserve(p.X,p.Y);
                    } else if (StationFootprints.TryFootprint(m,out var points,out _) && points.Length>0) {
                        foreach (var p in points) Reserve(p.X,p.Y);
                    } else Reserve(m.X,m.Y,m.Width,m.Depth);
                }
            }
            if (left==int.MaxValue) return null;
            if (surfaceTracks.Count > 0) {
                foreach (var m in document.Modules) {
                    if (Math.Max(m.ExactZ, Math.Max(m.From?.Z ?? m.ExactZ, m.To?.Z ?? m.ExactZ)) < 0) continue;
                    var (z0, z1) = ModuleVerticalRange(m);
                    int x0 = int.MaxValue, x1 = int.MinValue, y0 = int.MaxValue, y1 = int.MinValue;
                    if (m.Type == "road") {
                        x0 = m.X; x1 = m.X + m.Width; y0 = m.Y; y1 = m.Y + m.Depth;
                    } else if (m.Type == "track") {
                        var b = TrackBounds(m);
                        x0 = b.x0; x1 = b.x1; y0 = b.y0; y1 = b.y1;
                    } else if (m.From is StationPoint a && m.To is StationPoint b) {
                        x0 = (int)Math.Floor(Math.Min(a.X, b.X)) - 1; x1 = (int)Math.Ceiling(Math.Max(a.X, b.X)) + 2;
                        y0 = (int)Math.Floor(Math.Min(a.Y, b.Y)) - 1; y1 = (int)Math.Ceiling(Math.Max(a.Y, b.Y)) + 2;
                    } else if (m.Type == "exit") {
                        foreach (var p in StationFootprints.ExitFootprint(m)) {
                            int px = (int)Math.Floor(p.X), py = (int)Math.Floor(p.Y);
                            x0 = Math.Min(x0, px); x1 = Math.Max(x1, px + 1);
                            y0 = Math.Min(y0, py); y1 = Math.Max(y1, py + 1);
                        }
                    } else if (StationFootprints.TryFootprint(m, out var points, out _) && points.Length > 0) {
                        foreach (var p in points) {
                            int px = (int)Math.Floor(p.X), py = (int)Math.Floor(p.Y);
                            x0 = Math.Min(x0, px); x1 = Math.Max(x1, px + 1);
                            y0 = Math.Min(y0, py); y1 = Math.Max(y1, py + 1);
                        }
                    } else {
                        x0 = m.X; x1 = m.X + m.Width; y0 = m.Y; y1 = m.Y + m.Depth;
                    }
                    if (x0 != int.MaxValue) obstacles.Add(new Obstacle(m, x0, x1, y0, y1, z0, z1, m.Type == "track"));
                }
            }
            bounds = new Vector4(left-Margin,bottom-Margin,right+Margin,top+Margin);
            Side(document,true,false,bottom-Margin,left-Margin,right+Margin);
            Side(document,true,true,top+Margin,left-Margin,right+Margin);
            Side(document,false,false,left-Margin,bottom,top);
            Side(document,false,true,right+Margin,bottom,top);
            return parts.ToArray();
        }

        bool IsTrackEndClear(StationDocument document, StationModuleRecord t, bool vertical, bool high, int lo, int hi, int cap) {
            int rot = NormRot(t.Rotation);
            int localEnd = (rot == 0 || rot == 1) ? (high ? 1 : -1) : (high ? -1 : 1);
            if (StationRailGeometry.BridgeStopperEnd(t.Config.Text("bridgeStopper")) == localEnd) return false;
            bool ground = t.Z <= StationBridgePillars.GroundTrackMaxZ;
            int headroom = TrackHeadroomFor(t);
            int clearZ0 = ground ? 1 : t.Z - 1;
            int clearZ1 = t.Z + headroom;
            foreach (var cell in document.Cells) {
                if (cell.Z < 0) continue;
                int u = vertical ? cell.X : cell.Y;
                if (u < lo || u >= hi) continue;
                int v = vertical ? cell.Y : cell.X;
                if (high ? v < cap : v >= cap) continue;
                if (ground && cell.Z == 0 && cell.IsVoid) return false;
                if (cell.IsSolid && cell.Z >= clearZ0 && cell.Z <= clearZ1) return false;
            }
            foreach (var o in obstacles) {
                if (ReferenceEquals(o.Module, t)) continue;
                int u0 = vertical ? o.X0 : o.Y0, u1 = vertical ? o.X1 : o.Y1;
                if (u1 <= lo || u0 >= hi) continue;
                int v0 = vertical ? o.Y0 : o.X0, v1 = vertical ? o.Y1 : o.X1;
                if (high ? v1 <= cap : v0 >= cap) continue;
                if (o.IsTrack) {
                    if (o.Z0 <= clearZ1 && o.Z1 >= Math.Max(0, t.Z - 1)) return false;
                } else {
                    if (o.Z0 <= clearZ1 && o.Z1 > clearZ0) return false;
                }
            }
            return true;
        }

        static int Cm(double value) => (int)Math.Floor(value*100+.5);
        void Part(double x,double y,int z,int width,int depth,int height,int rgb,int paint=0) {
            parts.Add(Cm(x)); parts.Add(Cm(y)); parts.Add(z); parts.Add(width);
            parts.Add(depth); parts.Add(height); parts.Add(rgb); parts.Add(paint);
        }
        void Side(StationDocument document, bool vertical, bool high, int edge, int start, int end) {
            int sign=high ? -1 : 1;
            var spans=vertical ? cols : rows;
            void Rect(double u,double v,double w,double d,int z,int h,int color,int paint=0) {
                double center=edge+sign*(v+d/2);
                double x=vertical ? u+w/2 : center, y=vertical ? center : u+w/2;
                double width=vertical ? w : d, depth=vertical ? d : w;
                Part(x,y-depth/2,z,Cm(width),Cm(depth),h,color,paint);
            }
            var openRoads=new List<(int lo,int hi,int length,int lanes)>();
            foreach (var r in roads) {
                var layout=StationRoadLayout.Layout(new StationRoadRecord {
                    Rotation=r.Rotation,W=r.Width,D=r.Depth,Direction=r.Config.Text("direction")
                });
                if (layout.AcrossX!=vertical) continue;
                int lo=vertical ? r.X : r.Y, hi=lo+(int)layout.Width;
                int cap=(vertical ? r.Y : r.X)+(high ? (int)layout.Length : 0);
                bool clear=true;
                for (int i=lo;i<hi;i++) {
                    if (!spans.TryGetValue(i,out var occupied) || (high ? occupied.hi : occupied.lo)!=cap) {
                        clear=false;
                        break;
                    }
                }
                if (clear) openRoads.Add((lo,hi,Math.Abs(edge-cap),layout.Lanes));
            }

            var sideTracks = new List<TrackExtension>();
            foreach (var t in surfaceTracks) {
                var b = TrackBounds(t);
                if (b.vertical != vertical) continue;
                int lo = vertical ? b.x0 : b.y0, hi = vertical ? b.x1 : b.y1;
                int cap = vertical ? (high ? b.y1 : b.y0) : (high ? b.x1 : b.x0);
                if (!IsTrackEndClear(document, t, vertical, high, lo, hi, cap)) continue;
                int d = Math.Max(1, t.Depth);
                bool isBridge = t.Config.Bool("bridge");
                string power = t.Config.Text("power") == "catenary" ? "catenary" : "third-rail";
                string catStyle = ResolveCatenaryStyle(t);
                string railing = isBridge ? (string.IsNullOrEmpty(t.Config.Text("bridgeRailing")) ? "railing" : t.Config.Text("bridgeRailing")) : "none";
                bool hasRailing = railing != "none";
                bool hasGantry = power == "catenary" && catStyle == "gantry";
                double supportOffset = StationRailGeometry.TrackSideFixtureOffset(d, 0f);
                double span = (isBridge && (hasRailing || hasGantry || t.Z > StationBridgePillars.GroundTrackMaxZ)) || t.Z > StationBridgePillars.GroundTrackMaxZ
                    ? Math.Max(d, supportOffset * 2 + 0.12) : d;
                int rot = NormRot(t.Rotation);
                int sx = rot == 1 ? -1 : rot == 3 ? 1 : 0;
                int sy = rot == 0 ? 1 : rot == 2 ? -1 : 0;
                int s = t.Config.Text("dir") == "down" ? 1 : -1;
                int mastSign = (vertical ? s * sx : s * sy) >= 0 ? 1 : -1;
                var ext = new TrackExtension(
                    vertical, high, lo, hi, cap, Math.Abs(edge - cap), t.Z, d, span,
                    t.Config.Text("trackBed") == "ballast", power, catStyle, railing, mastSign);
                sideTracks.Add(ext);
                Tracks.Add(ext);
            }

            var groundTracks = new List<TrackExtension>();
            var bridgeTracks = new List<TrackExtension>();
            foreach (var t in sideTracks) {
                if (t.Z <= StationBridgePillars.GroundTrackMaxZ) groundTracks.Add(t);
                else bridgeTracks.Add(t);
            }
            groundTracks.Sort((a, b) => a.Lo.CompareTo(b.Lo));
            var bridgeClearInput = new List<(double lo, double hi)>();
            foreach (var bt in bridgeTracks) {
                var (c0, c1) = TrackCorridorBounds(bt.Lo, bt.Hi, bt.Span);
                bridgeClearInput.Add((c0 - 1.5, c1 + 1.5));
            }
            var bridgeClearZones = MergeSpans(bridgeClearInput);
            bool OverlapsBridge(double u0, double u1) {
                foreach (var (b0, b1) in bridgeClearZones) if (u1 > b0 && u0 < b1) return true;
                return false;
            }

            var railGroups = new List<(double lo, double hi, List<TrackExtension> tracks)>();
            foreach (var gt in groundTracks) {
                var (gLo, gHi) = TrackCorridorBounds(gt.Lo, gt.Hi, gt.Span);
                if (railGroups.Count > 0 && gLo <= railGroups[railGroups.Count - 1].hi + GroundCorridorMergeGap) {
                    var prev = railGroups[railGroups.Count - 1];
                    prev.tracks.Add(gt);
                    railGroups[railGroups.Count - 1] = (prev.lo, Math.Max(prev.hi, gHi), prev.tracks);
                } else {
                    railGroups.Add((gLo, gHi, new List<TrackExtension> { gt }));
                }
            }

            void Garden(double a, double b) {
                if (b-a<.2) return;
                Rect(a,0,b-a,Margin,2,0,0x92938c,10);
                Rect(a,0,b-a,.36,3,9,0xc4c4b9);
                int count=Math.Max(1,(int)Math.Floor((b-a)/19.0+.5));
                double pitch=(b-a)/(double)count;
                for (int i=0;i<count;i++) {
                    double u=a+i*pitch+1.65, w=pitch-3.3;
                    if (w<4) continue;
                    if (OverlapsBridge(u, u + w)) continue;
                    int variant=(int)Math.Abs(Math.Floor(u*13+edge*17))%3;
                    double depth=variant==0 ? 4.5 : 7;
                    Rect(u,3,w,depth,3,16,0xb5b6aa);
                    Rect(u+.2,3.2,w-.4,depth-.4,19,5,0x65804b,8);
                    if (!ModelDetailTiers.IsLow()) {
                        double x=u+w/2, y=edge+sign*(3+depth/2);
                        Props.Add(new Prop("Grass",new Vector3((float)(vertical ? x : y),.24f,(float)(vertical ? y : x)),
                            vertical ? 0 : Mathf.PI/2,(float)(w-.4),0,0,(float)(depth-.4)));
                    }
                    int shrubs=Math.Max(1,(int)Math.Floor((w-.8)/1.35+.5));
                    double spacing=(w-.8)/shrubs;
                    Rect(u+.4,3.51,w-.8,.58,24,37,0x3d602b,9);
                    for (int j=0;j<shrubs;j++) {
                        double x=u+.4+(j+.5)*spacing, y=edge+sign*(3.8+.07*Math.Sin(x));
                        Props.Add(new Prop("TreeBush",new Vector3((float)(vertical ? x : y),.24f,(float)(vertical ? y : x)),
                            (float)(x*2.4),(float)(.77+.08*Math.Sin(x*5)),0,0));
                    }
                    for (int j=0;j<Math.Floor(w/5);j++) {
                        double x=u+2.6+j*5, y=5.3+(variant==0 ? 0 : (i+j)%2*2);
                        double h=4.1+((i*3+j+variant)%5)*.54;
                        int species=(i+j+variant)%3, startPart=parts.Count/8;
                        Rect(x-.12,y-.12,.24,.24,24,Cm(h*.65),0x514638);
                        if (ModelDetailTiers.Active == ModelDetailTier.Low) {
                            Part(vertical ? x : edge+sign*y,vertical ? edge+sign*y : x,Cm(h*.79),204,197,-202,0x54753e,4);
                        } else for (int k=0;k<5;k+=ModelDetailTiers.Active==ModelDetailTier.Balanced ? 2 : 1) {
                            double cx=x+Math.Sin(k*2.4)*.88, cy=y+Math.Cos(k*2.4)*.84;
                            Part(vertical ? cx : edge+sign*cy,vertical ? edge+sign*cy : cx,Cm(h*(.63+.08*k)),
                                136,131,-145,k%2==1 ? 0x456932 : 0x54753e,4);
                        }
                        Props.Add(new Prop(Trees[species],new Vector3((float)(vertical ? x : edge+sign*y),.24f,
                            (float)(vertical ? edge+sign*y : x)),(float)((x+y)*2.4),(float)((h+.55)/Heights[species]),
                            startPart,parts.Count/8));
                    }
                    if (w>8) {
                        double x=u+2.5, y=edge+sign*(depth+3.6);
                        Props.Add(new Prop("BenchWood2",new Vector3((float)(vertical ? x : y),.03f,(float)(vertical ? y : x)),
                            vertical ? 0 : Mathf.PI/2,1,parts.Count/8,parts.Count/8+2));
                        Rect(u+1.6,depth+3.4,1.8,.4,3,38,0x43474a);
                        Rect(u+1.55,depth+3.35,1.9,.5,41,9,0x9e7650);
                    }
                }
            }

            void EmitForTrack(TrackExtension t, Func<double, bool> skipPierAt = null) {
                double uc = (t.Lo + t.Hi) * 0.5;
                EmitTrackExtensionParts(
                    (uCenter, distStart, distLen, widthU, zBottom, heightZ, rgb, paint) => {
                        double v = t.Length - (distStart + distLen);
                        Rect(uCenter - widthU * 0.5, v, widthU, distLen, Cm(zBottom), Cm(heightZ), rgb, paint);
                    },
                    uc, t, t.MastSign, 0, t.Length, ModelDetailTiers.Active, null, skipPierAt);
            }

            var openings = new List<(bool isRoad, double lo, double hi, int index)>();
            for (int i = 0; i < openRoads.Count; i++) openings.Add((true, openRoads[i].lo, openRoads[i].hi, i));
            for (int i = 0; i < railGroups.Count; i++) openings.Add((false, railGroups[i].lo, railGroups[i].hi, i));
            openings.Sort((a, b) => a.lo.CompareTo(b.lo));

            double cursor = start;
            foreach (var op in openings) {
                if (op.lo < cursor) continue;
                Garden(cursor, op.lo);
                cursor = op.hi;
                if (op.isRoad) {
                    var (lo, hi, length, lanes) = openRoads[op.index];
                    for (int j=0;j<8;j++) Rect(lo,j*length/8.0,hi-lo,length/8.0,3,0,0x464c54-j*0x030304,6);
                    Rect(lo,-1,hi-lo,1.04,8,0,0x464c54);
                    for (int j=1;j<lanes;j++) for (int v=5;v<length;v+=6)
                        Rect(lo+(hi-lo)*j/(double)lanes-.07,v,.14,Math.Min(3,length-v),5,0,0xe8e6d9);
                    for (double u=lo+.32;u<hi-.3;u+=.58) Rect(u,1,.29,2.3,5,0,0xeceadf);
                    Rect(lo,4,hi-lo,.2,5,0,0xeceadf);
                } else {
                    var (lo, hi, groupTracks) = railGroups[op.index];
                    int maxLen = 0;
                    bool anyFlushBallast = false;
                    foreach (var gt in groupTracks) {
                        if (gt.Length > maxLen) maxLen = gt.Length;
                        if (gt.Z <= 1 && gt.Ballast) anyFlushBallast = true;
                    }
                    Rect(lo, 0, hi - lo, maxLen, 2, 0, anyFlushBallast ? 0x6b6d6a : 0x8e908b, anyFlushBallast ? 8 : 6);
                    foreach (var gt in groupTracks) EmitForTrack(gt);
                }
            }
            Garden(cursor, end);

            foreach (var bt in bridgeTracks) {
                var (bLo, bHi) = TrackCorridorBounds(bt.Lo, bt.Hi, bt.Span);
                EmitForTrack(bt, dist => {
                    double v = bt.Length - dist;
                    foreach (var r in openRoads) {
                        if (bHi > r.lo - 0.6 && bLo < r.hi + 0.6 && v >= 0 && v <= r.length) return true;
                    }
                    return false;
                });
            }
        }
    }
}
